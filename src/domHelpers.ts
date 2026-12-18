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

export function escapeHTML(text: string): string {

    return text.replace(/&/g, "&amp;")
               .replace(/</g, "&lt;")
               .replace(/>/g, "&gt;")
               .replace(/"/g, "&quot;")
               .replace(/'/g, "&#39;");

}

function resolveDocument(node: Node): Document {

    return node.ownerDocument ?? document;

}

export function clearElement(element: Element): void {

    if (typeof element.replaceChildren === "function")
    {
        element.replaceChildren();
        return;
    }

    while (element.firstChild !== null)
        element.removeChild(element.firstChild);

}

export function createDiv(parent:    HTMLElement,
                          className?: string,
                          text?:      string): HTMLDivElement {

    const child = resolveDocument(parent).createElement("div");

    if (className !== undefined && className !== "")
        child.className = className;

    if (text !== undefined)
        child.textContent = text;

    parent.appendChild(child);
    return child;

}

export function createDiv2(parent:         HTMLElement,
                           childClassName: string,
                           childAText:     string,
                           value:          string | Node): HTMLDivElement {

    const doc   = resolveDocument(parent);
    const child = doc.createElement("div");
    child.className = childClassName;

    const childA = doc.createElement("div");
    childA.className   = childClassName + "Id";
    childA.textContent = childAText;
    child.appendChild(childA);

    const childB = doc.createElement("div");
    childB.className = childClassName + "Value";
    if (typeof value === "string")
        childB.textContent = value;
    else
        childB.appendChild(value);
    child.appendChild(childB);

    parent.appendChild(child);
    return child;

}

// Legacy PascalCase aliases to ease migration from older ChargyCore imports.
export const CreateDiv: typeof createDiv   = createDiv;
export const CreateDiv2: typeof createDiv2 = createDiv2;

export function createIcon(iconClassName: string,
                           doc:           Document = document): HTMLElement {

    const icon = doc.createElement("i");
    icon.className = iconClassName;
    icon.setAttribute("aria-hidden", "true");
    return icon;

}

export function setIconContent(element:       Element,
                               iconClassName: string,
                               text?:         string,
                               separator:     string = " "): void {

    const doc = resolveDocument(element);
    clearElement(element);
    element.appendChild(createIcon(iconClassName, doc));

    if (text !== undefined && text !== "")
        element.appendChild(doc.createTextNode(separator + text));

}

export function appendRelevanceBadge(parent: HTMLElement,
                                     label:  string): void {

    const doc = resolveDocument(parent);
    parent.appendChild(doc.createTextNode(" "));

    const span       = parent.appendChild(doc.createElement("span"));
    span.className   = "relevance";
    span.textContent = "(" + label + ")";

}

export function createSafeExternalLink(text:   string,
                                       rawURL: string | undefined,
                                       doc:    Document = document): HTMLAnchorElement | Text {

    if (rawURL !== undefined && rawURL.trim() !== "")
    {
        try
        {
            const parsed = new URL(rawURL.trim());

            if (parsed.protocol === "https:" || parsed.protocol === "http:")
            {
                const anchor       = doc.createElement("a");
                anchor.href        = parsed.href;
                anchor.target      = "_blank";
                anchor.rel         = "noopener noreferrer";
                anchor.setAttribute("href", parsed.href);
                anchor.setAttribute("target", "_blank");
                anchor.setAttribute("rel", "noopener noreferrer");
                anchor.textContent = text;
                return anchor;
            }
        }
        catch
        {
            // Fall back to plain text for malformed or relative URLs.
        }
    }

    return doc.createTextNode(text);

}

export function createTextPopup(text: string,
                                doc:  Document = document): HTMLDivElement {

    const popup       = doc.createElement("div");
    popup.textContent = text;
    return popup;

}

const importantSpanPattern = /<span class="important">([\s\S]*?)<\/span>/g;

/**
 * Renders localized text without innerHTML.
 * Only the single trusted `<span class="important">...</span>` highlight used
 * in bundled i18n messages is converted into a span element; everything else
 * becomes plain text nodes.
 */
export function setLocalizedContent(element: HTMLElement,
                                    message: string): void {

    const doc = resolveDocument(element);
    clearElement(element);

    let lastIndex = 0;

    for (const match of message.matchAll(importantSpanPattern))
    {
        const matchIndex = match.index;
        const innerText  = match[1] ?? "";

        if (matchIndex > lastIndex)
            element.appendChild(doc.createTextNode(message.slice(lastIndex, matchIndex)));

        const span       = doc.createElement("span");
        span.className   = "important";
        span.textContent = innerText;
        element.appendChild(span);

        lastIndex = matchIndex + match[0].length;
    }

    if (lastIndex < message.length)
        element.appendChild(doc.createTextNode(message.slice(lastIndex)));

}

export function openFullscreen(): void {

    if (document.fullscreenEnabled && !document.fullscreenElement)
        void document.documentElement.requestFullscreen();

}

export function closeFullscreen(): void {

    if (document.fullscreenElement)
        void document.exitFullscreen();

}

function appendSpan(parent: HTMLElement, className: string, text: string): void {

    const span       = parent.ownerDocument.createElement("span");
    span.className   = className;
    span.textContent = text;
    parent.appendChild(span);

}

function appendPrettyJSONNode(parent:      HTMLElement,
                              value:       unknown,
                              indentLevel: number,
                              path:        string,
                              keyLookup:   (path: string, key: string) => string): void {

    const doc    = parent.ownerDocument;
    const indent = "\u00A0".repeat(indentLevel * 4);

    if (Array.isArray(value))
    {
        parent.appendChild(doc.createTextNode("["));
        parent.appendChild(doc.createElement("br"));

        value.forEach((item, index) => {
            parent.appendChild(doc.createTextNode(indent + "\u00A0\u00A0\u00A0\u00A0"));
            appendPrettyJSONNode(parent, item, indentLevel + 1, path, keyLookup);
            if (index < value.length - 1)
                parent.appendChild(doc.createTextNode(","));
            parent.appendChild(doc.createElement("br"));
        });

        parent.appendChild(doc.createTextNode(indent + "]"));
        return;
    }

    if (typeof value === "object" && value !== null)
    {
        const objectValue = value as Record<string, unknown>;
        const keys        = Object.keys(objectValue);

        parent.appendChild(doc.createTextNode("{"));
        parent.appendChild(doc.createElement("br"));

        let maxKeyLength = 0;
        for (const key of keys)
            maxKeyLength = Math.max(keyLookup(path, key).length + 1, maxKeyLength);

        keys.forEach((key, index) => {
            const newPath        = path ? `${path}.${key}` : key;
            const keyName        = keyLookup(path, key);
            const requiredSpaces = "\u00A0".repeat(Math.max(0, maxKeyLength - keyName.length));

            parent.appendChild(doc.createTextNode(indent + "\u00A0\u00A0\u00A0\u00A0"));
            appendSpan(parent, "jsonKeyName", keyName);
            parent.appendChild(doc.createTextNode(requiredSpaces + "("));
            appendSpan(parent, "jsonKey", key);
            parent.appendChild(doc.createTextNode("): "));
            appendPrettyJSONNode(parent, objectValue[key], indentLevel + 1, newPath, keyLookup);

            if (index < keys.length - 1)
                parent.appendChild(doc.createTextNode(","));
            parent.appendChild(doc.createElement("br"));
        });

        parent.appendChild(doc.createTextNode(indent + "}"));
        return;
    }

    if (typeof value === "string")
    {
        appendSpan(parent, "jsonString", `"${value}"`);
        return;
    }

    if (typeof value === "number")
    {
        appendSpan(parent, "jsonNumber", String(value));
        return;
    }

    if (typeof value === "boolean")
    {
        appendSpan(parent, "jsonBoolean", String(value));
        return;
    }

    parent.appendChild(doc.createTextNode(String(value)));

}

/**
 * Safely renders a JSON value as syntax-highlighted DOM nodes without innerHTML.
 */
export function renderPrettyJSON(container:  HTMLElement,
                                 value:      unknown,
                                 keyLookup?: (path: string, key: string) => string): void {

    appendPrettyJSONNode(
        container,
        value,
        0,
        "",
        keyLookup ?? ((_path: string, key: string): string => key)
    );

}


/**
 * How the verification views write their fields into a `<dl>`: a line, or a block for a value
 * that is a list.
 *
 * `block` returns the empty `<dd>` to fill, which matters more than it looks: a list appended
 * after the `<dl>` instead ends up after every later field, where the lines that follow it
 * read as part of the list. A refusal showed the release's files directly above the paths it
 * differed in, with nothing to tell the two apart.
 */
export interface FieldWriter {
    (label: string, value: string): void;
    block(label: string): HTMLElement;
}

export function fieldsIn(parent: HTMLElement): FieldWriter {

    const doc    = resolveDocument(parent);
    const fields = parent.appendChild(doc.createElement("dl"));

    const label = (text: string): void => {
        fields.appendChild(doc.createElement("dt")).textContent = text;
    };

    return Object.assign(
        (text: string, value: string): void => {
            label(text);
            fields.appendChild(doc.createElement("dd")).textContent = value;
        },
        {
            block: (text: string): HTMLElement => {
                label(text);
                return fields.appendChild(doc.createElement("dd"));
            }
        }
    );

}
