import { describe, expect, test } from "vitest";
import { DOMImplementation } from "@oozcitak/dom";
import type { IMeasurementDetailModel } from "@open-charging-cloud/chargy-core";
import {
    createDiv,
    createDiv2,
    escapeHTML,
    renderMeasurementDetails,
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

function createTargets(doc: Document): {
    targets:                IMeasurementDetailsTargets;
    plainTextHeader:        HTMLElement;
    hashedHeader:           HTMLElement;
    publicKeyHeader:        HTMLElement;
    publicKeySigContainer:  HTMLElement;
    expectedSigHeader:      HTMLElement;
} {
    const root = doc.createElement("div");
    const makeSection = (): { section: HTMLDivElement; header: HTMLDivElement; value: HTMLDivElement; extra: HTMLDivElement } => {
        const section = doc.createElement("div");
        const header  = doc.createElement("div");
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

    const bufferSection = makeSection();
    const hashedSection = makeSection();
    const pkSection     = makeSection();
    const sigSection    = makeSection();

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
            { "<script>k</script>": "<img src=x onerror=alert(1)>", count: 42, ok: true },
            (_path, key) => `<b>${key}</b>`
        );

        expect(container.getElementsByTagName("script")).toHaveLength(0);
        expect(container.getElementsByTagName("img")).toHaveLength(0);
        expect(container.getElementsByTagName("b")).toHaveLength(0);
        expect(container.textContent).toContain("<b><script>k</script></b>");
        expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
        expect(container.textContent).toContain("42");
    });

    test("renderMeasurementDetails renders fields, visual buffer, leadingFour key, signatures and badge safely", () => {
        const doc = createTestDocument();
        const { targets, plainTextHeader, publicKeyHeader, publicKeySigContainer } = createTargets(doc);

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
                    { label: "Status", value: "00", statusItems: ["OK", "<b>no-html</b>"], hexSlice: "00" }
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

        renderMeasurementDetails(model, targets);

        expect(plainTextHeader.textContent).toBe("Plain text (320 Bytes, hex)");
        expect(findByClass(targets.introDiv, "important")).toHaveLength(2);
        expect(findByClass(targets.infoDiv, "row")).toHaveLength(2);
        expect(targets.infoDiv.getElementsByTagName("b")).toHaveLength(0);
        expect(findByClass(targets.bufferValue, "entry")).toHaveLength(2);
        expect(publicKeyHeader.textContent).toBe("Public Key (hex)");
        expect(findByClass(targets.publicKeyValue, "leadingFour")[0]?.textContent).toBe("04");
        expect(publicKeySigContainer.getElementsByTagName("img")).toHaveLength(0);
        expect(publicKeySigContainer.textContent).toContain("<img src=x onerror=alert(1)>");
        expect(targets.signatureCheckValue.textContent).toBe("Valid signature");

        renderMeasurementDetails({
            intro: model.intro,
            plainText: {kind: "fields", rows: [{label: "Second", value: "B", hexSlice: "ff"}]},
            hashedPlainText: {value: "second hash"}
        }, targets);
        expect(targets.infoDiv.textContent).toBe("SecondB");
        expect(targets.bufferValue.textContent).toBe("ff");
        expect(targets.hashedBufferValue.textContent).toBe("second hash");
        for (const slot of [targets.publicKeyValue, targets.signatureExpectedValue, targets.signatureCheckValue,
                            publicKeySigContainer, publicKeyHeader, plainTextHeader])
            expect(slot.textContent).toBe("");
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
