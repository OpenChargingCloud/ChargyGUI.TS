import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { rolldown } from "rolldown";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry   = path.join(rootDir, "dist", "sessionEvidenceStore.js");
if (!existsSync(entry))
    throw new Error("Compiled dist/sessionEvidenceStore.js not found — run `npm run build` first.");

const trustEntry = path.join(rootDir, "dist", "trustStore.js");
const virtualTrust = "\0trust-store-test";
// Every chunk besides the entries, by file name. Rolldown splits a bundle whose
// dependencies load code lazily (ChargyCore's PDF support), and the entry then imports
// shared chunks such as `./dist-….js`, so all of them have to be served.
const chunks = new Map();
async function bundleModule(input, plugins = []) {
    const bundle = await rolldown({ input, platform: "browser", cwd: rootDir, plugins });
    const { output } = await bundle.generate({ format: "esm" });
    await bundle.close();
    let entryCode;
    for (const file of output) {
        if (file.type !== "chunk") continue;
        if (file.isEntry) { entryCode = file.code; continue; }
        const known = chunks.get(file.fileName);
        assert.ok(known === undefined || known === file.code, `Two bundles emit different ${file.fileName}`);
        chunks.set(file.fileName, file.code);
    }
    assert.ok(entryCode !== undefined, `No entry chunk for ${input}`);
    return entryCode;
}
const module = { code: await bundleModule(entry) };
const archiveModule = await bundleModule(path.join(rootDir, "dist", "evidenceArchiveStore.js"));
// TrustStore and the TrustAnchor class it validates against must come from one bundle.
const trustModule = await bundleModule(virtualTrust, [{
    name: "trust-store-test-entry",
    resolveId: id => id === virtualTrust ? id : null,
    load: id => id === virtualTrust ? `export { TrustStore, trustAnchorStorageId, trustDatabaseName } from ${JSON.stringify(trustEntry)};
export { TrustAnchor } from "@open-charging-cloud/wwcp-poi";` : null
}]);
const browser = await chromium.launch(process.env.CHARGY_CHROMIUM_PATH
    ? { executablePath: process.env.CHARGY_CHROMIUM_PATH }
    : {});
try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("https://archive.test/**", route => {
        const name = new URL(route.request().url()).pathname.slice(1);
        const body = name === "binary.js" ? archiveModule
            : name === "trust.js" ? trustModule
            : chunks.has(name) ? chunks.get(name)
            : name.endsWith(".js") ? module.code
            : null;
        return body === null
            ? route.fulfill({ contentType: "text/html", body: "<title>Archive test</title>" })
            : route.fulfill({ contentType: "text/javascript", body });
    });
    await page.goto("https://archive.test/");
    const binary = await page.evaluate(async () => {
        const { EvidenceArchiveStore, evidenceArchiveDatabaseName } = await import("/binary.js");
        const store = new EvidenceArchiveStore();
        const bytes = new Uint8Array([0, 255, 1]);
        const saving = store.save("vep", bytes);
        bytes.fill(0);
        const id = await saving;
        const first = await store.load(id);
        const secondId = await store.save("vepl", first);
        first.fill(0);
        const original = Array.from(await new EvidenceArchiveStore().load(id));
        const count = (await store.list()).length;
        await store.remove(secondId);
        await new Promise((resolve, reject) => {
            const open = globalThis.indexedDB.open(evidenceArchiveDatabaseName);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
                const tx = open.result.transaction("archives", "readwrite");
                tx.objectStore("archives").put(bytes, id);
                tx.oncomplete = () => { open.result.close(); resolve(); };
                tx.onabort = () => reject(tx.error);
            };
        });
        let error;
        try { await store.load(id); } catch (e) { error = e.message; }
        return { original, count, removed: await store.load(secondId) === undefined, error };
    });
    assert.deepEqual(binary, { original: [0, 255, 1], count: 2, removed: true, error: "Stored evidence archive digest mismatch" });
    console.log("Binary evidence archives preserve original bytes and detect corruption.");
    const result = await page.evaluate(async () => {
        const { SessionEvidenceStore, sessionEvidenceId, sessionEvidenceDatabaseName } = await import("/archive.js");
        const record = { anchorPolicyId: "policy", evseId: "EVSE", sessionId: "legacy", document: "original", policySnapshot: "{}" };
        const id = sessionEvidenceId(record);
        await new Promise((resolve, reject) => {
            const req = globalThis.indexedDB.open(sessionEvidenceDatabaseName, 1);
            req.onupgradeneeded = () => {
                const sessions = req.result.createObjectStore("sessions", { keyPath: "id" });
                const savedAt = "2026-01-01T00:00:00.000Z";
                sessions.put({ ...record, id, savedAt });
                sessions.put({ ...record, id: "damaged", savedAt });
            };
            req.onerror = () => reject(req.error);
            req.onsuccess = () => { req.result.close(); resolve(); };
        });
        const store = new SessionEvidenceStore();
        const newId = await store.save({ ...record, sessionId: "new" });
        const entries = [];
        let cursor;
        do {
            const page = await store.listPage(cursor, 1);
            entries.push(...page.entries);
            cursor = page.next;
        } while (cursor);
        let rejected = false;
        try { await store.get("damaged"); } catch { rejected = true; }
        const original = (await store.get(id)).document;
        await store.delete("damaged");
        return { original, rejected, count: entries.length, distinct: new Set(entries.map(e => e.id)).size,
            newest: entries[0].id === newId, metadataOnly: entries.every(e => !("document" in e) && !("policySnapshot" in e)),
            remaining: (await store.list()).length, listed: (await store.listPage()).entries.length };
    });
    assert.deepEqual(result, { original: "original", rejected: true, count: 3, distinct: 3, newest: true,
        metadataOnly: true, remaining: 2, listed: 2 });
    console.log("IndexedDB migration, pagination, integrity and deletion passed (against compiled dist/).");

    const trust = await page.evaluate(async () => {
        const { TrustStore, TrustAnchor, trustAnchorStorageId, trustDatabaseName } = await import("/trust.js");
        const anchor = id => TrustAnchor.fromJSON({
            "@context": "https://open.charging.cloud/contexts/wwcp/roamingNetwork/trustAnchor/v2", "@id": id,
            name: { en: id }, urls: [`https://poi.example/RNs/${id}`], keys: [["a".repeat(64)]], minConsensus: 1 });
        const outcome = promise => promise.then(value => ({ value }), error => ({ error: error.message }));
        const store = new TrustStore();
        const fresh = anchor("RN-FRESH"), damaged = anchor("RN-DAMAGED"), full = anchor("RN-QUOTA");
        const first = await store.importAnchor(fresh, fresh.toQRCode()), again = await store.importAnchor(fresh, fresh.toQRCode());
        // A damaged existing record must abort the import, not surface as an uncaught handler exception.
        await new Promise((resolve, reject) => {
            const request = globalThis.indexedDB.open(trustDatabaseName);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                const tx = request.result.transaction("trustAnchors", "readwrite");
                tx.objectStore("trustAnchors").put({ id: trustAnchorStorageId(damaged), qrCode: 42 });
                tx.oncomplete = () => { request.result.close(); resolve(); };
                tx.onabort = () => reject(tx.error);
            };
        });
        const corrupt = await outcome(store.importAnchor(damaged, damaged.toQRCode(), { keyStatement: "replacement" }));
        // A failing write (quota) must fail closed with an explicit abort as well.
        const add = globalThis.IDBObjectStore.prototype.add;
        globalThis.IDBObjectStore.prototype.add = function (...args) {
            if (this.name === "trustAnchors") throw new DOMException("Quota exhausted", "QuotaExceededError");
            return add.apply(this, args);
        };
        let quota;
        try { quota = await outcome(store.importAnchor(full, full.toQRCode())); }
        finally { globalThis.IDBObjectStore.prototype.add = add; }
        await new Promise(resolve => setTimeout(resolve, 50));
        const ids = await new Promise((resolve, reject) => {
            const request = globalThis.indexedDB.open(trustDatabaseName);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                const keys = request.result.transaction("trustAnchors").objectStore("trustAnchors").getAllKeys();
                keys.onsuccess = () => { request.result.close(); resolve(keys.result); };
                keys.onerror = () => reject(keys.error);
            };
        });
        return { first, again, corrupt, quota,
            freshKept: ids.includes(trustAnchorStorageId(fresh)), quotaSaved: ids.includes(trustAnchorStorageId(full)) };
    });
    assert.deepEqual(trust, { first: "imported", again: "exists",
        corrupt: { error: "Invalid stored trust anchor" },
        quota: { error: "Quota exhausted" }, freshKept: true, quotaSaved: false });
    assert.deepEqual(pageErrors, []);
    console.log("TrustStore import aborts explicitly on damaged records and failed writes (against compiled dist/).");
} finally {
    await browser.close();
}
