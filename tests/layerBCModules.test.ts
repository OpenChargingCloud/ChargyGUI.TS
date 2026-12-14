/// <reference types="node" />
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { DOMImplementation } from "@oozcitak/dom";
import {
    POIPublicKey,
    TRUST_ANCHOR_CONTEXT,
    TRUST_ANCHOR_QR_PREFIX,
    TrustAnchor,
    type VersionComparison,
    type VerifiedMeterKeyBinding
} from "@open-charging-cloud/wwcp-poi";
import type { IBoundOCMFResult, IMeasurementValue } from "@open-charging-cloud/chargy-core";
import {
    anchorKeyTrustState,
    browserFileNameFromNameAndType,
    browserFileTypeFromName,
    browserFileTypeFromNameOrData,
    certificateTrustLabelKeys,
    downloadTrustAnchorData,
    evidenceForSession,
    exportSessionPOIEvidence,
    groupRoamingNetworks,
    keyStatementURL,
    liveEVSEId,
    loadPricePublicationReceipts,
    loadSessionPriceEvidence,
    loadStationProof,
    MemoryPOIObservedHistory,
    MemoryWitnessPolicy,
    meterSourceLabelKeys,
    normalizeDroppedSVGImageData,
    parseTrustAnchorData,
    parseTrustAnchorInput,
    readSessionPOIEvidence,
    renderMeterKeyProvenance,
    renderPOIConsistency,
    renderSessionMeterKey,
    renderTrustAnchorPreview,
    renderTrustAnchorValidation,
    replaceSessionPOIEvidence,
    roamingNetworkDisplayName,
    sessionEVSEId,
    sessionPOIContext,
    StationProofLoadError,
    trustAnchorStorageId,
    trustedAnchorHolders,
    witnessPolicySnapshot,
    type POITrustContext,
    type SessionMeterKeyCheck,
    type SessionPOIEvidence,
    type SessionPriceDocument,
    type StoredTrustAnchor
} from "../src/index.js";

function makeEd25519Key(seedByte: number, notAfter: string = "2030-01-01T00:00:00.000Z"): POIPublicKey {
    const pub             = new Uint8Array(32).fill(seedByte);
    const coseKey         = new Uint8Array([0xa4, 0x01, 0x01, 0x03, 0x27, 0x20, 0x06, 0x21, 0x58, 0x20, ...pub]);
    const thumbprintInput = new Uint8Array([0xa3, 0x01, 0x01, 0x20, 0x06, 0x21, 0x58, 0x20, ...pub]);
    const id              = createHash("sha256").update(thumbprintInput).digest("hex");
    return POIPublicKey.parse({
        "@context": "https://open.charging.cloud/contexts/wwcp/roamingNetwork/publicKey/v1",
        "@id":      id,
        key:        Buffer.from(coseKey).toString("base64"),
        notBefore:  "2025-01-01T00:00:00.000Z",
        notAfter
    });
}

function makeTrustAnchor(keyIds: readonly string[], options?: {
    id?: string;
    urls?: readonly string[];
    name?: Record<string, string>;
    description?: Record<string, string>;
}): TrustAnchor {
    const id = options?.id ?? "RN-TEST";
    return TrustAnchor.fromJSON({
        "@context":    TRUST_ANCHOR_CONTEXT,
        "@id":         id,
        name:          options?.name ?? { en: "Test Network", de: "Testnetzwerk" },
        description:   options?.description ?? { en: "Demo description" },
        urls:          [...(options?.urls ?? [`https://poi.example/v1/RNs/${id}`])],
        keys:          keyIds.map(keyId => [keyId]),
        minConsensus:  1
    });
}

function makeStoredAnchor(anchor: TrustAnchor, overrides?: Partial<StoredTrustAnchor>): StoredTrustAnchor {
    const qrCode = anchor.toQRCode();
    return {
        id:         trustAnchorStorageId(anchor),
        qrCode,
        sourceText: qrCode,
        importedAt: "2026-01-01T00:00:00Z",
        ...overrides
    };
}

/**
 * Enhances an @oozcitak/dom Document with minimal dataset/style/prepend shims so
 * browser-oriented pure view renderers execute faithfully in Node unit tests.
 */
function withTestDocument<T>(fn: (doc: Document) => T): T {
    const doc = new DOMImplementation().createHTMLDocument("ChargyGUI Layer B/C Test") as unknown as Document;
    const origCreateElement = (doc as { createElement: (tag: string) => HTMLElement }).createElement.bind(doc);

    const enhance = (el: HTMLElement): HTMLElement => {
        if (!("dataset" in el) || (el as { dataset?: unknown }).dataset === undefined) {
            const datasetProxy = new Proxy<Record<string, string | undefined>>({}, {
                get(_target, prop: string): string | undefined {
                    return el.getAttribute("data-" + prop.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase())) ?? undefined;
                },
                set(_target, prop: string, val: string): boolean {
                    el.setAttribute("data-" + prop.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase()), val);
                    return true;
                }
            });
            Object.defineProperty(el, "dataset", { value: datasetProxy, configurable: true });
        }
        if ((el as { style?: unknown }).style === undefined) {
            Object.defineProperty(el, "style", { value: {}, configurable: true });
        }
        if (typeof (el as { prepend?: unknown }).prepend !== "function") {
            Object.defineProperty(el, "prepend", {
                configurable: true,
                value: (...nodes: (Node | string)[]): void => {
                    const first = el.firstChild;
                    for (const node of nodes) {
                        const actual = typeof node === "string" ? doc.createTextNode(node) : node;
                        if (first !== null)
                            el.insertBefore(actual, first);
                        else
                            el.appendChild(actual);
                    }
                }
            });
        }
        return el;
    };

    Object.defineProperty(doc, "createElement", {
        configurable: true,
        value: (tag: string): HTMLElement => enhance(origCreateElement(tag))
    });

    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { value: doc, configurable: true });
    try {
        return fn(doc);
    }
    finally {
        if (previous !== undefined)
            Object.defineProperty(globalThis, "document", previous);
        else
            delete (globalThis as { document?: unknown }).document;
    }
}

describe("Layer B & C pure-logic modules", () => {

    test("browserFiles detects MIME types, filenames, and normalizes dropped SVGs", () => {
        expect(browserFileTypeFromName("a.svg", " image/svg+xml ")).toBe("image/svg+xml");
        expect(browserFileTypeFromName("a.SVG", "")).toBe("image/svg+xml");
        expect(browserFileTypeFromName("a.png", "")).toBe("image/png");
        expect(browserFileTypeFromName("a.jpg", "")).toBe("image/jpeg");
        expect(browserFileTypeFromName("a.jpeg", "")).toBe("image/jpeg");
        expect(browserFileTypeFromName("a.gif", "")).toBe("image/gif");
        expect(browserFileTypeFromName("a.webp", "")).toBe("image/webp");
        expect(browserFileTypeFromName("a.bmp", "")).toBe("image/bmp");
        expect(browserFileTypeFromName("a.bin", "")).toBe("");

        const xmlSvgBytes = new TextEncoder().encode('<?xml version="1.0"?><svg viewBox="0 0 100 50"><path d="M0 0"/><rect shape-rendering="auto"/></svg>');
        expect(browserFileTypeFromNameOrData("noext", "", xmlSvgBytes)).toBe("image/svg+xml");
        expect(browserFileTypeFromNameOrData("noext", "", new Uint8Array([1, 2, 3]))).toBe("");

        expect(browserFileNameFromNameAndType("  ", "image/svg+xml")).toBe("unknown.svg");
        expect(browserFileNameFromNameAndType("qr.svg", "image/svg+xml")).toBe("qr.svg");
        expect(browserFileNameFromNameAndType("qr", "image/png")).toBe("qr");

        // Non-SVG binary is returned untouched
        const pngBuf = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
        expect(normalizeDroppedSVGImageData("pic.png", "image/png", pngBuf)).toBe(pngBuf);

        // SVG extension with non-SVG content returned untouched
        const notSvg = new TextEncoder().encode("plain text").buffer;
        expect(normalizeDroppedSVGImageData("fake.svg", "image/svg+xml", notSvg)).toBe(notSvg);

        // XML without <svg> tag returned untouched
        const xmlNoSvg = new TextEncoder().encode('<?xml version="1.0"?><root/>').buffer;
        expect(normalizeDroppedSVGImageData("doc.svg", "image/svg+xml", xmlNoSvg)).toBe(xmlNoSvg);

        // Normalizes viewBox width/height, shape-rendering, style, and <path> (keeps existing <rect shape-rendering>)
        const normalized = normalizeDroppedSVGImageData("qr.svg", "image/svg+xml", xmlSvgBytes.buffer);
        const normalizedText = new TextDecoder().decode(normalized);
        expect(normalizedText).toContain('shape-rendering="crispEdges"');
        expect(normalizedText).toContain('style="image-rendering: pixelated"');
        expect(normalizedText).toContain('width="100"');
        expect(normalizedText).toContain('height="50"');
        expect(normalizedText).toContain('<path shape-rendering="crispEdges" d="M0 0"/>');
        expect(normalizedText).toContain('<rect shape-rendering="auto"/>');

        // Already-normalized SVG without unstyled paths is returned untouched
        const readyBuf = new TextEncoder().encode(
            '<svg width="10" height="10" shape-rendering="crispEdges" style="image-rendering: pixelated"></svg>'
        ).buffer;
        expect(normalizeDroppedSVGImageData("ready.svg", "image/svg+xml", readyBuf)).toBe(readyBuf);

        // SVG with invalid viewBox dimensions (0) still injects shape-rendering/style without bad width/height
        const zeroViewBox = new TextEncoder().encode('<svg viewBox="0 0 0 0"></svg>').buffer;
        const zeroNorm = new TextDecoder().decode(normalizeDroppedSVGImageData("z.svg", "image/svg+xml", zeroViewBox));
        expect(zeroNorm).not.toContain("width=");
        expect(zeroNorm).toContain('shape-rendering="crispEdges"');
    });

    test("anchorKeyTrust covers bundled, manual, unknown, deleted, and expired states", () => {
        const activeKey  = makeEd25519Key(11);
        const expiredKey = makeEd25519Key(12, "2025-06-01T00:00:00.000Z");
        const manualKey  = makeEd25519Key(13);
        const deletedKey = makeEd25519Key(14);
        const anchor     = makeTrustAnchor([activeKey.id, expiredKey.id, manualKey.id, deletedKey.id]);
        const record     = makeStoredAnchor(anchor, {
            trustedKeys: [{ id: manualKey.id, acceptedAt: "2026-01-01T00:00:00Z" }]
        });
        const at = Date.parse("2026-05-01T00:00:00Z");
        const bundled = [activeKey, expiredKey, deletedKey];
        const deleted = new Set([deletedKey.id]);

        expect(anchorKeyTrustState(anchor, "not-in-anchor", record, bundled, deleted, at)).toBe("unknown");
        expect(anchorKeyTrustState(anchor, activeKey.id, record, bundled, deleted, at)).toBe("bundled");
        expect(anchorKeyTrustState(anchor, expiredKey.id, record, bundled, deleted, at)).toBe("expired");
        expect(anchorKeyTrustState(anchor, manualKey.id, record, bundled, deleted, at)).toBe("manual");
        expect(anchorKeyTrustState(anchor, deletedKey.id, record, bundled, deleted, at)).toBe("deleted");
        expect(anchorKeyTrustState(anchor, manualKey.id, undefined, [], new Set(), at)).toBe("unknown");

        const holders = trustedAnchorHolders(anchor, record, bundled, deleted, at);
        expect(holders).toHaveLength(4);
        expect(holders.flat().sort()).toEqual([activeKey.id, manualKey.id].sort());
    });

    test("roamingNetworks isolates unverified policies and resolves display names with fallback", () => {
        const k1 = makeEd25519Key(21);
        const k2 = makeEd25519Key(22);
        const a1 = makeTrustAnchor([k1.id], { id: "RN-A", name: { fr: "Réseau A" } });
        const a2 = makeTrustAnchor([k2.id], { id: "RN-A", name: { de: "Netz A", en: "Net A" } });
        const a3 = makeTrustAnchor([k1.id], { id: "RN-B", name: {} });

        const r1 = makeStoredAnchor(a1);
        const r2 = makeStoredAnchor(a2, {
            downloadedData: { sourceURL: "https://poi.example/v1/RNs/RN-A/keyStatement", downloadedAt: "2026-01-01T00:00:00Z", text: "{bad" }
        });
        const r3 = makeStoredAnchor(a3);

        const groups = groupRoamingNetworks([r3, r2, r1], [k1, k2], new Set(), Date.parse("2026-05-01T00:00:00Z"));
        // Even though a1 and a2 share id "RN-A", both are unverified and stay in distinct isolated groups
        expect(groups).toHaveLength(3);
        expect(groups[0]?.identity).toMatch(/^unverified:/);
        expect(groups[1]?.identity).toMatch(/^unverified:/);

        const gFR    = groups.find(g => g.anchors[0]?.id === r1.id);
        const gDE    = groups.find(g => g.anchors[0]?.id === r2.id);
        const gEmpty = groups.find(g => g.anchors[0]?.id === r3.id);
        expect(gFR).toBeDefined();
        expect(gDE).toBeDefined();
        expect(gEmpty).toBeDefined();

        if (gDE !== undefined && gFR !== undefined && gEmpty !== undefined) {
            expect(roamingNetworkDisplayName(gDE, "de")).toBe("Netz A");
            expect(roamingNetworkDisplayName(gDE, "es")).toBe("Net A");
            expect(roamingNetworkDisplayName(gFR, "de")).toBe("Réseau A");
            expect(roamingNetworkDisplayName(gEmpty, "de")).toBe("RN-B");
        }
    });

    test("trustAnchorPreview parses QR, JSON, wrapper, URL, invalid, and unrelated inputs and renders views", () => {
        const k1 = makeEd25519Key(31);
        const anchor = makeTrustAnchor([k1.id]);
        const qr = anchor.toQRCode();

        expect(parseTrustAnchorInput(qr).kind).toBe("anchor");
        expect(parseTrustAnchorInput(JSON.stringify(anchor.toJSON())).kind).toBe("anchor");
        expect(parseTrustAnchorInput(JSON.stringify({ trustAnchor: anchor.toJSON() })).kind).toBe("anchor");
        expect(parseTrustAnchorInput(`https://poi.example/v1/RNs/RN-TEST?keys=${k1.id}`).kind).toBe("anchor");

        expect(parseTrustAnchorInput('{"foo":"bar"}').kind).toBe("other");
        expect(parseTrustAnchorInput("https://example.com/ordinary").kind).toBe("other");
        expect(parseTrustAnchorInput("just some text").kind).toBe("other");
        expect(parseTrustAnchorInput(`${TRUST_ANCHOR_QR_PREFIX}broken`).kind).toBe("invalid");
        expect(parseTrustAnchorInput(`{"@context":"${TRUST_ANCHOR_CONTEXT}","broken":true}`).kind).toBe("invalid");
        expect(parseTrustAnchorInput(`{"trustAnchor":"not-an-object"}`).kind).toBe("invalid");
        expect(parseTrustAnchorInput(`{"@context":"${TRUST_ANCHOR_CONTEXT}", bad json`).kind).toBe("invalid");

        withTestDocument(() => {
            const validSection = renderTrustAnchorValidation(
                { signatures: "valid", signers: "valid", quorum: "valid", validity: "valid" },
                key => key,
                3
            );
            expect(validSection.getAttribute("data-state")).toBe("valid");
            expect(validSection.textContent).toContain("trustAnchorBundledKeysLabel: 3");

            const invalidSection = renderTrustAnchorValidation(
                { signatures: "invalid", signers: "unavailable", quorum: "unavailable", reasons: { signatures: "bad sig" } },
                key => key
            );
            expect(invalidSection.getAttribute("data-state")).toBe("invalid");
            expect(invalidSection.textContent).toContain("bad sig");

            const unavailSection = renderTrustAnchorValidation(
                { signatures: "unavailable", signers: "unavailable", quorum: "unavailable" },
                key => key,
                0,
                "customUnavailable"
            );
            expect(unavailSection.getAttribute("data-state")).toBe("unavailable");
            expect(unavailSection.textContent).toContain("customUnavailable");

            let imported = false;
            let discarded = false;
            const previewEl = renderTrustAnchorPreview(
                { anchor, text: qr },
                "de",
                key => key,
                { busy: false, onImport: () => { imported = true; }, onDiscard: () => { discarded = true; } }
            );
            expect(previewEl.textContent).toContain("Testnetzwerk");
            const buttons = Array.from(previewEl.getElementsByTagName("button"));
            buttons.find(b => b.getAttribute("data-action") === "import")?.onclick?.(null as unknown as PointerEvent);
            buttons.find(b => b.getAttribute("data-action") === "discard")?.onclick?.(null as unknown as PointerEvent);
            expect(imported).toBe(true);
            expect(discarded).toBe(true);
        });
    });

    test("trustAnchorData validates keyStatementURL, parse errors, and bounded download errors", async () => {
        const k1 = makeEd25519Key(41);
        const anchor = makeTrustAnchor([k1.id], { urls: ["https://poi.example/v1/RNs/RN-TEST"] });
        expect(keyStatementURL("https://poi.example/v1/RNs/RN-TEST/?a=1#b"))
            .toBe("https://poi.example/v1/RNs/RN-TEST/keyStatement");

        expect(() => parseTrustAnchorData(anchor, {
            sourceURL: "https://other.example/keyStatement",
            downloadedAt: "2026-01-01T00:00:00Z",
            text: "{}"
        })).toThrow(/not from a source/);

        expect(() => parseTrustAnchorData(anchor, {
            sourceURL: "https://poi.example/v1/RNs/RN-TEST/keyStatement",
            downloadedAt: "2026-01-01T00:00:00Z",
            text: "[]"
        })).toThrow(/must be an object/);

        // Private / insecure anchor URLs are skipped and fail cleanly
        const privateAnchor = makeTrustAnchor([k1.id], { urls: ["https://127.0.0.1/v1/RNs/RN-TEST", "http://poi.example/v1/RNs/RN-TEST"] });
        await expect(downloadTrustAnchorData(privateAnchor, {
            signal: new AbortController().signal,
            fetch:  () => Promise.resolve(new Response("{}"))
        })).rejects.toThrow(/No source provided a usable key statement/);

        // HTTP 500 from remote source
        await expect(downloadTrustAnchorData(anchor, {
            signal: new AbortController().signal,
            fetch:  () => Promise.resolve(new Response("err", { status: 500 }))
        })).rejects.toThrow(/No source provided a usable key statement/);

        // Pre-aborted signal rethrows immediately
        const aborted = new AbortController();
        aborted.abort(new Error("user cancelled"));
        await expect(downloadTrustAnchorData(anchor, { signal: aborted.signal })).rejects.toThrow(/user cancelled/);
    });

    test("stationProofData, sessionPriceData, and pricePublicationData enforce transport policy and bounds", async () => {
        const k1 = makeEd25519Key(51);
        const anchor = makeTrustAnchor([k1.id], { urls: ["http://insecure.example/v1/RNs/RN-TEST", "https://poi.example/v1/RNs/RN-TEST"] });
        const mockContext = { verification: { anchor } } as unknown as POITrustContext;
        const visited: string[] = [];

        // stationProofData: first source blocked by transport policy, second returns 503 -> StationProofLoadError with 2 attempts
        await expect(loadStationProof(
            {
                resolve:       () => Promise.resolve(mockContext),
                verifyStation: () => Promise.reject(new Error("should not reach verify"))
            },
            "policy-1",
            "DE*POI*E1*1",
            {
                signal:   new AbortController().signal,
                onSource: url => { visited.push(url); },
                fetch:    () => Promise.resolve(new Response("down", { status: 503 }))
            }
        )).rejects.toBeInstanceOf(StationProofLoadError);
        expect(visited).toEqual(["https://poi.example/v1/RNs/RN-TEST/EVSEs/DE*POI*E1*1/proof"]);

        // stationProofData: success path with mirror fallback
        const verifiedStation = { context: mockContext, station: {} as never };
        const loaded = await loadStationProof(
            {
                resolve:       () => Promise.resolve(mockContext),
                verifyStation: () => Promise.resolve(verifiedStation)
            },
            "policy-1",
            "DE*POI*E1*1",
            {
                signal: new AbortController().signal,
                fetch:  () => Promise.resolve(new Response('{"ok":true}', { status: 200 }))
            }
        );
        expect(loaded.evseId).toBe("DE*POI*E1*1");
        expect(loaded.document.sourceURL).toBe("https://poi.example/v1/RNs/RN-TEST/EVSEs/DE*POI*E1*1/proof");

        // sessionPriceData: blocks insecure source and succeeds on https source wrapping array priceStatements
        const checkedPrice = await loadSessionPriceEvidence(
            ["http://blocked.example/v1", "https://poi.example/v1"],
            "DE*POI*E1*1",
            { proof: true },
            doc => Promise.resolve(doc),
            {
                signal: new AbortController().signal,
                fetch:  () => Promise.resolve(new Response("[]", { status: 200 }))
            }
        );
        expect(checkedPrice.origin).toBe("network");
        expect(checkedPrice.text).toContain("priceStatements");

        // sessionPriceData: all sources fail
        await expect(loadSessionPriceEvidence(
            ["https://poi.example/v1"],
            "DE*POI*E1*1",
            { proof: true },
            doc => Promise.resolve(doc),
            {
                signal: new AbortController().signal,
                fetch:  () => Promise.resolve(new Response("fail", { status: 502 }))
            }
        )).rejects.toThrow(/No source supplied usable session prices/);

        // pricePublicationData: rejects non-object text and empty/unbounded witness sources
        const witnessPolicy = await new MemoryWitnessPolicy().snapshot();
        const baseDoc: SessionPriceDocument = {
            origin:     "embedded",
            sourceURL:  "input:test.json",
            receivedAt: "2026-01-01T00:00:00Z",
            text:       "{}"
        };
        await expect(loadPricePublicationReceipts(
            { ...baseDoc, text: "[]" },
            witnessPolicy,
            { roamingNetworkId: "RN-1", evseId: "DE*POI*E1*1", digest: "d", priceStatementSHA256: "a", tariffSHA256: "b", checkpointIds: ["cp-1"] },
            doc => Promise.resolve(doc),
            { signal: new AbortController().signal }
        )).rejects.toThrow(/Original price evidence required/);

        await expect(loadPricePublicationReceipts(
            baseDoc,
            witnessPolicy,
            { roamingNetworkId: "RN-1", evseId: "DE*POI*E1*1", digest: "d", priceStatementSHA256: "a", tariffSHA256: "b", checkpointIds: ["cp-1"] },
            doc => Promise.resolve(doc),
            { signal: new AbortController().signal }
        )).rejects.toThrow(/No bounded authorized witness receipt sources/);
    });

    test("sessionPOIData parses, associates, replaces, validates conflicts, and exports POI evidence", () => {
        const validPayload = JSON.stringify({
            poiEvidence: {
                "@context":           sessionPOIContext,
                EVSEId:               "DE*POI*E1*1",
                sessionId:            "S-1",
                roamingNetworkId:     "RN-1",
                chargingStationProof: { ok: true },
                liveDocuments:        ['{"step":1}'],
                archiveAudit:         "audit-note"
            }
        });
        const entries = readSessionPOIEvidence(validPayload);
        expect(entries).toHaveLength(1);
        const ev = entries[0];
        if (ev === undefined)
            throw new Error("Expected parsed POI evidence");
        expect(ev.evseId).toBe("DE*POI*E1*1");
        expect(ev.sessionId).toBe("S-1");
        expect(ev.document?.origin).toBe("embedded");

        // Export round-trip & invalid export rejection
        const exported = exportSessionPOIEvidence(ev);
        expect(exported["@context"]).toBe(sessionPOIContext);
        expect(exported["EVSEId"]).toBe("DE*POI*E1*1");
        expect(() => exportSessionPOIEvidence({ evseId: "", error: "broken" })).toThrow(/Cannot export invalid/);

        // Unsupported context & bad fields produce error entries instead of throwing during read
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": "wrong" } }))[0]?.error)
            .toMatch(/Unsupported POI session evidence/);
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": sessionPOIContext, EVSEId: "DE*POI*E1*1", sessionId: "  " } }))[0]?.error)
            .toMatch(/Invalid POI session association/);
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": sessionPOIContext, EVSEId: "DE*POI*E1*1", roamingNetworkId: 42 } }))[0]?.error)
            .toMatch(/Invalid network hint/);
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": sessionPOIContext, EVSEId: "DE*POI*E1*1", liveDocuments: [123] } }))[0]?.error)
            .toMatch(/Invalid original live document archive/);
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": sessionPOIContext, EVSEId: "DE*POI*E1*1", archiveAudit: 99 } }))[0]?.error)
            .toMatch(/Invalid archival audit metadata/);
        expect(readSessionPOIEvidence(JSON.stringify({ poiEvidence: { "@context": sessionPOIContext, EVSEId: "DE*POI*E1*1", bootstrap: "bad" } }))[0]?.error)
            .toMatch(/Invalid POI bootstrap/);
        expect(readSessionPOIEvidence({ name: "empty.json" })).toEqual([]);
        expect(readSessionPOIEvidence({ name: "bin.dat", data: new Uint8Array([0xff, 0xfe]) })).toEqual([]);
        expect(readSessionPOIEvidence('{"other":1}')).toEqual([]);

        // sessionEVSEId conflict detection
        expect(sessionEVSEId({ EVSEId: "DE*POI*E1*1", EVSE: { "@id": "DE*POI*E1*1" }, ocmf: { chargePointIdentificationType: "EVSEID", chargePointIdentification: "DE*POI*E1*1" } }))
            .toBe("DE*POI*E1*1");
        expect(() => sessionEVSEId({ EVSEId: "DE*POI*E1*1", EVSE: { "@id": "DE*POI*E1*2" } }))
            .toThrow(/Conflicting EVSE identities/);

        // evidenceForSession matching, competing, wrong EVSE, and error propagation
        expect(evidenceForSession([ev], "DE*POI*E1*1", "S-1", 1)).toBe(ev);
        expect(() => evidenceForSession([ev, { ...ev }], "DE*POI*E1*1", "S-1", 1))
            .toThrow(/Multiple competing POI documents/);
        expect(() => evidenceForSession([ev], "DE*POI*E2*2", "S-1", 1))
            .toThrow(/belongs to another EVSE/);
        expect(() => evidenceForSession([{ evseId: "", error: "bad" }], "DE*POI*E1*1", "S-1", 1))
            .toThrow("bad");

        // replaceSessionPOIEvidence & liveEVSEId
        const updated: SessionPOIEvidence = { evseId: "DE*POI*E1*1", sessionId: "S-1", archiveAudit: "v2" };
        const replaced = replaceSessionPOIEvidence([ev], updated, "S-1", 1);
        expect(replaced).toEqual([{ ...updated, sourceSha256: ev.sourceSha256 }]);
        expect(liveEVSEId(null)).toBeUndefined();
        expect(liveEVSEId({ EVSE: null })).toBeUndefined();
        expect(liveEVSEId({ EVSE: { "@id": "DE*POI*E1*1" } })).toBe("DE*POI*E1*1");
    });

    test("meterKeyProvenance states the source and the certificate trust of a measurement key", () => {
        withTestDocument(doc => {
            const bare = { certificateChain: [], certificateThumbprints: [] };

            // Every source and every trust value has its own localization key; none reaches a view raw.
            for (const meterSource of ["evse-meter", "station-meter", "charging-station"] as const)
                for (const certificateTrust of ["none", "chain-verified", "ca-anchored"] as const) {
                    const rows = renderMeterKeyProvenance({ meterSource, certificateTrust, key: bare }, key => key, "en");
                    expect(rows).toHaveLength(2);
                    expect(rows[0]?.textContent).toBe(`poiMeterSource: ${meterSourceLabelKeys[meterSource]}`);
                    expect(rows[0]?.getAttribute("data-meter-source")).toBe(meterSource);
                    expect(rows[1]?.textContent).toBe(`poiMeterCertificateTrust: ${certificateTrustLabelKeys[certificateTrust]}`);
                    expect(rows[1]?.getAttribute("data-certificate-trust")).toBe(certificateTrust);
                }

            // A verified chain states its length, its validity window and every thumbprint.
            const anchored = renderMeterKeyProvenance({
                meterSource:      "station-meter",
                certificateTrust: "ca-anchored",
                key: {
                    certificateChain:       ["cert-1", "cert-2"],
                    certificateThumbprints: ["aa", "bb"],
                    certificateNotBefore:   Date.UTC(2026, 0, 1),
                    certificateNotAfter:    Date.UTC(2027, 0, 1)
                }
            }, key => key, "en", doc);
            expect(anchored).toHaveLength(6);
            expect(anchored[2]?.textContent).toBe("poiMeterCertificateChain: 2");
            expect(anchored[3]?.textContent).toContain("poiMeterCertificateValidity: ");
            expect(anchored[3]?.textContent).toContain("2026");
            expect(anchored[3]?.textContent).toContain("2027");
            expect(anchored[4]?.getAttribute("data-certificate-thumbprint")).toBe("aa");
            expect(anchored[4]?.textContent).toBe("aa");
            expect(anchored[5]?.getAttribute("data-certificate-thumbprint")).toBe("bb");

            // A half-open validity window is stated as such, from either side.
            const until = renderMeterKeyProvenance({
                meterSource: "evse-meter", certificateTrust: "chain-verified",
                key: { certificateChain: ["cert-1"], certificateThumbprints: [], certificateNotAfter: Date.UTC(2027, 0, 1) }
            }, key => key, "en", doc);
            expect(until[3]?.textContent).toContain(": … – ");
            const from = renderMeterKeyProvenance({
                meterSource: "evse-meter", certificateTrust: "chain-verified",
                key: { certificateChain: ["cert-1"], certificateThumbprints: [], certificateNotBefore: Date.UTC(2026, 0, 1) }
            }, key => key, "en", doc);
            expect(from[3]?.textContent.endsWith(" – …")).toBe(true);
        });
    });

    test("sessionMeterKeyView and poiConsistencyView render all verification and consistency states", () => {
        const sampleHex = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        const binding: VerifiedMeterKeyBinding = {
            evseId:            "DE*POI*E1*1",
            chargingStationId: "CS-1",
            meterId:           "M-1",
            meterSerialNumber: "SN-42",
            meterSource:       "evse-meter",
            signatureMethods:  ["ECDSA-secp256r1"],
            certificateTrust:  "none",
            key:               { id: sampleHex, idScheme: "sha256-spki", canonicalId: sampleHex, value: "04aa", encodings: [], algorithm: "ECDSA-secp256r1", sourceFormat: "spki-der", certificateChain: [], certificateThumbprints: [] },
            evidence: {
                verifiedAt:               1700000000000,
                validUntil:               1800000000000,
                association:              "current-snapshot",
                roamingNetworkId:         "RN-1",
                roamingNetworkOperatorId: "RNO-1",
                commitId:                 "commit-1",
                revision:                 1,
                treeRoot:                 "root-1",
                keyStatementDigest:       "ks-1"
            }
        };

        withTestDocument(() => {
            const clicked: IMeasurementValue[] = [];
            const mockReading = { timestamp: "2026-01-01T10:00:00Z", value: 12.5 } as unknown as IMeasurementValue;

            // Prepared (no result yet)
            const prepared = renderSessionMeterKey({ binding }, key => key, "en", v => { clicked.push(v); });
            expect(prepared.getAttribute("data-state")).toBe("valid");
            expect(prepared.getAttribute("data-check")).toBe("prepared");
            expect(prepared.getAttribute("data-meter-source")).toBe("evse-meter");
            expect(prepared.getAttribute("data-certificate-trust")).toBe("none");
            expect(prepared.textContent).toContain("poiMeterSourceEVSEMeter");
            expect(prepared.textContent).toContain("poiMeterCertificateTrustNone");

            // Verified start-only with clickable reading button
            const startOnlyResult: IBoundOCMFResult = {
                status:                "verified",
                signaturesValid:       true,
                signatureCount:        1,
                measurementCount:      1,
                association:           "current-snapshot",
                historicalAssociation: "not-proven",
                readingPhase:          "start-only",
                detail:                "start ok",
                binding,
                record:                { chargingSessions: [{ measurements: [{ unit: "kWh", values: [mockReading] }] }] } as unknown as NonNullable<IBoundOCMFResult["record"]>
            };
            const startOnlyEl = renderSessionMeterKey({ binding, result: startOnlyResult }, key => key, "en", v => { clicked.push(v); });
            expect(startOnlyEl.getAttribute("data-state")).toBe("valid");
            expect(startOnlyEl.textContent).toContain("poiMeterStartReadingVerified");
            expect(startOnlyEl.textContent).toContain("poiMeterConsumptionPending");
            const readingButtons = Array.from(startOnlyEl.getElementsByTagName("button")).filter(b => b.getAttribute("data-action") !== "copy-fingerprint");
            expect(readingButtons).toHaveLength(1);
            (readingButtons[0] as HTMLButtonElement).onclick?.(null as unknown as PointerEvent);
            expect(clicked).toEqual([mockReading]);

            // All other statuses
            const variants: readonly (Pick<IBoundOCMFResult, "status" | "signaturesValid"> & { expectedState: string })[] = [
                { status: "verified",          signaturesValid: true,  expectedState: "valid" },
                { status: "key-conflict",      signaturesValid: true,  expectedState: "warning" },
                { status: "key-conflict",      signaturesValid: false, expectedState: "warning" },
                { status: "unsupported",       signaturesValid: false, expectedState: "warning" },
                { status: "identity-conflict", signaturesValid: false, expectedState: "invalid" },
                { status: "record-conflict",   signaturesValid: false, expectedState: "invalid" },
                { status: "invalid-signature", signaturesValid: false, expectedState: "invalid" },
                { status: "evidence-expired",  signaturesValid: false, expectedState: "invalid" }
            ];
            for (const variant of variants) {
                const check: SessionMeterKeyCheck = {
                    binding,
                    result: {
                        status:                variant.status,
                        signaturesValid:       variant.signaturesValid,
                        signatureCount:        1,
                        measurementCount:      1,
                        association:           "current-snapshot",
                        historicalAssociation: "not-proven",
                        readingPhase:          "complete",
                        detail:                variant.status,
                        binding
                    }
                };
                const el = renderSessionMeterKey(check, key => key, "en", () => undefined);
                expect(el.getAttribute("data-state")).toBe(variant.expectedState);
                expect(el.getAttribute("data-check")).toBe(variant.status);
            }

            // poiConsistencyView: consistent (matches), historical, rejected
            const consistentEl = renderPOIConsistency({ accepted: true, status: "matches", issues: [], state: {} as never }, key => key);
            expect(consistentEl.getAttribute("data-state")).toBe("valid");
            expect(consistentEl.textContent).toContain("poiObservedConsistent");

            const historicalEl = renderPOIConsistency({ accepted: true, status: "historical", issues: [], state: {} as never }, key => key);
            expect(historicalEl.getAttribute("data-state")).toBe("valid");
            expect(historicalEl.textContent).toContain("poiObservedHistorical");

            const rejectedEl = renderPOIConsistency({
                accepted: false,
                status:   "rejected",
                issues:   [{ code: "FORK", chain: "operator", detail: "conflicting root" }],
                state:    {} as never
            } as unknown as VersionComparison, key => key);
            expect(rejectedEl.getAttribute("data-state")).toBe("invalid");
            expect(rejectedEl.textContent).toContain("FORK · operator · conflicting root");
        });
    });

    test("MemoryPOIObservedHistory and MemoryWitnessPolicy enforce scope integrity and size ceilings", async () => {
        const history = new MemoryPOIObservedHistory();
        const scope = { id: "s1", policyId: "p1", roamingNetworkId: "RN-1", operatorId: "RNO-1" };
        const started = await history.begin(scope);
        expect(started.id).toBe("s1");

        const report = await history.observe(scope, started.generation, [], "current", Date.parse("2026-01-01T00:00:00Z"), { chain: "c1", evidence: "{}" });
        expect(report.accepted).toBe(true);

        // Wrong generation rejects scope mismatch
        await expect(history.observe(scope, "wrong-gen", [], "current", Date.now()))
            .rejects.toThrow(/scope changed or was reset/);

        // Pre-aborted signal rejects
        const ac = new AbortController();
        ac.abort(new Error("aborted"));
        await expect(history.observe(scope, started.generation, [], "current", Date.now(), undefined, ac.signal))
            .rejects.toThrow("aborted");

        // Witness policy size cap > 1 MiB
        expect(() => witnessPolicySnapshot(" ".repeat(1024 * 1024 + 1))).toThrow(/exceeds 1 MiB/);
        const memWitness = new MemoryWitnessPolicy();
        const snap = await memWitness.snapshot();
        expect(snap.revision).toMatch(/^bundled:/);
        memWitness.set({
            "@context":            "https://open.charging.cloud/contexts/wwcp/witnessPublicationPolicy/v1",
            requiredOrganizations: 1,
            witnesses:             []
        });
        expect((await memWitness.snapshot()).policy.requiredOrganizations).toBe(1);
    });

});
