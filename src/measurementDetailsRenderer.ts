/*
 * Copyright (c) 2018-2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of ChargyGUI <https://github.com/OpenChargingCloud/ChargyGUI.TS>
 *
 * Licensed under the Affero GPL license, Version 3.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.gnu.org/licenses/agpl.html
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type {
    IMeasurementDetailField,
    IMeasurementDetailModel,
    IMeasurementValue
} from "@open-charging-cloud/chargy-core";
import { clearElement, createDiv, renderPrettyJSON } from "./domHelpers.js";

export interface IMeasurementDetailsTargets {
    readonly errorDiv:               HTMLDivElement;
    readonly introDiv:               HTMLDivElement;
    readonly infoDiv:                HTMLDivElement;
    readonly bufferValue:            HTMLDivElement;
    readonly hashedBufferValue:      HTMLDivElement;
    readonly publicKeyValue:         HTMLDivElement;
    readonly signatureExpectedValue: HTMLDivElement;
    readonly signatureCheckValue:    HTMLDivElement;
}

export interface IMeasurementDetailsRenderOptions {
    readonly onShowPKIDetails?: (pkiData: unknown) => void;
}

function setElementStyle(element: HTMLElement,
                         styles:  Partial<Pick<CSSStyleDeclaration, "display" | "fontFamily" | "maxHeight" | "overflowY" | "whiteSpace">>): void {

    const style = (element as { style?: CSSStyleDeclaration }).style;
    if (style === undefined)
        return;

    if (styles.display    !== undefined) style.display    = styles.display;
    if (styles.fontFamily !== undefined) style.fontFamily = styles.fontFamily;
    if (styles.maxHeight  !== undefined) style.maxHeight  = styles.maxHeight;
    if (styles.overflowY  !== undefined) style.overflowY  = styles.overflowY;
    if (styles.whiteSpace !== undefined) style.whiteSpace = styles.whiteSpace;

}

function getDirectElementChild(parent: Element | null, index: number): Element | undefined {

    if (parent === null)
        return undefined;

    let currentIndex = 0;
    for (let child = parent.firstChild; child !== null; child = child.nextSibling)
    {
        if (child.nodeType === 1)
        {
            if (currentIndex === index)
                return child as Element;
            currentIndex++;
        }
    }

    return undefined;

}

const defaultHeaders = new WeakMap<Element, readonly ChildNode[]>();
const pendingMeasurements = new WeakMap<HTMLElement, symbol>();

function setParentHeader(valueElement: HTMLElement, header: string | undefined): void {

    const firstChild = getDirectElementChild(valueElement.parentElement, 0);
    if (firstChild === undefined || firstChild === valueElement)
        return;
    if (header !== undefined) {
        if (!defaultHeaders.has(firstChild))
            defaultHeaders.set(firstChild, Array.from(firstChild.childNodes));
        firstChild.textContent = header;
    } else {
        const original = defaultHeaders.get(firstChild);
        if (original !== undefined) {
            clearElement(firstChild);
            for (const child of original)
                firstChild.appendChild(child);
            defaultHeaders.delete(firstChild);
        }
    }

}

function renderIntro(introDiv: HTMLDivElement,
                     intro:    IMeasurementDetailModel["intro"]): void {

    const doc        = introDiv.ownerDocument;
    const substitute = (text: string): string =>
        text.replace(/\{methodName\}|\{cryptoAlgorithm\}/g, token =>
            token === "{methodName}" ? intro.methodName : intro.cryptoAlgorithm
        );

    clearElement(introDiv);

    const importantTag = /<span class="important">([^<]*)<\/span>/g;
    let   lastIndex    = 0;
    let   match: RegExpExecArray | null;

    while ((match = importantTag.exec(intro.template)) !== null)
    {
        if (match.index > lastIndex)
            introDiv.appendChild(doc.createTextNode(substitute(intro.template.slice(lastIndex, match.index))));

        const span       = doc.createElement("span");
        span.className   = "important";
        span.textContent = substitute(match[1] ?? "");
        introDiv.appendChild(span);

        lastIndex = match.index + match[0].length;
    }

    if (lastIndex < intro.template.length)
        introDiv.appendChild(doc.createTextNode(substitute(intro.template.slice(lastIndex))));

}

function addVisualBufferLink(hexSlice:  string,
                             bufferDiv: HTMLDivElement,
                             lineDiv:   HTMLDivElement): void {

    const entry   = createDiv(bufferDiv, "entry", hexSlice);
    const lineId  = getDirectElementChild(lineDiv, 0);
    const lineVal = getDirectElementChild(lineDiv, 1);

    entry.onmouseenter = (): void => {
        lineId?.classList.add("overEntry");
        lineVal?.classList.add("overEntry");
    };

    entry.onmouseleave = (): void => {
        lineId?.classList.remove("overEntry");
        lineVal?.classList.remove("overEntry");
    };

    lineDiv.onmouseenter = (): void => {
        entry.classList.add("overEntry");
    };

    lineDiv.onmouseleave = (): void => {
        entry.classList.remove("overEntry");
    };

}

function renderFieldRow(row:       IMeasurementDetailField,
                        infoDiv:   HTMLDivElement,
                        bufferDiv: HTMLDivElement): void {

    const doc      = infoDiv.ownerDocument;
    const lineDiv  = createDiv(infoDiv, "row");
                     createDiv(lineDiv, "id", row.label);
    const valueDiv = createDiv(lineDiv, "value");

    if (row.lines !== undefined)
    {
        row.lines.forEach((item, index) => {
            if (index > 0)
                valueDiv.appendChild(doc.createElement("br"));
            valueDiv.appendChild(doc.createTextNode(item));
        });
    }
    else
    {
        const headline = row.value ?? "";
        if (headline.length > 0)
            valueDiv.appendChild(doc.createTextNode(headline));

        if (row.statusItems !== undefined && row.statusItems.length > 0)
        {
            if (headline.length > 0)
                valueDiv.appendChild(doc.createElement("br"));

            const statusSpan     = doc.createElement("span");
            statusSpan.className = "statusInfos";

            row.statusItems.forEach((item, index) => {
                if (index > 0)
                    statusSpan.appendChild(doc.createElement("br"));
                statusSpan.appendChild(doc.createTextNode(item));
            });

            valueDiv.appendChild(statusSpan);
        }
    }

    addVisualBufferLink(row.hexSlice, bufferDiv, lineDiv);

}

function renderOCMFPlainText(plainTextDiv: HTMLDivElement,
                             model:        Extract<IMeasurementDetailModel["plainText"], { kind: "ocmf" }>): void {

    const doc = plainTextDiv.ownerDocument;
    clearElement(plainTextDiv);

    const compactDiv     = doc.createElement("div");
    compactDiv.className = "compactValue";
    plainTextDiv.appendChild(compactDiv);

    const ocmfPrefix       = doc.createElement("span");
    ocmfPrefix.className   = "ocmfHighlight";
    ocmfPrefix.textContent = "OCMF";
    compactDiv.appendChild(ocmfPrefix);

    const rawBody    = model.raw.substring(4);
    const firstIndex = rawBody.indexOf("|");
    const lastIndex  = rawBody.lastIndexOf("|");

    if (firstIndex !== -1 && lastIndex !== -1 && lastIndex !== firstIndex)
    {
        if (firstIndex > 0)
            compactDiv.appendChild(doc.createTextNode(rawBody.substring(0, firstIndex)));

        const firstSep       = doc.createElement("span");
        firstSep.className   = "ocmfSeparator";
        firstSep.textContent = "|";
        compactDiv.appendChild(firstSep);

        compactDiv.appendChild(doc.createTextNode(rawBody.substring(firstIndex + 1, lastIndex)));

        const lastSep       = doc.createElement("span");
        lastSep.className   = "ocmfSeparator";
        lastSep.textContent = "|";
        compactDiv.appendChild(lastSep);

        const sigSpan       = doc.createElement("span");
        sigSpan.className   = "ocmfHighlight";
        sigSpan.textContent = rawBody.substring(lastIndex + 1);
        compactDiv.appendChild(sigSpan);
    }
    else if (firstIndex !== -1)
    {
        if (firstIndex > 0)
            compactDiv.appendChild(doc.createTextNode(rawBody.substring(0, firstIndex)));

        const firstSep       = doc.createElement("span");
        firstSep.className   = "ocmfSeparator";
        firstSep.textContent = "|";
        compactDiv.appendChild(firstSep);

        compactDiv.appendChild(doc.createTextNode(rawBody.substring(firstIndex + 1)));
    }
    else if (rawBody.length > 0)
    {
        compactDiv.appendChild(doc.createTextNode(rawBody));
    }

    setElementStyle(compactDiv, {
        fontFamily: "monospace",
        maxHeight:  "25vh",
        overflowY:  "scroll"
    });

    const prettyDiv     = doc.createElement("div");
    prettyDiv.className = "prettyValue";
    plainTextDiv.appendChild(prettyDiv);

    const prettyPrefix       = doc.createElement("span");
    prettyPrefix.className   = "ocmfHighlight";
    prettyPrefix.textContent = "OCMF";
    prettyDiv.appendChild(prettyPrefix);

    const prettySep1       = doc.createElement("span");
    prettySep1.className   = "ocmfSeparator";
    prettySep1.textContent = "|";
    prettyDiv.appendChild(prettySep1);
    prettyDiv.appendChild(doc.createElement("br"));

    renderPrettyJSON(prettyDiv, model.payload, model.payloadLabelResolver);

    const prettySep2       = doc.createElement("span");
    prettySep2.className   = "ocmfSeparator";
    prettySep2.textContent = "|";
    prettyDiv.appendChild(prettySep2);
    prettyDiv.appendChild(doc.createElement("br"));

    renderPrettyJSON(prettyDiv, model.signature, model.signatureLabelResolver);

    compactDiv.onclick = (): void => {
        setElementStyle(compactDiv, { display: "none" });
        setElementStyle(prettyDiv,  { display: "block" });
    };

    prettyDiv.onclick = (): void => {
        setElementStyle(compactDiv, { display: "block" });
        setElementStyle(prettyDiv,  { display: "none" });
    };

}

function renderPublicKey(publicKeyDiv: HTMLDivElement,
                         model:        NonNullable<IMeasurementDetailModel["publicKey"]>,
                         options?:     IMeasurementDetailsRenderOptions): void {

    const doc = publicKeyDiv.ownerDocument;
    setParentHeader(publicKeyDiv, model.header);

    switch (model.kind)
    {
        case "plain":
            if (model.value.length > 0)
                publicKeyDiv.textContent = model.value;
            break;

        case "leadingFour":
            clearElement(publicKeyDiv);
            if (model.value.startsWith("04"))
            {
                const leadingSpan       = doc.createElement("span");
                leadingSpan.className   = "leadingFour";
                leadingSpan.textContent = "04";
                publicKeyDiv.appendChild(leadingSpan);
                publicKeyDiv.appendChild(
                    doc.createTextNode(" " + (model.value.substring(2).match(/.{1,8}/g)?.join(" ") ?? (model.fallback ?? "")))
                );
            }
            else
            {
                publicKeyDiv.textContent = model.value.match(/.{1,8}/g)?.join(" ") ?? (model.fallback ?? "");
            }
            break;

        case "derXY":
            clearElement(publicKeyDiv);
            publicKeyDiv.appendChild(doc.createTextNode("der: " + model.value));
            publicKeyDiv.appendChild(doc.createElement("br"));
            publicKeyDiv.appendChild(doc.createElement("br"));
            publicKeyDiv.appendChild(doc.createTextNode("x:\u00A0\u00A0 " + (model.x ?? "-")));
            publicKeyDiv.appendChild(doc.createElement("br"));
            publicKeyDiv.appendChild(doc.createTextNode("y:\u00A0\u00A0 " + (model.y ?? "-")));
            break;
    }

    const signatureContainer = getDirectElementChild(publicKeyDiv.parentElement, 3);
    if (signatureContainer !== undefined)
    {
        clearElement(signatureContainer);

        if (model.signatures !== undefined)
        {
            for (const sig of model.signatures)
            {
                const sigDiv = doc.createElement("div");
                if (sig.clickable === true)
                    sigDiv.classList.add("signature");

                const icon     = doc.createElement("i");
                icon.className = sig.valid ? "fas fa-check-circle" : "fas fa-times-circle";
                icon.setAttribute("aria-hidden", "true");
                sigDiv.appendChild(icon);
                sigDiv.appendChild(doc.createTextNode(sig.signer));

                if (sig.clickable === true && options?.onShowPKIDetails !== undefined)
                {
                    const onShowPKIDetails = options.onShowPKIDetails;
                    sigDiv.onclick = (): void => {
                        onShowPKIDetails(sig);
                    };
                }

                signatureContainer.appendChild(sigDiv);
            }
        }
    }

}

function renderExpectedSignature(signatureDiv: HTMLDivElement,
                                 model:        NonNullable<IMeasurementDetailModel["expectedSignature"]>): void {

    const doc = signatureDiv.ownerDocument;
    setParentHeader(signatureDiv, model.header);

    switch (model.kind)
    {
        case "plain":
            signatureDiv.textContent = model.value ?? "";
            break;

        case "rs":
            clearElement(signatureDiv);
            signatureDiv.appendChild(doc.createTextNode((model.prefixR ?? "r: ") + (model.r ?? "")));
            signatureDiv.appendChild(doc.createElement("br"));
            signatureDiv.appendChild(doc.createTextNode((model.prefixS ?? "s: ") + (model.s ?? "")));
            break;

        case "derRS":
            clearElement(signatureDiv);
            signatureDiv.appendChild(doc.createTextNode((model.valueLabel ?? "der") + ": " + (model.value ?? "-")));
            signatureDiv.appendChild(doc.createElement("br"));
            signatureDiv.appendChild(doc.createElement("br"));
            signatureDiv.appendChild(doc.createTextNode("R:\u00A0\u00A0 " + (model.r ?? "-")));
            signatureDiv.appendChild(doc.createElement("br"));
            signatureDiv.appendChild(doc.createTextNode("S:\u00A0\u00A0 " + (model.s ?? "-")));
            break;
    }

}

function renderVerificationBadge(container: HTMLDivElement,
                                 valid:     boolean,
                                 text:      string): void {

    const doc = container.ownerDocument;
    clearElement(container);
    container.setAttribute("data-state", valid ? "valid" : "invalid");

    const icon     = doc.createElement("i");
    icon.className = valid ? "fas fa-check-circle" : "fas fa-times-circle";
    icon.setAttribute("aria-hidden", "true");

    const description       = doc.createElement("div");
    description.id          = "description";
    description.textContent = text;

    container.appendChild(icon);
    container.appendChild(description);

}

function resetMeasurementDetails(targets: IMeasurementDetailsTargets): void {
    pendingMeasurements.delete(targets.signatureCheckValue);
    targets.signatureCheckValue.removeAttribute("data-state");
    for (const element of [targets.errorDiv, targets.introDiv, targets.infoDiv, targets.bufferValue,
                           targets.hashedBufferValue, targets.publicKeyValue, targets.signatureExpectedValue,
                           targets.signatureCheckValue])
        clearElement(element);
    for (const value of [targets.bufferValue, targets.hashedBufferValue, targets.publicKeyValue, targets.signatureExpectedValue])
        setParentHeader(value, undefined);
    const signers = getDirectElementChild(targets.publicKeyValue.parentElement, 3);
    if (signers !== undefined)
        clearElement(signers);
    setElementStyle(targets.bufferValue, { fontFamily: "", whiteSpace: "", maxHeight: "", overflowY: "" });
}

/**
 * Renders a DOM-free IMeasurementDetailModel produced by ChargyCore into the
 * caller-provided measurement details dialog elements using safe DOM APIs only.
 */
export function renderMeasurementDetails(model:    IMeasurementDetailModel,
                                         targets:  IMeasurementDetailsTargets,
                                         options?: IMeasurementDetailsRenderOptions): void {

    resetMeasurementDetails(targets);
    renderIntro(targets.introDiv, model.intro);

    setParentHeader(targets.bufferValue, model.plainText.header);

    switch (model.plainText.kind)
    {
        case "fields":
            for (const row of model.plainText.rows)
                renderFieldRow(row, targets.infoDiv, targets.bufferValue);
            break;

        case "ocmf":
            renderOCMFPlainText(targets.bufferValue, model.plainText);
            break;

        case "preformatted":
            targets.bufferValue.textContent = model.plainText.text;
            setElementStyle(targets.bufferValue, {
                fontFamily: "monospace",
                whiteSpace: "pre",
                maxHeight:  "25vh",
                overflowY:  "scroll"
            });
            break;

        case "text":
            targets.bufferValue.textContent = model.plainText.text;
            break;
    }

    setParentHeader(targets.hashedBufferValue, model.hashedPlainText.header);
    targets.hashedBufferValue.textContent = model.hashedPlainText.value;

    if (model.publicKey !== undefined)
        renderPublicKey(targets.publicKeyValue, model.publicKey, options);

    if (model.expectedSignature !== undefined)
        renderExpectedSignature(targets.signatureExpectedValue, model.expectedSignature);

    if (model.signatureCheck !== undefined)
        renderVerificationBadge(targets.signatureCheckValue, model.signatureCheck.valid, model.signatureCheck.text);

}

/**
 * Builds the verification detail model via ChargyCore and renders it into the
 * given DOM targets. Returns an Error if the measurement could not be rendered.
 */
export async function renderMeasurementValueDetails(measurementValue: IMeasurementValue,
                                                    targets:          IMeasurementDetailsTargets,
                                                    options?:         IMeasurementDetailsRenderOptions): Promise<Error | undefined> {

    resetMeasurementDetails(targets);
    if (measurementValue.method == null)
        return new Error("Missing measurement verification method!");

    const request = Symbol();
    pendingMeasurements.set(targets.signatureCheckValue, request);
    let model: IMeasurementDetailModel | Error;
    try {
        model = await measurementValue.method.BuildMeasurementDetails(measurementValue);
    } catch (error) {
        if (pendingMeasurements.get(targets.signatureCheckValue) === request)
            throw error;
        return undefined;
    }
    if (pendingMeasurements.get(targets.signatureCheckValue) !== request)
        return undefined;
    if (model instanceof Error)
        return model;
    renderMeasurementDetails(model, targets, options);
    return undefined;

}
