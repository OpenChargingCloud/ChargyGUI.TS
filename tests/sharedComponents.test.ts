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
    });

    test("securityFingerprint and renderSecurityFingerprint produce deterministic drunken-bishop-v1 SVG", () => {
        const doc   = createTestDocument();
        const hex   = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        const bytes = fingerprintBytes(hex);
        const grid  = drunkenBishop(bytes);

        expect(grid).toHaveLength(fingerprintRasterWidth * fingerprintRasterHeight);
        expect(grid.reduce((sum, count) => sum + count, 0)).toBe(bytes.length * 4);

        const fig = renderSecurityFingerprint(hex, key => key, doc);
        expect(fig.getAttribute("data-fingerprint")).toBe(hex);
        expect(fig.getAttribute("data-raster-version")).toBe(fingerprintRasterVersion);
        expect(fig.getElementsByTagName("svg")).toHaveLength(1);
        expect(fig.getElementsByTagName("rect").length).toBeGreaterThan(0);
    });

    test("poiURLs validates EVSE IDs and constructs proof and priceStatements URLs", () => {
        expect(stationEVSEId("  DE*POI*E1*1  ")).toBe("DE*POI*E1*1");
        expect(() => stationEVSEId("../escape")).toThrow();
        expect(() => stationEVSEId("DE*POI*E1 1")).toThrow();

        expect(stationProofURL("https://poi.example/v1/?x=1#frag", "DE*POI*E1*1"))
            .toBe("https://poi.example/v1/EVSEs/DE*POI*E1*1/proof");
        expect(stationPriceStatementsURL("https://poi.example/v1/", "DE*POI*E1*1"))
            .toBe("https://poi.example/v1/EVSEs/DE*POI*E1*1/priceStatements");
    });

});
