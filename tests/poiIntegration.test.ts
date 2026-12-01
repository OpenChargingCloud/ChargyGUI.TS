/// <reference types="node" />
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
    browserFileTypeFromNameOrData,
    emptyTrustedOriginsStore,
    findTrustedOrigin,
    getDefaultPOIFetch,
    hasSessionPOIContext,
    isLoopbackHost,
    isPrivateNetworkHost,
    originalLiveInput,
    parseTrustedOriginsStore,
    parseTrustedPublicKeysJSONL,
    pollTargetProblem,
    pruneExpiredTrustedOrigins,
    readResponseWithinLimit,
    removeTrustedOrigin,
    sanitizeRetentionMonths,
    sanitizeTrustLabel,
    serializeTrustedOriginsStore,
    setDefaultPOIFetch,
    touchTrustedOrigin,
    transportProtocolProblem,
    trustedOriginExpiry,
    trustLabelForOrigin,
    upsertTrustedOrigin
} from "../src/index.js";

function makeEd25519POIPublicKeyJSON(seedByte: number): { id: string; json: Record<string, unknown> } {
    const pub = new Uint8Array(32).fill(seedByte);
    // RFC 9052 deterministic COSE_Key: { 1: 1 (OKP), 3: -8 (EdDSA), -1: 6 (Ed25519), -2: pub }
    const coseKey = new Uint8Array([0xa4, 0x01, 0x01, 0x03, 0x27, 0x20, 0x06, 0x21, 0x58, 0x20, ...pub]);
    // RFC 9679 COSE Key Thumbprint canonical map: { 1: 1, -1: 6, -2: pub }
    const thumbprintInput = new Uint8Array([0xa3, 0x01, 0x01, 0x20, 0x06, 0x21, 0x58, 0x20, ...pub]);
    const id = createHash("sha256").update(thumbprintInput).digest("hex");
    return {
        id,
        json: {
            "@context":  "https://open.charging.cloud/contexts/wwcp/roamingNetwork/publicKey/v1",
            "@id":       id,
            key:         Buffer.from(coseKey).toString("base64"),
            format:      "COSE_Key",
            algorithm:   "Ed25519",
            validFrom:   "2025-01-01T00:00:00Z",
            validUntil:  "2030-01-01T00:00:00Z",
            description: { en: "Test Identity Key" }
        }
    };
}

describe("ChargyGUI WWCP POI & transport modules", () => {

    test("hasSessionPOIContext is false without POI evidence or live state and true otherwise", () => {
        expect(hasSessionPOIContext(undefined, false)).toBe(false);
        expect(hasSessionPOIContext([], false)).toBe(false);
        expect(hasSessionPOIContext(undefined, true)).toBe(true);
        expect(hasSessionPOIContext([{ evseId: "DE*POI*E1*1" }], false)).toBe(true);
    });

    test("originalLiveInput safely ignores binary PNG payloads without throwing", () => {
        const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe]);
        expect(originalLiveInput([{ name: "qr.png", data: pngBytes }])).toBeUndefined();
    });

    test("setDefaultPOIFetch allows overriding and restoring the default POI fetch transport", () => {
        const previous = getDefaultPOIFetch();
        const custom: typeof fetch = () => Promise.resolve(new Response("{}"));
        try {
            setDefaultPOIFetch(custom);
            expect(getDefaultPOIFetch()).toBe(custom);
        }
        finally {
            setDefaultPOIFetch(previous);
        }
        expect(getDefaultPOIFetch()).toBe(previous);
    });

    test("readResponseWithinLimit enforces payload size ceiling across header, streaming, and bodyless paths", async () => {
        const ok = await readResponseWithinLimit(new Response("hello"), 10);
        expect(new TextDecoder().decode(ok)).toBe("hello");

        await expect(readResponseWithinLimit(new Response("0123456789abcdef"), 8))
            .rejects.toThrow(/exceeds configured limit/);

        // Content-Length header pre-rejection before reading body
        const oversizedHeader = new Response("small", { headers: { "content-length": "999" } });
        await expect(readResponseWithinLimit(oversizedHeader, 100))
            .rejects.toThrow(/exceeds configured limit/);

        // Multi-chunk streaming concatenation
        const multiChunkStream = new ReadableStream<Uint8Array>({
            start(controller): void {
                controller.enqueue(new Uint8Array([65, 66]));
                controller.enqueue(new Uint8Array([67, 68]));
                controller.close();
            }
        });
        const streamed = await readResponseWithinLimit(new Response(multiChunkStream), 10);
        expect(new TextDecoder().decode(streamed)).toBe("ABCD");

        // Bodyless Response fallback via arrayBuffer (within limit and over limit)
        const bodylessOk = {
            headers:     new Headers(),
            body:        null,
            arrayBuffer: (): Promise<ArrayBuffer> => Promise.resolve(new Uint8Array([1, 2, 3]).buffer)
        } as unknown as Response;
        expect((await readResponseWithinLimit(bodylessOk, 5)).byteLength).toBe(3);

        const bodylessTooBig = {
            headers:     new Headers({ "content-length": "invalid" }),
            body:        null,
            arrayBuffer: (): Promise<ArrayBuffer> => Promise.resolve(new Uint8Array(12).buffer)
        } as unknown as Response;
        await expect(readResponseWithinLimit(bodylessTooBig, 5))
            .rejects.toThrow(/exceeds configured limit/);
    });

    test("browserFileTypeFromNameOrData detects PNG by extension and inline SVG by content", () => {
        expect(browserFileTypeFromNameOrData("qr.png", "", new Uint8Array([1, 2, 3]))).toBe("image/png");
        const svg = new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
        expect(browserFileTypeFromNameOrData("qr", "", svg)).toBe("image/svg+xml");
    });

    test("pollTargetProblem and transportProtocolProblem enforce scheme, IPv6-embedded IPv4, and allowances", () => {
        expect(pollTargetProblem(new URL("https://poi.example/proof"), false)).toBeNull();
        expect(pollTargetProblem(new URL("http://poi.example/proof"), false)).not.toBeNull();
        expect(pollTargetProblem(new URL("http://poi.example/proof"), false, { insecureTransports: true })).toBeNull();
        expect(pollTargetProblem(new URL("wss://poi.example/live"), false)).toMatch(/over https/);
        expect(transportProtocolProblem(new URL("wss://poi.example/live"), false)).toBeNull();
        expect(transportProtocolProblem(new URL("ws://poi.example/live"), false, { insecureTransports: true })).toBeNull();
        expect(transportProtocolProblem(new URL("ws://poi.example/live"), false)).toMatch(/unencrypted ws/);
        expect(transportProtocolProblem(new URL("ftp://poi.example/file"), false)).toMatch(/only encrypted transports/);
        expect(pollTargetProblem(new URL("https://192.168.1.5/proof"), false, { privateNetworkTransports: true })).toBeNull();
        expect(pollTargetProblem(new URL("http://127.0.0.1:8080/proof"), true)).toBeNull();

        // Embedded IPv4 forms: IPv4-compatible, NAT64, dotted IPv4-in-IPv6, invalid IPv4 octets
        expect(isLoopbackHost("[::7f00:1]")).toBe(true);
        expect(isLoopbackHost("[64:ff9b::7f00:1]")).toBe(true);
        expect(isLoopbackHost("[::ffff:127.0.0.1]")).toBe(true);
        expect(isLoopbackHost("999.0.0.1")).toBe(false);
        expect(isLoopbackHost("[2001:db8::1]")).toBe(false);
        expect(isPrivateNetworkHost("[2001:db8::1]")).toBe(false);
        expect(isPrivateNetworkHost("[fc00::1]")).toBe(true);
        expect(isPrivateNetworkHost("[fe90::1]")).toBe(true);
        expect(isPrivateNetworkHost("[fea0::1]")).toBe(true);
        expect(isPrivateNetworkHost("[feb0::1]")).toBe(true);
        expect(isPrivateNetworkHost("poi.example")).toBe(false);
    });

    test("liveLinkTrust store lifecycle: touch, remove, expiry month-end clamping, serialize, and edge cases", () => {
        const store = emptyTrustedOriginsStore();
        const origin = "https://cpo.example";
        const t0 = "2026-08-31T12:00:00.000Z";
        const first = upsertTrustedOrigin(store, origin, "allow", "CPO Alpha", t0);
        expect(first.since).toBe(t0);

        // Updating with same decision preserves original `since`
        const second = upsertTrustedOrigin(store, origin, "allow", "CPO Alpha", "2026-09-01T12:00:00.000Z");
        expect(second.since).toBe(t0);
        expect(second.salt).not.toBe(first.salt);

        // Touch within 1h granularity returns false; beyond 1h updates lastUsed; unknown origin returns false
        expect(touchTrustedOrigin(store, "https://unknown.example", new Date("2026-09-01T12:30:00.000Z"))).toBe(false);
        expect(touchTrustedOrigin(store, origin, new Date("2026-09-01T12:30:00.000Z"))).toBe(false);
        expect(touchTrustedOrigin(store, origin, new Date("2026-09-01T14:00:00.000Z"))).toBe(true);

        // Calendar month clamping: Aug 31 + 6 months -> Feb 28 (non-leap year 2027)
        const augEntry = { ...second, lastUsed: "2026-08-31T10:00:00.000Z" };
        const clampedExpiry = trustedOriginExpiry(augEntry, 6);
        expect(clampedExpiry?.toISOString()).toBe("2027-02-28T10:00:00.000Z");
        expect(trustedOriginExpiry(augEntry, null)).toBeNull();
        expect(trustedOriginExpiry({ ...augEntry, lastUsed: "", since: "not-a-date" }, 6)).toBeNull();

        // Retention null disables pruning
        store.retentionMonths = null;
        expect(pruneExpiredTrustedOrigins(store, new Date("2099-01-01T00:00:00Z"))).toBe(false);
        store.retentionMonths = 6;

        // Round-trip serialization
        const serialized = serializeTrustedOriginsStore(store);
        const restored = parseTrustedOriginsStore(serialized);
        expect(findTrustedOrigin(restored, origin)?.decision).toBe("allow");

        // Remove existing vs non-existing
        expect(removeTrustedOrigin(store, origin)).toBe(true);
        expect(removeTrustedOrigin(store, origin)).toBe(false);

        // Edge cases for parseTrustedOriginsStore, sanitizeTrustLabel, trustLabelForOrigin, sanitizeRetentionMonths
        expect(parseTrustedOriginsStore(null).origins).toHaveLength(0);
        expect(parseTrustedOriginsStore("{not-json").origins).toHaveLength(0);
        expect(parseTrustedOriginsStore("[]").origins).toHaveLength(0);
        expect(parseTrustedOriginsStore('{"retentionMonths":6,"origins":"bad"}').origins).toHaveLength(0);
        expect(parseTrustedOriginsStore('{"retentionMonths":null,"origins":[null,{"algorithm":"x","salt":"","hash":"h","decision":"allow"},{"algorithm":"x","salt":"s","hash":"h","decision":"maybe"},{"algorithm":"HMAC-SHA-256","salt":"***","hash":"***","decision":"deny"}]}').origins).toHaveLength(1);
        expect(sanitizeTrustLabel(123)).toBe("");
        expect(trustLabelForOrigin("My CPO", "not-a-url")).toBe("My CPO");
        expect(sanitizeRetentionMonths("invalid")).toBe(6);
    });

    test("parseTrustedPublicKeysJSONL parses valid COSE Ed25519 keys and rejects duplicates", () => {
        const key1 = makeEd25519POIPublicKeyJSON(1);
        const key2 = makeEd25519POIPublicKeyJSON(2);

        const parsed = parseTrustedPublicKeysJSONL(
            `\n${JSON.stringify(key1.json)}\r\n\n${JSON.stringify(key2.json)}\n`,
            "bundle.jsonl"
        );
        expect(parsed).toHaveLength(2);
        expect(parsed[0]?.id).toBe(key1.id);
        expect(parsed[1]?.id).toBe(key2.id);

        expect(() => parseTrustedPublicKeysJSONL(
            `${JSON.stringify(key1.json)}\n${JSON.stringify(key1.json)}`,
            "dup.jsonl"
        )).toThrow(/dup\.jsonl:2: Duplicate trusted public key/);
    });

});
