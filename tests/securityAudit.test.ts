/// <reference types="node" />

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
    currentTrustHashAlgorithm,
    emptyTrustedOriginsStore,
    findTrustedOrigin,
    fingerprintBytes,
    isLoopbackHost,
    isPrivateNetworkHost,
    matchesTrustedOrigin,
    parseTrustedOriginsStore,
    parseTrustedPublicKeysJSONL,
    pollTargetProblem,
    pruneExpiredTrustedOrigins,
    readStoredSessionEvidence,
    sanitizeRetentionMonths,
    sanitizeTrustLabel,
    sessionEVSEId,
    sessionEvidenceId,
    transportProtocolProblem,
    trustLabelForOrigin,
    upsertTrustedOrigin
} from "../src/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require  = createRequire(import.meta.url);

const forbiddenSinkPatterns: readonly { readonly name: string; readonly regex: RegExp }[] = [
    { name: "innerHTML",               regex: /\.innerHTML\b/ },
    { name: "outerHTML",               regex: /\.outerHTML\b/ },
    { name: "insertAdjacentHTML",      regex: /\.insertAdjacentHTML\b/ },
    { name: "setHTMLUnsafe",           regex: /\.setHTMLUnsafe\b/ },
    { name: "createContextualFragment", regex: /\.createContextualFragment\b/ },
    { name: "DOMParser",               regex: /\bnew\s+DOMParser\b/ },
    { name: "srcdoc",                  regex: /\.srcdoc\b/ },
    { name: "document.write",          regex: /\bdocument\.write(?:ln)?\b/ },
    { name: "eval",                    regex: /\beval\s*\(/ },
    { name: "new Function",            regex: /\bnew\s+Function\s*\(/ },
    { name: "string setTimeout",       regex: /\bset(?:Timeout|Interval)\s*\(\s*["'`]/ }
];

/**
 * Ways a module could reach the network by itself. The GUI opens no connection of its own: POI
 * and LiveLink requests go through the one pluggable bridge in poiTransport (which the Electron
 * shell replaces with IPC), and the verification service flow through a host callback
 * (`ServiceTransport`). A direct call anywhere else would bypass the SSRF policy, the payload
 * ceilings and the host's own transport, so it fails here before review has to catch it.
 */
const networkAccessPatterns: readonly { readonly name: string; readonly regex: RegExp }[] = [
    { name: "fetch",               regex: /\bfetch\s*\(/ },
    { name: "XMLHttpRequest",      regex: /\bXMLHttpRequest\b/ },
    { name: "WebSocket",           regex: /\bWebSocket\s*\(/ },
    { name: "EventSource",         regex: /\bEventSource\s*\(/ },
    { name: "sendBeacon",          regex: /\bsendBeacon\b/ },
    { name: "RTCPeerConnection",   regex: /\bRTCPeerConnection\b/ },
    { name: "importScripts",       regex: /\bimportScripts\b/ },
    { name: "dynamic import",      regex: /\bimport\s*\(/ }
];

/** The single module allowed to call the platform's fetch: the bridge that applies the transport policy. */
const networkBridgeModules: ReadonlySet<string> = new Set(["poiTransport.ts", "poiTransport.js"]);

function scanDirectoryForForbiddenSinks(dir: string, extension: string,
                                        patterns = forbiddenSinkPatterns,
                                        allowed: ReadonlySet<string> = new Set()): string[] {
    const files = readdirSync(dir).filter(name => name.endsWith(extension)).sort();
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
        if (allowed.has(file))
            continue;
        const content = readFileSync(path.join(dir, file), "utf8");
        for (const rule of patterns) {
            if (rule.regex.test(content))
                violations.push(`${file}: ${rule.name}`);
        }
    }
    return violations;
}

describe("ChargyGUI security & audit invariants (WELMEC 7.2 / EU CRA)", () => {

    test("no src module uses unsafe HTML injection or dynamic code execution sinks", () => {
        expect(scanDirectoryForForbiddenSinks(path.join(repoRoot, "src"), ".ts")).toEqual([]);
    });

    test("compiled dist modules contain no unsafe HTML injection or dynamic code execution sinks and sync core assets faithfully", () => {
        const distDir = path.join(repoRoot, "dist");
        if (!existsSync(distDir))
            return;

        expect(scanDirectoryForForbiddenSinks(distDir, ".js")).toEqual([]);

        const distCoreDir = path.join(distDir, "core");
        if (existsSync(distCoreDir)) {
            for (const asset of ["i18n.json", "validationRules.json", "package.json"]) {
                const expected = readFileSync(require.resolve(`@open-charging-cloud/chargy-core/${asset}`));
                const actual   = readFileSync(path.join(distCoreDir, asset));
                expect(Buffer.compare(actual, expected)).toBe(0);
            }
        }
    });

    test("no src or dist module opens a network connection except the POI transport bridge", () => {
        const srcDir = path.join(repoRoot, "src");
        expect(scanDirectoryForForbiddenSinks(srcDir, ".ts", networkAccessPatterns, networkBridgeModules)).toEqual([]);

        // The rule must be able to see a call at all: the bridge is the one place that makes one.
        const bridge = readFileSync(path.join(srcDir, "poiTransport.ts"), "utf8");
        expect(networkAccessPatterns.filter(rule => rule.regex.test(bridge)).map(rule => rule.name)).toEqual(["fetch"]);

        const distDir = path.join(repoRoot, "dist");
        if (existsSync(distDir))
            expect(scanDirectoryForForbiddenSinks(distDir, ".js", networkAccessPatterns, networkBridgeModules)).toEqual([]);
    });

    test("liveLinkTrust hashes origins with HMAC-SHA-256 + per-entry salt and fails closed on unknown algorithms", () => {
        const store  = emptyTrustedOriginsStore();
        const origin = "https://cpo.example.org";
        const first  = upsertTrustedOrigin(store, origin, "allow", "Example CPO", "2026-01-15T10:00:00.000Z");

        expect(first.algorithm).toBe(currentTrustHashAlgorithm);
        expect(JSON.stringify(store)).not.toContain("cpo.example.org");
        expect(matchesTrustedOrigin(first, origin)).toBe(true);
        expect(matchesTrustedOrigin(first, "https://other.example.org")).toBe(false);
        expect(findTrustedOrigin(store, origin)?.decision).toBe("allow");

        // Fresh random salt on every write prevents cross-entry correlation
        const second = upsertTrustedOrigin(emptyTrustedOriginsStore(), origin, "allow", "Example CPO", "2026-01-15T10:00:00.000Z");
        expect(second.salt).not.toBe(first.salt);
        expect(second.hash).not.toBe(first.hash);

        // Fail-closed on unknown algorithm, prototype-pollution keys, and malformed base64
        expect(matchesTrustedOrigin({ ...first, algorithm: "__proto__" }, origin)).toBe(false);
        expect(matchesTrustedOrigin({ ...first, algorithm: "toString" }, origin)).toBe(false);
        expect(matchesTrustedOrigin({ ...first, algorithm: "HMAC-SHA-512" }, origin)).toBe(false);
        expect(matchesTrustedOrigin({ ...first, hash: "!!!not-base64!!!" }, origin)).toBe(false);
    });

    test("liveLinkTrust blocks SSRF targets (loopback, RFC 1918, link-local, IPv6-embedded IPv4) and insecure schemes", () => {
        // Loopback & private network hosts
        expect(isLoopbackHost("localhost")).toBe(true);
        expect(isLoopbackHost("sub.localhost")).toBe(true);
        expect(isLoopbackHost("127.0.0.1")).toBe(true);
        expect(isLoopbackHost("[::1]")).toBe(true);
        expect(isLoopbackHost("0.0.0.0")).toBe(true);
        expect(isLoopbackHost("[::ffff:7f00:1]")).toBe(true);

        expect(isPrivateNetworkHost("10.0.0.1")).toBe(true);
        expect(isPrivateNetworkHost("172.16.5.4")).toBe(true);
        expect(isPrivateNetworkHost("192.168.1.10")).toBe(true);
        expect(isPrivateNetworkHost("169.254.169.254")).toBe(true);
        expect(isPrivateNetworkHost("[fc00::1]")).toBe(true);
        expect(isPrivateNetworkHost("[fe80::1]")).toBe(true);
        expect(isPrivateNetworkHost("[::ffff:c0a8:101]")).toBe(true);
        expect(isPrivateNetworkHost("poi.openchargingcloud.org")).toBe(false);

        // Protocol & poll policy enforcement
        expect(transportProtocolProblem(new URL("https://poi.example/v1"), false)).toBeNull();
        expect(transportProtocolProblem(new URL("wss://poi.example/live"), false)).toBeNull();
        expect(transportProtocolProblem(new URL("http://poi.example/v1"), false)).not.toBeNull();
        expect(transportProtocolProblem(new URL("javascript:alert(1)"), false)).not.toBeNull();
        expect(transportProtocolProblem(new URL("file:///etc/passwd"), false)).not.toBeNull();

        expect(pollTargetProblem(new URL("https://poi.example/v1"), false)).toBeNull();
        expect(pollTargetProblem(new URL("wss://poi.example/v1"), false)).not.toBeNull();
        expect(pollTargetProblem(new URL("https://192.168.1.1/proof"), false)).not.toBeNull();
        expect(pollTargetProblem(new URL("https://169.254.169.254/latest/meta-data"), false)).not.toBeNull();
        expect(pollTargetProblem(new URL("http://127.0.0.1:8080/proof"), true)).toBeNull();
    });

    test("liveLinkTrust sanitizes labels, blocks host smuggling, validates store JSON, and prunes expired entries", () => {
        expect(sanitizeTrustLabel("  Good\u202E\u0000CPO\nName  ")).toBe("GoodCPOName");
        expect(sanitizeTrustLabel("x".repeat(200))).toHaveLength(100);
        expect(trustLabelForOrigin("GraphDefined GmbH", "https://poi.example.org")).toBe("GraphDefined GmbH");
        expect(trustLabelForOrigin("Visit poi.example.org now", "https://poi.example.org")).toBe("");

        expect(sanitizeRetentionMonths(null)).toBeNull();
        expect(sanitizeRetentionMonths(0)).toBe(1);
        expect(sanitizeRetentionMonths(999)).toBe(120);
        expect(sanitizeRetentionMonths("invalid")).toBe(6);

        // Fail-closed parsing of corrupt or tampered stores
        expect(parseTrustedOriginsStore("{broken-json").origins).toEqual([]);
        const filtered = parseTrustedOriginsStore(JSON.stringify({
            retentionMonths: 6,
            origins: [
                { algorithm: "HMAC-SHA-256", salt: "abc", hash: "def", decision: "maybe" },
                { algorithm: "", salt: "abc", hash: "def", decision: "allow" }
            ]
        }));
        expect(filtered.origins).toEqual([]);

        // Idle expiry pruning
        const store = emptyTrustedOriginsStore();
        upsertTrustedOrigin(store, "https://old.example.org", "allow", "Old CPO", "2025-01-01T00:00:00.000Z");
        upsertTrustedOrigin(store, "https://fresh.example.org", "allow", "Fresh CPO", "2026-10-01T00:00:00.000Z");
        expect(pruneExpiredTrustedOrigins(store, new Date("2026-11-01T00:00:00.000Z"))).toBe(true);
        expect(findTrustedOrigin(store, "https://old.example.org")).toBeUndefined();
        expect(findTrustedOrigin(store, "https://fresh.example.org")).toBeDefined();
    });

    test("parseTrustedPublicKeysJSONL rejects UTF-8 BOM and malformed lines fail-closed", () => {
        expect(parseTrustedPublicKeysJSONL("")).toEqual([]);
        expect(() => parseTrustedPublicKeysJSONL("\uFEFF{}")).toThrow(/UTF-8 BOM/);
        expect(() => parseTrustedPublicKeysJSONL("not-json")).toThrow(/trusted-public-keys\.jsonl:1/);
    });

    test("readStoredSessionEvidence verifies SHA-256 content identity, UTF-8 byte ceiling and rejects tampered records", () => {
        const payload = {
            anchorPolicyId: "policy-1",
            evseId:         "DE*POI*E1*1",
            sessionId:      "sess-1",
            document:       '{"ok":true}',
            policySnapshot: '{"snapshot":true}'
        };
        const id = sessionEvidenceId(payload);
        const valid = readStoredSessionEvidence({
            ...payload,
            id,
            savedAt: "2026-11-29T12:00:00.000Z"
        });
        expect(valid.id).toBe(id);

        // Tampered document fails digest check
        expect(() => readStoredSessionEvidence({
            ...payload,
            document: '{"ok":false}',
            id,
            savedAt:  "2026-11-29T12:00:00.000Z"
        })).toThrow(/does not match its identity/);

        // Multibyte UTF-8 policySnapshot exceeding 2 MiB in bytes (even with < 2M UTF-16 code units) is rejected
        const oversizedSnapshot = "€".repeat(700_000); // 700k code units, 2.1M UTF-8 bytes > 2 MiB
        const oversizedPayload  = { ...payload, policySnapshot: oversizedSnapshot };
        expect(() => readStoredSessionEvidence({
            ...oversizedPayload,
            id:      sessionEvidenceId(oversizedPayload),
            savedAt: "2026-11-29T12:00:00.000Z"
        })).toThrow(/does not match its identity/);
    });

    test("sessionEVSEId rejects conflicting EVSE identities and fingerprintBytes validates hex bounds", () => {
        expect(sessionEVSEId({ EVSEId: "DE*POI*E1*1", EVSE: { "@id": "DE*POI*E1*1" } })).toBe("DE*POI*E1*1");
        expect(() => sessionEVSEId({ EVSEId: "DE*POI*E1*1", EVSE: { "@id": "DE*POI*E1*2" } }))
            .toThrow(/Conflicting EVSE identities/);

        expect(() => fingerprintBytes("")).toThrow();
        expect(() => fingerprintBytes("zz")).toThrow();
        expect(() => fingerprintBytes("aa".repeat(65))).toThrow();
    });

});
