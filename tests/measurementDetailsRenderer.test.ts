import { describe, expect, test } from "vitest";
import { DOMImplementation } from "@oozcitak/dom";
import type { IMeasurementDetailModel, IMeasurementValue } from "@open-charging-cloud/chargy-core";
import {
    createDiv,
    createDiv2,
    escapeHTML,
    renderMeasurementDetails,
    renderMeasurementValueDetails,
    renderPrettyJSON,
    SessionElementRegistry,
    type IMeasurementDetailsTargets
} from "../src/index.js";

function createTestDocument(): Document {
    const impl = new DOMImplementation();
    return impl.createHTMLDocument("ChargyGUI Test") as unknown as Document;
}

function findByClass(root: Element, className: string): Element[] {
    const matches: Element[] = [];
    const walk = (el: Element): void => {
        if (el.classList.contains(className)) {
            matches.push(el);
        }
        for (const child of Array.from(el.children)) {
            walk(child);
        }
    };
    walk(root);
    return matches;
}

function createTargets(doc: Document, defaultHeaderText: string = ""): {
    targets:                IMeasurementDetailsTargets;
    plainTextHeader:        HTMLElement;
    hashedHeader:           HTMLElement;
    publicKeyHeader:        HTMLElement;
    publicKeySigContainer:  HTMLElement;
    expectedSigHeader:      HTMLElement;
} {
    const root = doc.createElement("div");
    const makeSection = (label: string): { section: HTMLDivElement; header: HTMLDivElement; value: HTMLDivElement; extra: HTMLDivElement } => {
        const section = doc.createElement("div");
        const header  = doc.createElement("div");
        if (label !== "")
            header.textContent = label;
        const value   = doc.createElement("div");
        const spacer  = doc.createElement("div");
        const extra   = doc.createElement("div");
        section.appendChild(header);
        section.appendChild(value);
        section.appendChild(spacer);
        section.appendChild(extra);
        root.appendChild(section);
        return { section, header, value, extra };
    };

    const bufferSection = makeSection(defaultHeaderText !== "" ? `${defaultHeaderText}:buffer` : "");
    const hashedSection = makeSection(defaultHeaderText !== "" ? `${defaultHeaderText}:hash` : "");
    const pkSection     = makeSection(defaultHeaderText !== "" ? `${defaultHeaderText}:pk` : "");
    const sigSection    = makeSection(defaultHeaderText !== "" ? `${defaultHeaderText}:sig` : "");

    const targets: IMeasurementDetailsTargets = {
        errorDiv:               doc.createElement("div"),
        introDiv:               doc.createElement("div"),
        infoDiv:                doc.createElement("div"),
        bufferValue:            bufferSection.value,
        hashedBufferValue:      hashedSection.value,
        publicKeyValue:         pkSection.value,
        signatureExpectedValue: sigSection.value,
        signatureCheckValue:    doc.createElement("div")
    };

    return {
        targets,
        plainTextHeader:       bufferSection.header,
        hashedHeader:          hashedSection.header,
        publicKeyHeader:       pkSection.header,
        publicKeySigContainer: pkSection.extra,
        expectedSigHeader:     sigSection.header
    };
}

describe("ChargyGUI safe DOM helpers and renderer", () => {

    test("escapeHTML encodes all HTML-significant characters", () => {
        expect(escapeHTML(`<img src="x" onerror='alert(1)'> & test`)).toBe(
            "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; test"
        );
    });

    test("createDiv and createDiv2 insert untrusted text safely as text nodes", () => {
        const doc    = createTestDocument();
        const parent = doc.createElement("div");
        const div    = createDiv(parent, "row", "<img src=x onerror=alert(1)>");
        const pair   = createDiv2(parent, "field", "<b>label</b>", "<script>x</script>");

        expect(div.getElementsByTagName("img")).toHaveLength(0);
        expect(div.textContent).toBe("<img src=x onerror=alert(1)>");
        expect(pair.getElementsByTagName("b")).toHaveLength(0);
        expect(pair.getElementsByTagName("script")).toHaveLength(0);
        expect(pair.children[0]?.textContent).toBe("<b>label</b>");
        expect(pair.children[1]?.textContent).toBe("<script>x</script>");
    });

    test("renderPrettyJSON builds syntax-highlighted DOM nodes without XSS injection", () => {
        const doc       = createTestDocument();
        const container = doc.createElement("div");

        renderPrettyJSON(
            container,
            { "<script>k</script>": "<img src=x onerror=alert(1)>", count: 42, ok: true, items: [null, "a"] },
            (_path, key) => `<b>${key}</b>`
        );

        expect(container.getElementsByTagName("script")).toHaveLength(0);
        expect(container.getElementsByTagName("img")).toHaveLength(0);
        expect(container.getElementsByTagName("b")).toHaveLength(0);
        expect(container.textContent).toContain("<b><script>k</script></b>");
        expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
        expect(container.textContent).toContain("42");
        expect(container.textContent).toContain("null");
    });

    test("renderMeasurementDetails renders fields, visual buffer, leadingFour key, signatures, badge and resets cleanly", () => {
        const doc = createTestDocument();
        const { targets, plainTextHeader, publicKeyHeader, publicKeySigContainer } = createTargets(doc, "Default");
        const pkiClicks: unknown[] = [];

        const model: IMeasurementDetailModel = {
            intro: {
                methodName:      "EMHCrypt01",
                cryptoAlgorithm: "ECDSA secp192r1",
                template:        'Method <span class="important">{methodName}</span> (<span class="important">{cryptoAlgorithm}</span>)'
            },
            plainText: {
                kind:   "fields",
                header: "Plain text (320 Bytes, hex)",
                rows: [
                    { label: "Meter", value: "M-1", hexSlice: "01020304" },
                    { label: "Status", value: "00", statusItems: ["OK", "<b>no-html</b>"], hexSlice: "00" },
                    { label: "Lines", lines: ["L1", "L2"], hexSlice: "aa" }
                ]
            },
            hashedPlainText: {
                header: "Hashed plain text",
                value:  "deadbeef 01234567"
            },
            publicKey: {
                header:     "Public Key (hex)",
                kind:       "leadingFour",
                value:      "04aabbccdd11223344",
                signatures: [
                    { valid: true, signer: "<img src=x onerror=alert(1)>", clickable: true }
                ]
            },
            expectedSignature: {
                header: "Expected signature",
                kind:   "rs",
                r:      "11111111",
                s:      "22222222"
            },
            signatureCheck: {
                valid: true,
                text:  "Valid signature"
            }
        };

        renderMeasurementDetails(model, targets, {
            onShowPKIDetails: data => { pkiClicks.push(data); }
        });

        expect(plainTextHeader.textContent).toBe("Plain text (320 Bytes, hex)");
        expect(findByClass(targets.introDiv, "important")).toHaveLength(2);
        expect(findByClass(targets.infoDiv, "row")).toHaveLength(3);
        expect(targets.infoDiv.getElementsByTagName("b")).toHaveLength(0);
        expect(findByClass(targets.bufferValue, "entry")).toHaveLength(3);
        expect(publicKeyHeader.textContent).toBe("Public Key (hex)");
        expect(findByClass(targets.publicKeyValue, "leadingFour")[0]?.textContent).toBe("04");
        expect(publicKeySigContainer.getElementsByTagName("img")).toHaveLength(0);
        expect(publicKeySigContainer.textContent).toContain("<img src=x onerror=alert(1)>");
        expect(targets.signatureCheckValue.textContent).toBe("Valid signature");
        expect(targets.signatureCheckValue.getAttribute("data-state")).toBe("valid");

        // Trigger signer PKI callback and verify signer data is forwarded
        const clickableSig = findByClass(publicKeySigContainer, "signature")[0] as HTMLElement | undefined;
        clickableSig?.onclick?.(null as unknown as PointerEvent);
        expect(pkiClicks).toHaveLength(1);
        expect((pkiClicks[0] as { signer?: string }).signer).toBe("<img src=x onerror=alert(1)>");

        // Subsequent render clears previous slots and restores default headers
        renderMeasurementDetails({
            intro: model.intro,
            plainText: { kind: "fields", rows: [{ label: "Second", value: "B", hexSlice: "ff" }] },
            hashedPlainText: { value: "second hash" }
        }, targets);
        expect(targets.infoDiv.textContent).toBe("SecondB");
        expect(targets.bufferValue.textContent).toBe("ff");
        expect(targets.hashedBufferValue.textContent).toBe("second hash");
        expect(plainTextHeader.textContent).toBe("Default:buffer");
        expect(publicKeyHeader.textContent).toBe("Default:pk");
        expect(targets.signatureCheckValue.getAttribute("data-state")).toBeNull();
        for (const slot of [targets.publicKeyValue, targets.signatureExpectedValue, targets.signatureCheckValue, publicKeySigContainer])
            expect(slot.textContent).toBe("");
    });

    test("renderMeasurementDetails handles OCMF, preformatted, text, derXY, derRS, plain formats and safe intro substitution", () => {
        const doc = createTestDocument();
        const { targets } = createTargets(doc);

        // Safe single-pass substitution: $& and {cryptoAlgorithm} inside methodName must not be expanded
        renderMeasurementDetails({
            intro: {
                methodName:      "OCMF-$&-{cryptoAlgorithm}",
                cryptoAlgorithm: "ECDSA-P256",
                template:        'Verify <span class="important">{methodName}</span> with <span class="important">{cryptoAlgorithm}</span>'
            },
            plainText: {
                kind:                   "ocmf",
                header:                 "OCMF Payload",
                raw:                    'OCMF|{"FV":"1.0"}|{"SD":"abcd"}',
                payload:                { FV: "1.0" },
                signature:              { SD: "abcd" },
                payloadLabelResolver:   (_path, key) => key,
                signatureLabelResolver: (_path, key) => key
            },
            hashedPlainText: { value: "sha256-hex" },
            publicKey: {
                kind:  "derXY",
                value: "30593013",
                x:     "aaaa",
                y:     "bbbb"
            },
            expectedSignature: {
                kind:  "derRS",
                value: "3045",
                r:     "1111",
                s:     "2222"
            },
            signatureCheck: { valid: false, text: "Invalid signature" }
        }, targets);

        expect(targets.introDiv.textContent).toBe("Verify OCMF-$&-{cryptoAlgorithm} with ECDSA-P256");
        expect(findByClass(targets.bufferValue, "compactValue")).toHaveLength(1);
        expect(findByClass(targets.bufferValue, "prettyValue")).toHaveLength(1);
        expect(targets.publicKeyValue.textContent).toContain("der: 30593013");
        expect(targets.publicKeyValue.textContent).toContain("x:");
        expect(targets.signatureExpectedValue.textContent).toContain("der: 3045");
        expect(targets.signatureCheckValue.getAttribute("data-state")).toBe("invalid");

        // Preformatted & plain variants
        renderMeasurementDetails({
            intro: { methodName: "PCDF", cryptoAlgorithm: "P-256", template: "{methodName}" },
            plainText: { kind: "preformatted", text: "line1\nline2" },
            hashedPlainText: { value: "hash" },
            publicKey: { kind: "plain", value: "plain-pk" },
            expectedSignature: { kind: "plain", value: "plain-sig" }
        }, targets);
        expect(targets.bufferValue.textContent).toBe("line1\nline2");
        expect(targets.publicKeyValue.textContent).toBe("plain-pk");
        expect(targets.signatureExpectedValue.textContent).toBe("plain-sig");

        // Plain text variant & non-04 leadingFour
        renderMeasurementDetails({
            intro: { methodName: "EDL40", cryptoAlgorithm: "P-192", template: "{methodName}" },
            plainText: { kind: "text", text: "raw-text" },
            hashedPlainText: { value: "hash2" },
            publicKey: { kind: "leadingFour", value: "02aabbccdd" }
        }, targets);
        expect(targets.bufferValue.textContent).toBe("raw-text");
        expect(targets.publicKeyValue.textContent).toBe("02aabbcc dd");
    });

    test("renderMeasurementValueDetails handles missing method, errors, and discards superseded concurrent renders", async () => {
        const doc = createTestDocument();
        const { targets } = createTargets(doc);

        // Missing verification method
        const missingErr = await renderMeasurementValueDetails({} as IMeasurementValue, targets);
        expect(missingErr).toBeInstanceOf(Error);

        // Concurrent render race: slow first request must be discarded once fast second request completes
        let resolveSlow!: (model: IMeasurementDetailModel) => void;
        const slowPromise = new Promise<IMeasurementDetailModel>(resolve => { resolveSlow = resolve; });
        const slowValue = {
            method: { BuildMeasurementDetails: (): Promise<IMeasurementDetailModel> => slowPromise }
        } as unknown as IMeasurementValue;
        const fastValue = {
            method: {
                BuildMeasurementDetails: (): Promise<IMeasurementDetailModel> => Promise.resolve({
                    intro:           { methodName: "FAST", cryptoAlgorithm: "P-256", template: "{methodName}" },
                    plainText:       { kind: "text", text: "fast-payload" },
                    hashedPlainText: { value: "fast-hash" },
                    signatureCheck:  { valid: true, text: "Fast OK" }
                })
            }
        } as unknown as IMeasurementValue;

        const slowRun = renderMeasurementValueDetails(slowValue, targets);
        const fastErr = await renderMeasurementValueDetails(fastValue, targets);
        expect(fastErr).toBeUndefined();
        expect(targets.hashedBufferValue.textContent).toBe("fast-hash");

        resolveSlow({
            intro:           { methodName: "SLOW", cryptoAlgorithm: "P-256", template: "{methodName}" },
            plainText:       { kind: "text", text: "slow-payload" },
            hashedPlainText: { value: "slow-hash" },
            signatureCheck:  { valid: false, text: "Slow Bad" }
        });
        expect(await slowRun).toBeUndefined();
        // Fast result must remain intact
        expect(targets.hashedBufferValue.textContent).toBe("fast-hash");
        expect(targets.signatureCheckValue.textContent).toBe("Fast OK");
        expect(targets.signatureCheckValue.getAttribute("data-state")).toBe("valid");

        // Superseded rejection must also be swallowed silently without overwriting active UI
        let rejectSlow!: (err: Error) => void;
        const rejectingPromise = new Promise<IMeasurementDetailModel>((_resolve, reject) => { rejectSlow = reject; });
        const rejectingValue = {
            method: { BuildMeasurementDetails: (): Promise<IMeasurementDetailModel> => rejectingPromise }
        } as unknown as IMeasurementValue;
        const supersededReject = renderMeasurementValueDetails(rejectingValue, targets);
        await renderMeasurementValueDetails(fastValue, targets);
        rejectSlow(new Error("stale failure"));
        expect(await supersededReject).toBeUndefined();
        expect(targets.hashedBufferValue.textContent).toBe("fast-hash");

        // Returned Error from active request is propagated and targets stay reset
        const errorValue = {
            method: { BuildMeasurementDetails: (): Promise<Error> => Promise.resolve(new Error("malformed record")) }
        } as unknown as IMeasurementValue;
        const returnedError = await renderMeasurementValueDetails(errorValue, targets);
        expect(returnedError?.message).toBe("malformed record");
        expect(targets.hashedBufferValue.textContent).toBe("");
    });

    test("SessionElementRegistry associates DOM elements outside ChargyCore session objects", () => {
        const doc      = createTestDocument();
        const registry = new SessionElementRegistry();
        const session  = { "@id": "session-1" };
        const div      = doc.createElement("div");

        registry.set(session, div);
        expect(registry.get(session)).toBe(div);
        expect("GUI" in session).toBe(false);
        registry.delete(session);
        expect(registry.get(session)).toBeUndefined();
    });

});
