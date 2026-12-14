import { expect, it } from 'vitest';
import { WarningLevel } from '@open-charging-cloud/chargy-core';
import { VerificationReview, type ReviewExport } from '../src/verificationEvidence.js';
import { renderVerificationReview } from '../src/verificationReviewView.js';

async function fixture(): Promise<VerificationReview> {
    const file = new URL('./fixtures/signed-negative-scale.alfen', import.meta.url);
    const data = new Uint8Array(await (await fetch(file)).arrayBuffer());
    return VerificationReview.create([{ name: 'signed.alfen', data }]);
}

function element<T extends HTMLElement>(parent: Element, selector: string, type: new () => T): T {
    const found = parent.querySelector(selector);
    if (!(found instanceof type)) throw new Error('Missing ' + selector);
    return found;
}

it('pages decisions, resolves pointers on demand and filters without interpreting imported markup', async () => {
    const { report } = await fixture();
    const sessions = Array.from({ length: 5 }, (_, i) => ({ ...report.sessions[0], id: '<img src=x>' + String(i) }));
    const review = VerificationReview.openReport(JSON.stringify({ ...report, sessions }));
    const root = renderVerificationReview(review, document, { language: 'de', replayOptions: () => ({ trust: {} }) });
    expect(root.querySelector('img, [data-action]')).toBeNull();
    expect(root.textContent).toContain('<img src=x>0');
    const traces = element(root, '.measurementTraces', HTMLDetailsElement);
    traces.open = true;
    await expect.poll(() => traces.querySelectorAll('details').length).toBe(2);
    const row = element(traces, 'details', HTMLDetailsElement);
    row.open = true;
    await expect.poll(() => row.textContent).toContain('/sessions/0/measurements/0/readings/0');
    expect(row.textContent).toContain('Schlüsselvertrauen der Sitzung');
    expect(row.textContent).not.toContain('/sessions/1/');
    const log = element(root, '.verificationDecisions', HTMLElement);
    const rows = (): number => log.querySelectorAll('ol > li').length;
    expect(rows()).toBe(50);
    const more = element(log, 'button', HTMLButtonElement);
    more.click();
    expect(rows()).toBe(review.decisionLog.decisions.length);
    expect(more.hidden).toBe(true);
    const filter = element(log, 'input[type=search]', HTMLInputElement);
    function search(query: string): void {
        filter.value = query;
        filter.dispatchEvent(new Event('input'));
    }
    search('no-such-rule');
    expect(rows()).toBe(0);
    search('  READING.VERIFICATION ');
    expect(rows()).toBe(10);
    const target = element(log, 'li details details', HTMLDetailsElement);
    expect(target.querySelector('pre')).toBeNull();
    target.open = true;
    await expect.poll(() => target.querySelector('pre')?.textContent).toContain('ValidSignature');
    search('');
    expect(rows()).toBe(50);
    expect(more.hidden).toBe(false);
});

it('shows only the key sources and proof pointers of the selected signed document', async () => {
    const url = new URL('./fixtures/historical.embedded.report.json', import.meta.url);
    const review = VerificationReview.openReport(await (await fetch(url)).text());
    const root = renderVerificationReview(review, document);
    const traces = element(root, '.measurementTraces', HTMLDetailsElement);
    traces.open = true;
    await expect.poll(() => traces.querySelectorAll('details').length).toBe(2);
    const row = element(traces, 'details', HTMLDetailsElement);
    row.open = true;
    const key = review.report.sessions[0]?.dimensions.keyEvidence?.documents[0]?.sources[0];
    if (!key) throw new Error('Missing source');
    await expect.poll(() => row.textContent).toContain(key.spkiSha256);
    expect(row.textContent).toContain(key.commitId);
    expect(row.textContent).toContain('/dimensions/proofChecks/0');
    expect(row.textContent).toContain('/keyEvidence/documents/0');
    expect(row.textContent).not.toContain('/keyEvidence/documents/1');
});

it('serializes host actions, recovers from save errors and replays with the current policy', async () => {
    const review = await fixture();
    const files: ReviewExport[] = [];
    let attempt = 0;
    let cancel = (_error: Error): void => { throw new Error('Pending export not initialized'); };
    const pending = new Promise<void>((_, reject) => { cancel = reject; });
    let changed = false;
    const root = renderVerificationReview(review, document, {
        onExport: file => {
            if (attempt++ === 0) return pending;
            files.push(file);
        },
        replayOptions: () => ({
            trust: { allowUnsigned: true },
            verification: changed ? { validationRules: { chargingSession: {
                totalEnergy: { rule: ['>', '10', 'kWh'], level: WarningLevel.low }
            } } } : {}
        })
    });
    const button = (action: string): HTMLButtonElement => element(root, '[data-action="' + action + '"]', HTMLButtonElement);
    const status = element(root, '[role=status]', HTMLElement);
    async function run(action: string): Promise<void> {
        button(action).click();
        await expect.poll(() => button(action).disabled).toBe(false);
    }
    button('report').click();
    expect(button('replay').disabled).toBe(true);
    button('vep').click();
    cancel(new Error('Save cancelled'));
    await expect.poll(() => status.textContent).toBe('Save cancelled');
    expect(files).toHaveLength(0);
    for (const action of ['report', 'mcbor', 'decisions', 'vep'] as const) {
        await run(action);
        expect(files.at(-1)).toEqual(review.exportFile(action));
    }
    await run('replay');
    expect(status.textContent).toBe('Reproduced');
    changed = true;
    await run('replay');
    expect(status.textContent).toBe('Replay differs');
    expect(root.textContent).toContain('Different');
}, 15000);
