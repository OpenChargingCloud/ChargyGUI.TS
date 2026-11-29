import {
    drunkenBishop,
    fingerprintBytes,
    fingerprintRasterHeight,
    fingerprintRasterVersion,
    fingerprintRasterWidth
} from "./securityFingerprint.js";

/** Shared by previews, key confirmations and Trust Management. Never makes trust decisions. */
export function renderSecurityFingerprint(fingerprint: string,
                                          localize:    (key: string) => string,
                                          doc:         Document = document): HTMLElement {
    const visits = drunkenBishop(fingerprintBytes(fingerprint));
    const root   = doc.createElement("figure");
    root.className = "securityFingerprint";
    root.setAttribute("data-fingerprint", fingerprint);
    root.setAttribute("data-raster-version", fingerprintRasterVersion);
    const ns    = "http://www.w3.org/2000/svg";
    const image = doc.createElementNS(ns, "svg");
    image.classList.add("securityFingerprintImage");
    image.setAttribute("viewBox", `0 0 ${String(fingerprintRasterWidth * 16)} ${String(fingerprintRasterHeight * 16 + 16)}`);
    image.setAttribute("role", "img");
    image.setAttribute("aria-label", `${localize("fingerprintImageLabel")}: ${fingerprint}`);
    for (const [index, count] of visits.entries()) {
        if (count === 0)
            continue;
        const cell = doc.createElementNS(ns, "rect");
        cell.setAttribute("x", String(index % fingerprintRasterWidth * 16 + 1));
        cell.setAttribute("y", String(Math.floor(index / fingerprintRasterWidth) * 16 + 9));
        cell.setAttribute("width", "14");
        cell.setAttribute("height", "14");
        cell.setAttribute("rx", "2");
        cell.setAttribute("class", `fingerprintDensity${String(Math.min(count, 7))}`);
        image.appendChild(cell);
    }
    root.appendChild(image);
    const caption = root.appendChild(doc.createElement("figcaption"));
    const short   = caption.appendChild(doc.createElement("code"));
    short.className   = "securityFingerprintShort";
    short.textContent = fingerprint.length <= 20 ? fingerprint : `${fingerprint.slice(0, 8)}…${fingerprint.slice(-8)}`;
    const details = caption.appendChild(doc.createElement("details"));
    const summary = details.appendChild(doc.createElement("summary"));
    summary.textContent = localize("fingerprintShowLabel");
    const value = details.appendChild(doc.createElement("code"));
    value.className   = "securityFingerprintFull";
    value.textContent = fingerprint;
    const copy = details.appendChild(doc.createElement("button"));
    copy.type = "button";
    copy.setAttribute("data-action", "copy-fingerprint");
    copy.textContent = localize("fingerprintCopyLabel");
    const status = details.appendChild(doc.createElement("span"));
    status.className = "securityFingerprintCopyStatus";
    status.setAttribute("role", "status");
    copy.onclick = async (): Promise<void> => {
        copy.disabled      = true;
        status.textContent = "";
        try {
            await navigator.clipboard.writeText(fingerprint);
            status.textContent = localize("fingerprintCopiedLabel");
        }
        catch {
            status.textContent = localize("fingerprintCopyFailed");
        }
        finally { copy.disabled = false; }
    };
    return root;
}
