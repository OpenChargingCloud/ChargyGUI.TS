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

const bundle = await rolldown({ input: entry, platform: "browser" });
const { output: [module] } = await bundle.generate({ format: "esm" });
await bundle.close();
const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    await page.route("https://archive.test/**", route => route.request().url().endsWith(".js")
        ? route.fulfill({ contentType: "text/javascript", body: module.code })
        : route.fulfill({ contentType: "text/html", body: "<title>Archive test</title>" }));
    await page.goto("https://archive.test/");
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
} finally {
    await browser.close();
}
