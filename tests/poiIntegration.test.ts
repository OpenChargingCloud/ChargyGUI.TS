import { describe, expect, test } from "vitest";
import {
    browserFileTypeFromNameOrData,
    getDefaultPOIFetch,
    hasSessionPOIContext,
    originalLiveInput,
    pollTargetProblem,
    readResponseWithinLimit,
    setDefaultPOIFetch
} from "../src/index.js";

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

    test("readResponseWithinLimit enforces payload size ceiling", async () => {
        const ok = await readResponseWithinLimit(new Response("hello"), 10);
        expect(new TextDecoder().decode(ok)).toBe("hello");

        await expect(readResponseWithinLimit(new Response("0123456789abcdef"), 8))
            .rejects.toThrow(/exceeds configured limit/);
    });

    test("browserFileTypeFromNameOrData detects PNG by extension and inline SVG by content", () => {
        expect(browserFileTypeFromNameOrData("qr.png", "", new Uint8Array([1, 2, 3]))).toBe("image/png");
        const svg = new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
        expect(browserFileTypeFromNameOrData("qr", "", svg)).toBe("image/svg+xml");
    });

    test("pollTargetProblem rejects plaintext http by default and allows https", () => {
        expect(pollTargetProblem(new URL("https://poi.example/proof"), false)).toBeNull();
        expect(pollTargetProblem(new URL("http://poi.example/proof"), false)).not.toBeNull();
    });

});
