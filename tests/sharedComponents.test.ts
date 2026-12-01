import { describe, expect, test } from "vitest";
import { DOMImplementation } from "@oozcitak/dom";
import {
    createSafeExternalLink,
    drunkenBishop,
    fingerprintBytes,
    fingerprintRasterHeight,
    fingerprintRasterVersion,
    fingerprintRasterWidth,
    renderSecurityFingerprint,
    setIconContent,
    setLocalizedContent,
    stationEVSEId,
    stationPriceStatementsURL,
    stationProofURL
} from "../src/index.js";

function createTestDocument(): Document {
    const impl = new DOMImplementation();
    return impl.createHTMLDocument("ChargyGUI Shared Components Test") as unknown as Document;
}

describe("ChargyGUI shared presentation components", () => {

    test("createSafeExternalLink allows http/https and rejects javascript/data URLs", () => {
        const doc = createTestDocument();

        const httpsNode = createSafeExternalLink("GraphDefined", "https://graphdefined.com/path", doc);
        expect(httpsNode.nodeType).toBe(1);
        expect((httpsNode as HTMLAnchorElement).getAttribute("href")).toBe("https://graphdefined.com/path");
        expect((httpsNode as HTMLAnchorElement).getAttribute("rel")).toBe("noopener noreferrer");

        const jsNode = createSafeExternalLink("Evil", "javascript:alert(1)", doc);
        expect(jsNode.nodeType).toBe(3);
        expect(jsNode.textContent).toBe("Evil");

        const dataNode = createSafeExternalLink("Data", "data:text/html,<script>alert(1)</script>", doc);
        expect(dataNode.nodeType).toBe(3);
        expect(dataNode.textContent).toBe("Data");

        const httpNode = createSafeExternalLink("Plain", "http://example.com/info", doc);
        expect(httpNode.nodeType).toBe(1);
        expect((httpNode as HTMLAnchorElement).getAttribute("href")).toBe("http://example.com/info");

        const emptyNode = createSafeExternalLink("Empty", "   ", doc);
        expect(emptyNode.nodeType).toBe(3);

        const missingNode = createSafeExternalLink("Missing", undefined, doc);
        expect(missingNode.nodeType).toBe(3);

        const malformedNode = createSafeExternalLink("Malformed", "not a url", doc);
        expect(malformedNode.nodeType).toBe(3);
    });

    test("setLocalizedContent allows only span.important and neutralizes arbitrary HTML", () => {
        const doc = createTestDocument();
        const el  = doc.createElement("div");

        setLocalizedContent(el, 'Hello <span class="important">World</span> <img src=x onerror=alert(1)>');

        expect(el.getElementsByTagName("img")).toHaveLength(0);
        const spans = el.getElementsByTagName("span");
        expect(spans).toHaveLength(1);
        expect(spans.item(0)?.textContent).toBe("World");
        expect(el.textContent).toBe("Hello World <img src=x onerror=alert(1)>");

        // Leading span with no prefix or suffix text
        setLocalizedContent(el, '<span class="important">Only</span>');
        expect(el.textContent).toBe("Only");
    });

    test("setIconContent renders decorative icon and plain text without HTML injection", () => {
        const doc = createTestDocument();
        const el  = doc.createElement("div");

        setIconContent(el, "fas fa-check", "<b>OK</b>");

        expect(el.getElementsByTagName("b")).toHaveLength(0);
        const icons = el.getElementsByTagName("i");
        expect(icons).toHaveLength(1);
        expect(icons.item(0)?.getAttribute("aria-hidden")).toBe("true");
        expect(el.textContent).toBe(" <b>OK</b>");

        // Icon without text
        setIconContent(el, "fas fa-lock");
        expect(el.getElementsByTagName("i")).toHaveLength(1);
        expect(el.textContent).toBe("");
    });

    test("securityFingerprint and renderSecurityFingerprint produce deterministic drunken-bishop-v1 SVG", async () => {
        const doc   = createTestDocument();
        const hex   = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        const bytes = fingerprintBytes(hex);
        const grid  = drunkenBishop(bytes);

        expect(grid).toHaveLength(fingerprintRasterWidth * fingerprintRasterHeight);
        expect(grid.reduce((sum, count) => sum + count, 0)).toBe(bytes.length * 4);

        expect(() => fingerprintBytes("")).toThrow(/1 to 64 bytes/);
        expect(() => fingerprintBytes("012")).toThrow(/1 to 64 bytes/);
        expect(() => drunkenBishop(new Uint8Array(0))).toThrow(/1 to 64 bytes/);
        expect(() => drunkenBishop(new Uint8Array(65))).toThrow(/1 to 64 bytes/);

        const fig = renderSecurityFingerprint(hex, key => key, doc);
        expect(fig.getAttribute("data-fingerprint")).toBe(hex);
        expect(fig.getAttribute("data-raster-version")).toBe(fingerprintRasterVersion);
        expect(fig.getElementsByTagName("svg")).toHaveLength(1);
        expect(fig.getElementsByTagName("rect").length).toBeGreaterThan(0);

        // Short fingerprint (<= 20 chars) is rendered verbatim without ellipsis
        const shortHex = "0123456789abcdef";
        const shortFig = renderSecurityFingerprint(shortHex, key => key, doc);
        const codes    = shortFig.getElementsByTagName("code");
        expect(codes.item(0)?.textContent).toBe(shortHex);

        // Copy button success and failure paths
        const button = fig.getElementsByTagName("button").item(0);
        const status = fig.getElementsByTagName("span").item(0);
        expect(button).not.toBeNull();
        expect(status).not.toBeNull();

        const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
        let copied = "";
        try {
            Object.defineProperty(globalThis, "navigator", {
                configurable: true,
                value: { clipboard: { writeText: (value: string): Promise<void> => { copied = value; return Promise.resolve(); } } }
            });
            await (button?.onclick as unknown as () => Promise<void>)();
            expect(copied).toBe(hex);
            expect(status?.textContent).toBe("fingerprintCopiedLabel");
            expect(button?.disabled).toBe(false);

            Object.defineProperty(globalThis, "navigator", {
                configurable: true,
                value: { clipboard: { writeText: (): Promise<void> => Promise.reject(new Error("denied")) } }
            });
            await (button?.onclick as unknown as () => Promise<void>)();
            expect(status?.textContent).toBe("fingerprintCopyFailed");
            expect(button?.disabled).toBe(false);
        }
        finally {
            if (originalNavigator !== undefined)
                Object.defineProperty(globalThis, "navigator", originalNavigator);
        }
    });

    test("poiURLs validates EVSE IDs and constructs proof and priceStatements URLs", () => {
        expect(stationEVSEId("  DE*POI*E1*1  ")).toBe("DE*POI*E1*1");
        expect(() => stationEVSEId("")).toThrow();
        expect(() => stationEVSEId(".")).toThrow();
        expect(() => stationEVSEId("..")).toThrow();
        expect(() => stationEVSEId("a".repeat(257))).toThrow();
        expect(() => stationEVSEId("DE\x00POI")).toThrow();
        expect(() => stationEVSEId("DE\x7fPOI")).toThrow();
        expect(() => stationEVSEId("../escape")).toThrow();
        expect(() => stationEVSEId("DE*POI*E1 1")).toThrow();

        expect(stationProofURL("https://poi.example/v1/?x=1#frag", "DE*POI*E1*1"))
            .toBe("https://poi.example/v1/EVSEs/DE*POI*E1*1/proof");
        expect(stationPriceStatementsURL("https://poi.example/v1/", "DE*POI*E1*1"))
            .toBe("https://poi.example/v1/EVSEs/DE*POI*E1*1/priceStatements");
    });

});
