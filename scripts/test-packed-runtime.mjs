import assert from 'node:assert/strict';
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOMImplementation } from '@oozcitak/dom';
import { rolldown } from 'rolldown';
import { chromium } from 'playwright-core';

export async function testPackedRuntime(consumer, vectors, browserTest, fixtures) {
    const source = vectors ? readFileSync(join(vectors, 'session-price-ed.json'), 'utf8') : undefined;
    await exercise(consumer, 'test-release-cases.mjs', source, browserTest);
    if (vectors && fixtures) {
        const { archiveSegments, evidenceRecords } = JSON.parse(readFileSync(join(vectors, 'poi-lifecycle.json'), 'utf8'));
        await exercise(consumer, 'test-long-term.mjs', {
            meter: [...readFileSync(join(fixtures, 'ALFEN/signed-negative-scale.alfen'))],
            ev: [...readFileSync(join(fixtures, 'CTR-EV/full-session-ctr-ev.json'))],
            archive: archiveSegments.find(v => v.id === 'lifecycle-archive-unredacted-with-statements'),
            evidence: evidenceRecords.find(v => v.id === 'lifecycle-evidence-renewal-sha384-to-sha512')
        }, browserTest);
    }
}

async function exercise(consumer, filename, source, browserTest) {
    const entry = join(consumer, filename);
    copyFileSync(new URL(filename, import.meta.url), entry);
    const { exerciseRelease } = await import(pathToFileURL(entry).href);
    await exerciseRelease(new DOMImplementation().createHTMLDocument('Packed consumer'), source);
    console.log('Packed Node regression cases passed', filename);
    if (!browserTest) return;

    const bundle = await rolldown({ input: entry, platform: 'browser', cwd: consumer });
    const files = new Map();
    try {
        const { output } = await bundle.generate({ format: 'esm', entryFileNames: 'entry.js' });
        for (const chunk of output) {
            assert.equal(chunk.type, 'chunk');
            files.set('/' + chunk.fileName, chunk.code);
        }
    } finally { await bundle.close(); }
    const browser = await chromium.launch(process.env.CHARGY_CHROMIUM_PATH
        ? { executablePath: process.env.CHARGY_CHROMIUM_PATH } : {});
    try {
        const page = await browser.newPage({ serviceWorkers: 'block' });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === 'https://gui.test') {
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<title>GUI</title>' });
                if (files.has(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body: files.get(url.pathname) });
            }
            errors.push('Unexpected request ' + url.origin + url.pathname);
            return route.abort();
        });
        await page.goto('https://gui.test/');
        await page.evaluate(async input => {
            const { exerciseRelease } = await import('/entry.js');
            await exerciseRelease(globalThis.document, input);
        }, source);
        assert.deepEqual(errors, []);
        console.log('Packed Chromium regression cases passed', filename, browser.version());
    } finally { await browser.close(); }
}
