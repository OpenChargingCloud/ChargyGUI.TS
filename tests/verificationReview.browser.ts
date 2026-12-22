import { expect, it } from 'vitest';
import { CoseAlgorithms, CoseCurves, CoseKey } from '@vanaheimr/cose';
import { appendEvidenceEndorsement, createEvidenceEndorsement, extractOriginalEvidencePackage, longTermKeyId,
    reproduceEvidencePackage, signEvidenceTimeRequest, WarningLevel } from '@open-charging-cloud/chargy-core';
import { VerificationReview, type ReviewExport, type ReviewTimeRequest } from '../src/verificationEvidence.js';
import { renderEndorsementPreview, renderVerificationReview, type ReviewSigningContext } from '../src/verificationReviewView.js';
import { submitForEndorsement, verificationSubmission } from '../src/verificationService.js';
import { renderVerificationServiceResult, renderVerificationSubmissionNotice } from '../src/verificationServiceView.js';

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

it('invalidates a prior replay on settings or verification failure and signs only the latest completed attempt', async () => {
    const review = await fixture();
    const contexts: ReviewSigningContext[] = [];
    let mode = 'match';
    const root = renderVerificationReview(review, document, {
        language: 'de',
        replayOptions: () => {
            if (mode === 'settings') throw new Error('Policy unavailable');
            const trust = { allowUnsigned: true };
            if (mode === 'pin') return { trust, approvedPolicySha256: '0'.repeat(64) };
            if (mode === 'different') return { trust, verification: { validationRules: { chargingSession: {
                totalEnergy: { rule: ['>', '10', 'kWh'], level: WarningLevel.low }
            } } } };
            return { trust };
        },
        endorse: context => { contexts.push(context); return Promise.resolve(undefined); },
        onChange: () => { throw new Error('A cancelled preview must not change the review'); }
    });
    async function run(action: string): Promise<void> {
        const button = element(root, '[data-action="' + action + '"]', HTMLButtonElement);
        button.click();
        await expect.poll(() => button.disabled).toBe(false);
    }
    for (const failure of ['settings', 'pin']) {
        mode = 'match';
        await run('replay');
        await run('endorse');
        expect(contexts.at(-1)?.replay?.reproduced).toBe(true);
        mode = failure;
        await run('replay');
        await run('endorse');
        expect(root.textContent).toContain('nur eine Empfangsbestätigung');
        expect(contexts.at(-1)).toMatchObject({ statement: 'acknowledged', replay: null });
        expect(contexts.at(-1)?.preview({ role: 'officer' }).statement).toBe('acknowledged');
    }
    mode = 'different';
    await run('replay');
    await run('endorse');
    expect(root.textContent).not.toContain('nur eine Empfangsbestätigung');
    expect(contexts.at(-1)).toMatchObject({ statement: 'replayed', replay: { reproduced: false } });
}, 15000);

it('recovers both service choices after host failures and keeps a successful choice locked', async () => {
    const submission = verificationSubmission(await fixture());
    const config = { operator: 'Test', purpose: 'Independent replay', fingerprint: 'a'.repeat(64) };
    for (const language of ['de', 'en']) {
        let attempts = 0, declines = 0;
        const notice = renderVerificationSubmissionNotice(submission, config, document, {
            language,
            onSubmit: () => {
                attempts++;
                if (attempts === 1) return Promise.reject(new Error('private service details'));
                if (attempts === 2) return Promise.reject(new DOMException('late', 'TimeoutError'));
                return Promise.resolve();
            },
            onDecline: () => { declines++; throw new DOMException('cancelled', 'AbortError'); }
        });
        const submit = element(notice, '[data-action=submit]', HTMLButtonElement);
        const decline = element(notice, '[data-action=decline]', HTMLButtonElement);
        const status = element(notice, '[role=status]', HTMLElement);
        submit.click();
        expect(decline.disabled).toBe(true);
        decline.click();
        await expect.poll(() => submit.disabled).toBe(false);
        expect(declines).toBe(0);
        expect(status.textContent).toContain(language === 'de' ? 'fehlgeschlagen' : 'failed');
        expect(notice.textContent).not.toContain('private service details');
        decline.click();
        expect(status.textContent).toContain(language === 'de' ? 'abgebrochen' : 'cancelled');
        submit.click();
        await expect.poll(() => decline.disabled).toBe(false);
        expect(status.textContent).toContain(language === 'de' ? 'Zeitüberschreitung' : 'Timed out');
        submit.click();
        await Promise.resolve();
        expect(status.textContent).toBe('');
        expect(submit.disabled && decline.disabled).toBe(true);
        submit.click();
        expect([attempts, declines]).toEqual([3, 1]);
    }
});

it('signs after a replay, states a missing replay explicitly and adds a timestamp only through the host', async () => {
    const key = (n: number): CoseKey => CoseKey.fromPrivateScalar(CoseCurves.P384, new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 });
    const officer = key(9), clock = key(4);
    const review = await fixture();
    const contexts: ReviewSigningContext[] = [];
    const requests: ReviewTimeRequest[] = [];
    const changes: VerificationReview[] = [];
    let cancel = true;
    function render(current: VerificationReview): HTMLElement {
        return renderVerificationReview(current, document, {
            onExport: () => undefined,
            replayOptions: () => ({ trust: { allowUnsigned: true } }),
            endorsementTrust: () => ({ endorsers: [{ role: 'officer', key: officer.publicKey() }] }),
            endorse: context => {
                contexts.push(context);
                return Promise.resolve(cancel ? undefined : { role: 'officer', key: officer, authority: 'Eichamt', application: {
                    application: { name: 'ChargyDesktopApp', version: '1.0.0' }, runtime: { kind: 'electron' } } });
            },
            requestTimestamp: request => {
                requests.push(request);
                return Promise.resolve(cancel ? undefined : signEvidenceTimeRequest(request, Date.UTC(2027, 0, 1), clock));
            },
            onChange: next => { changes.push(next); }
        });
    }
    const root = render(review);
    const button = (parent: HTMLElement, action: string): HTMLButtonElement =>
        element(parent, '[data-action="' + action + '"]', HTMLButtonElement);
    const status = element(root, '[role=status]', HTMLElement);
    async function run(parent: HTMLElement, action: string): Promise<void> {
        button(parent, action).click();
        await expect.poll(() => button(parent, action).disabled).toBe(false);
    }
    expect(root.querySelector('[data-action="vepl"]')).toBeNull();
    await run(root, 'endorse');
    expect(status.textContent).toBe('Cancelled');
    expect(contexts[0]).toMatchObject({ statement: 'acknowledged', replay: null, packageSha512: review.packageSha512 });
    await run(root, 'timestamp');
    expect(status.textContent).toBe('Cancelled');
    expect(requests[0]).toMatchObject({ hash: 'SHA-512', previousDigests: [] });
    expect(changes).toHaveLength(0);
    cancel = false;
    await run(root, 'replay');
    await run(root, 'endorse');
    expect(status.textContent).toBe('Signed');
    expect(contexts[1]?.statement).toBe('replayed');
    const signed = changes.at(-1);
    if (!signed) throw new Error('Missing signed review');
    expect(signed.endorsements({ endorsers: [{ role: 'officer', key: officer.publicKey() }] }).endorsements).toMatchObject([
        { signature: 'verified', claim: { statement: 'replayed', authority: 'Eichamt', replay: { reproduced: true,
            implementation: { name: '@open-charging-cloud/chargy-core' },
            application: { application: { name: 'ChargyDesktopApp' } } } } }]);
    const next = render(signed);
    expect(element(next, '[data-section="endorsements"] li', HTMLLIElement).getAttribute('data-signature')).toBe('verified');
    await run(next, 'timestamp');
    expect(changes.at(-1)?.chain).toEqual({ timestamps: 1, endorsements: 1, timeRounds: false });
    // Without a replay in this view the statement is acknowledged, even for a replayed package.
    await run(next, 'endorse');
    expect(contexts.at(-1)).toMatchObject({ statement: 'acknowledged', replay: null });
    expect(changes.at(-1)?.chain?.endorsements).toBe(2);
    expect(button(next, 'vepl').textContent).toContain('VEPL');
}, 15000);

it('shows what will be signed before signing, then sends and checks the service signature', async () => {
    const key = (n: number): CoseKey => CoseKey.fromPrivateScalar(CoseCurves.P384, new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 });
    const serviceKey = key(7), officer = key(9);
    const review = await fixture();

    // Package 9: the host dialog renders the preview and only then releases the key.
    const previews: HTMLElement[] = [];
    const changes: VerificationReview[] = [];
    const root = renderVerificationReview(review, document, {
        replayOptions: () => ({ trust: { allowUnsigned: true } }),
        endorse: context => {
            const draft = { role: 'officer' as const, authority: 'Eichamt', reference: 'AZ 4711/2026' };
            previews.push(renderEndorsementPreview(context.preview(draft), document,
                { language: 'en', signer: 'Smartcard' }));
            return Promise.resolve({ ...draft, key: officer });
        },
        onChange: next => { changes.push(next); }
    });
    const button = (action: string): HTMLButtonElement =>
        element(root, '[data-action="' + action + '"]', HTMLButtonElement);
    async function run(action: string): Promise<void> {
        button(action).click();
        await expect.poll(() => button(action).disabled).toBe(false);
    }
    await run('replay');
    await run('endorse');
    const preview = previews.at(-1);
    if (!preview) throw new Error('The host dialog saw no preview');
    expect(preview.getAttribute('data-statement')).toBe('replayed');
    expect(preview.textContent).toContain(review.packageSha512);
    expect(preview.textContent).toContain('AZ 4711/2026');
    expect(preview.textContent).toContain('Smartcard');
    expect(preview.textContent).toContain('Unsigned, the package itself was not authenticated');
    const signed = changes.at(-1);
    if (!signed) throw new Error('Missing signed review');

    // Package 8: the notice, the request and the checked answer, with a stand-in service.
    const submission = verificationSubmission(signed);
    const sent: string[] = [];
    const notice = renderVerificationSubmissionNotice(submission,
        { operator: 'GraphDefined GmbH', purpose: 'Independent replay and signature',
          fingerprint: longTermKeyId(serviceKey.publicKey()) },
        document, { language: 'en', onSubmit: () => { sent.push('submit'); } });
    document.body.appendChild(notice);
    const submit = element(notice, '[data-action="submit"]', HTMLButtonElement);
    expect(notice.textContent).toContain('original charging records');
    expect(notice.textContent).toContain('no automatic deletion');
    submit.click();
    await expect.poll(() => sent).toEqual(['submit']);
    expect(submit.disabled).toBe(true);

    const result = await submitForEndorsement(signed, {
        operator: 'GraphDefined GmbH', purpose: 'Independent replay and signature', serviceKey: serviceKey.publicKey(),
        send: async request => {
            // A chain cannot be replayed directly: the service extracts the package first and
            // appends its endorsement to the chain it received, so earlier signatures survive.
            const vep = extractOriginalEvidencePackage(request.evidence);
            const replay = await reproduceEvidencePackage(vep, { trust: { allowUnsigned: true } });
            // Its own report travels with the endorsement, so a refusal explains itself.
            return { outcome: 'answered', evidence: appendEvidenceEndorsement(request.evidence,
                createEvidenceEndorsement(request.evidence, { role: 'service', statement: 'replayed', reproduction: replay },
                    serviceKey), replay.actualReport) };
        }
    });
    expect(result.signature).toBe('verified');
    // The officer signature from before is still in the chain the service returned.
    expect(result.review?.chain).toEqual({ timestamps: 0, endorsements: 2, timeRounds: false });
    const answer = renderVerificationServiceResult(result, 'GraphDefined GmbH', document, { language: 'en' });
    document.body.appendChild(answer);
    expect(answer.getAttribute('data-signed')).toBe('yes');
    expect(answer.textContent).toContain('the pinned key');
    notice.remove();
    answer.remove();
}, 20000);

it('shows a v6 report with PTB DCC results in Chromium and links a reading to its DCC-backed balance', async () => {
    const url = new URL('./fixtures/DCC/dc-overbilling-60kwh.report.json', import.meta.url);
    const archived = VerificationReview.openReport(await (await fetch(url)).text());
    // A laboratory name is free text in the certificate. Markup in it must reach the page as text.
    const report = structuredClone(archived.report);
    const meter = report.sessions[0]?.dccVerification?.meters[0];
    if (!meter) throw new Error('Missing DCC meter');
    const hostile = '<img src=x onerror="window.__dccInjected = true">Lab';
    Object.assign(meter, { laboratoryName: hostile });
    const review = VerificationReview.openReport(JSON.stringify(report));
    const root = renderVerificationReview(review, document, { language: 'de' });
    document.body.appendChild(root);
    try {
        expect(root.querySelector('img, script')).toBeNull();
        expect(Reflect.get(window, '__dccInjected')).toBeUndefined();
        expect(root.textContent).toContain(hostile);
        const dcc = element(root, '.dccVerification', HTMLElement);
        expect(dcc.getAttribute('data-state')).toBe('warning');
        expect(dcc.querySelectorAll('.dccMeterCard')).toHaveLength(2);
        expect(element(dcc, '.dccEnergyBalance', HTMLElement).getAttribute('data-decision')).toBe('nonConforming');
        expect(root.textContent).toContain('SHA-256:' + (report.policy.dccTrustSha256 ?? 'missing'));

        const traces = element(root, '.measurementTraces', HTMLDetailsElement);
        traces.open = true;
        await expect.poll(() => traces.querySelectorAll('details').length).toBe(5);
        const row = element(traces, 'details', HTMLDetailsElement);
        row.open = true;
        await expect.poll(() => row.textContent).toContain('/sessions/0/dccVerification/balances/charge · nonConforming');
        expect(row.textContent).toContain('DCC-gestützte Bilanz für diese Richtung');
    } finally {
        root.remove();
    }
});
