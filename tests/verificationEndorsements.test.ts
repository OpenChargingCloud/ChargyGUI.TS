import { readFileSync } from 'node:fs';
import { DOMImplementation } from '@oozcitak/dom';
import { describe, expect, test } from 'vitest';
import { CoseAlgorithms, CoseCurves, CoseKey } from '@vanaheimr/cose';
import * as core from '@open-charging-cloud/chargy-core';
import { supportsVerificationEndorsements, VerificationReview } from '../src/verificationEvidence.js';
import { renderEndorsementPreview, renderVerificationReview } from '../src/verificationReviewView.js';

const doc = new DOMImplementation().createHTMLDocument('Review') as unknown as Document;
/**
 * The implementation these packages are built and replayed with. Taken from Core instead of
 * written out: the version follows whatever is installed, and a hard-coded one turns every
 * Core release into a handful of failures that say nothing.
 */
const coreSoftware = core.verificationSoftware.name + ' ' + core.verificationSoftware.version;
const data = readFileSync(new URL('./fixtures/signed-negative-scale.alfen', import.meta.url));
const file = { name: 'signed.alfen', data: Uint8Array.from(data) };
const key = (n: number): CoseKey => CoseKey.fromPrivateScalar(CoseCurves.P384, new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 });
const app = key(8), officer = key(9), clock = key(4), service = key(7);
const unsigned = { allowUnsigned: true };
const application: core.IApplicationIdentityInput = {
    application: { name: 'ChargyWebApp', version: '1.6.0' }, runtime: { kind: 'browser' },
    components: [{ name: '@open-charging-cloud/chargy-gui', version: '0.8.1' }],
    artifacts: [core.applicationArtifact('chargyWebApp-bundle.js', Uint8Array.of(1, 2, 3))]
};
const trust = { endorsers: [{ role: 'application' as const, key: app.publicKey() },
    { role: 'service' as const, key: service.publicKey() }, { role: 'officer' as const, key: officer.publicKey() }] };

const review = await VerificationReview.create([file], { application, verification: { createdAt: new Date(Date.UTC(2026, 11, 16)) } });
const replay = await review.replay({ trust: unsigned });
const byApp = review.withEndorsement({ role: 'application', statement: 'replayed', reproduction: replay, application }, app);
// The verification service of D1 replays the same bytes with an implementation of its own.
const serviceIdentity: core.IApplicationIdentityInput = {
    application: { name: 'ChargyVerificationService', version: '0.1.0' }, runtime: { kind: 'node' }
};
const byService = byApp.withEndorsement({ role: 'service', statement: 'replayed', reproduction: replay,
    application: serviceIdentity, authority: 'GraphDefined GmbH' }, service);
const stamped = byService.withTimestamp(core.signEvidenceTimeRequest(byService.timeRequest(), Date.UTC(2027, 0, 1), clock));
const endorsed = stamped.withEndorsement({ role: 'officer', statement: 'acknowledged', authority: '<img src=x>Eichamt',
    reference: 'AZ 4711/2026', claimedAt: Date.UTC(2027, 1, 1) }, officer);

function section(root: HTMLElement, name: string): HTMLElement {
    const found = Array.from(root.getElementsByTagName('section')).find(part => part.getAttribute('data-section') === name);
    if (!found) throw new Error('Missing section ' + name);
    return found;
}

describe('Verification report with identity, endorsements and timestamps', () => {
    test('records identity, endorsements and timestamps without changing the run', () => {
        expect(supportsVerificationEndorsements()).toBe(true);
        expect(replay.reproduced).toBe(true);
        expect(review.application?.application.name).toBe('ChargyWebApp');
        expect(review.chain).toEqual({ timestamps: 0, endorsements: 0, timeRounds: false });
        expect(review.hasChain).toBe(false);
        expect(() => review.exportFile('vepl')).toThrow(/no endorsements/);
        expect(byApp.chain).toEqual({ timestamps: 0, endorsements: 1, timeRounds: false });
        expect(endorsed.chain).toEqual({ timestamps: 1, endorsements: 3, timeRounds: false });
        expect(endorsed.report).toBe(review.report);
        expect(endorsed.exportFile('vep')).toEqual(review.exportFile('vep'));
        expect(endorsed.endorsements(trust).endorsements).toMatchObject([
            { signature: 'verified', coveringTimestamps: [0], claim: { role: 'application', statement: 'replayed',
                replay: { reproduced: true, findingsMatch: true, manifestSignature: 'unsigned',
                    implementation: core.verificationSoftware,
                    application: { application: { name: 'ChargyWebApp' } } } } },
            { signature: 'verified', coveringTimestamps: [0], claim: { role: 'service', statement: 'replayed',
                authority: 'GraphDefined GmbH',
                replay: { application: { application: { name: 'ChargyVerificationService' } } } } },
            { signature: 'verified', coveringTimestamps: [], claim: { role: 'officer', statement: 'acknowledged', replay: null } }
        ]);
        expect(endorsed.endorsements(trust).packageSha512).toBe(review.packageSha512);
        const exported = endorsed.exportFile('vepl');
        expect(exported).toMatchObject({ name: 'verification.vepl', mediaType: 'application/zip' });
        const reopened = VerificationReview.openPackage(exported.data, unsigned);
        expect(core.serializeVerificationReport(reopened.report)).toBe(core.serializeVerificationReport(review.report));
        expect(reopened.chain).toEqual(endorsed.chain);
        expect(reopened.exportFile('vepl').data).toEqual(exported.data);
        expect(() => VerificationReview.openPackage(exported.data)).toThrow();
        const request = core.createTimeRoundRequest(exported.data);
        const rounds = core.appendTimeRound(exported.data, request, [core.signTimeRound(request, Date.UTC(2028, 0, 1), 1000, clock)]);
        const withRounds = VerificationReview.openPackage(rounds, unsigned);
        expect(withRounds.chain).toEqual({ timestamps: null, endorsements: 3, timeRounds: true });
        expect(withRounds.endorsements(trust).endorsements.map(e => e.coveringTimeRounds)).toEqual([[0], [0], [0]]);
        expect(withRounds.endorsements(trust).endorsements.map(e => e.position)).toEqual([0, 1, 3]);
    });

    // Until Core 0.25.0 an answered package was closed: endorsing an archive threw, and this test
    // asserted that. A service answer arrives with its time round, so that left an officer no way
    // to sign what a service had just confirmed - the one order of events the flow is built on.
    test('takes an endorsement after a time round, which the next round then covers', async () => {
        const exported = endorsed.exportFile('vepl');
        const request  = core.createTimeRoundRequest(exported.data);
        const rounds   = core.appendTimeRound(exported.data, request,
                             [core.signTimeRound(request, Date.UTC(2028, 0, 1), 1000, clock)]);
        const answered = VerificationReview.openPackage(rounds, unsigned);

        const second   = key(11);
        const replayed = await answered.replay({ trust: unsigned });
        const signed   = answered.withEndorsement({ role: 'service', statement: 'replayed', reproduction: replayed,
            application: { application: { name: 'SecondService', version: '2.0.0' }, runtime: { kind: 'node' } },
            authority: 'A second service' }, second);
        const seen = signed.endorsements({ endorsers: [...trust.endorsers,
            { role: 'service' as const, key: second.publicKey() }] }).endorsements;

        expect(signed.chain).toEqual({ timestamps: null, endorsements: 4, timeRounds: true });
        // One numbering for rounds and endorsements: the round sits at 4, the new signature at 5.
        expect(seen.map(entry => entry.position)).toEqual([0, 1, 3, 5]);
        expect(seen.map(entry => entry.signature)).toEqual(['verified', 'verified', 'verified', 'verified']);
        // Only the rounds *after* an endorsement cover it, so the new one waits for the next round.
        expect(seen.map(entry => entry.coveringTimeRounds)).toEqual([[0], [0], [0], []]);
        // A service that does not replay has nothing to sign, and Core says so since 0.25.0.
        expect(() => answered.withEndorsement({ role: 'service', statement: 'acknowledged' }, second))
            .toThrow(/a service signs only the statement replayed/u);
    });

    test('rejects foreign or copied replays, standalone reports and foreign tokens', async () => {
        const other = await VerificationReview.create([file], { verification: { createdAt: new Date(Date.UTC(2026, 0, 1)) } });
        const foreign = await other.replay({ trust: unsigned });
        for (const reproduction of [foreign, structuredClone(replay)])
            expect(() => review.withEndorsement({ role: 'officer', statement: 'replayed', reproduction }, officer))
                .toThrow(/Replay this exact evidence package/);
        const standalone = VerificationReview.openReport(core.serializeVerificationReport(review.report));
        expect(standalone.chain).toBeNull();
        expect(() => standalone.withEndorsement({ role: 'officer', statement: 'acknowledged' }, officer)).toThrow(/standalone/);
        expect(() => standalone.timeRequest()).toThrow(/standalone/);
        expect(() => review.withTimestamp(core.signEvidenceTimeRequest(other.timeRequest(), Date.UTC(2027, 0, 1), clock))).toThrow();
    });
});

describe('Signing preview (package 9)', () => {
    /**
     * Since 0.24.0 Core freezes the payload itself with `previewEvidenceEndorsement`, so the GUI
     * assembles nothing. This test stays as the guard: what the host shows must be what is signed,
     * the context included, and the input of the preview is the input of the signature.
     */
    test('equals the claim that is actually signed, for a replay and without one', () => {
        const draft = { role: 'officer' as const, authority: 'Eichamt', reference: 'AZ 4711/2026',
            claimedAt: Date.UTC(2027, 1, 1), application };
        const preview = review.endorsementPreview(draft, replay);
        const signedClaim = review.withEndorsement(review.endorsementInput(draft, replay), officer)
            .endorsements(trust).endorsements[0]?.claim;
        expect(signedClaim).toBeDefined();
        expect(preview).toEqual(signedClaim);
        expect(preview['@context']).toBe(core.evidenceEndorsementContext);
        expect(preview.packageDigest).toBe('SHA-512:' + review.packageSha512);
        expect(Object.isFrozen(preview)).toBe(true);

        const without = review.endorsementPreview({ role: 'officer' }, null);
        expect(without).toMatchObject({ role: 'officer', statement: 'acknowledged', replay: null,
            applicationCheck: null, authority: null, reference: null, claimedAt: null });
        expect(without).toEqual(review.withEndorsement({ role: 'officer', statement: 'acknowledged' }, officer)
            .endorsements(trust).endorsements[0]?.claim);
    });

    test('refuses a preview for a replay that does not belong to this review', async () => {
        const other = await VerificationReview.create([file], { verification: { createdAt: new Date(Date.UTC(2026, 0, 1)) } });
        const foreign = await other.replay({ trust: unsigned });
        // Core applies the same checks as signing, so a foreign or copied replay never reaches a key.
        for (const reproduction of [foreign, structuredClone(replay)])
            expect(() => review.endorsementPreview({ role: 'officer' }, reproduction))
                .toThrow(/Replay this exact evidence package/u);
    });

    test('shows the package digest, the outcome of the replay and a missing replay in plain words', () => {
        const replayed = renderEndorsementPreview(review.endorsementPreview({ role: 'officer', application }, replay),
            doc, { language: 'en', signer: 'Smartcard of the officer on duty' });
        expect(replayed.getAttribute('data-statement')).toBe('replayed');
        expect(replayed.textContent).toContain(review.packageSha512);
        expect(replayed.textContent).toContain('Smartcard of the officer on duty');
        expect(replayed.textContent).toContain(coreSoftware);
        expect(replayed.textContent).toContain('Unsigned, the package itself was not authenticated');
        const german = renderEndorsementPreview(review.endorsementPreview({ role: 'officer' }, null), doc, { language: 'de' });
        expect(german.getAttribute('data-statement')).toBe('acknowledged');
        expect(german.textContent).toContain('Es fand keine Nachrechnung statt');
        expect(german.textContent).toContain('Zur Kenntnis genommen, nicht nachgerechnet');
        expect(Array.from(german.getElementsByTagName('section'))
            .some(part => part.getAttribute('data-section') === 'previewReplay')).toBe(false);
    });
});

describe.each(['de-DE', 'en'])('report view (%s)', language => {
    const de = language === 'de-DE';
    test('shows identity, claimed and independent times, each signature and the limits as text', () => {
        const root = renderVerificationReview(endorsed, doc, { language, endorsementTrust: () => trust });
        expect(root.getElementsByTagName('img').length).toBe(0);
        expect(root.querySelector('[data-action]')).toBeNull();
        const software = section(root, 'application').textContent;
        expect(software).toContain('ChargyWebApp · 1.6.0');
        expect(software).toContain('@open-charging-cloud/chargy-gui');
        expect(software).toContain('chargyWebApp-bundle.js');
        expect(software).toContain(de ? 'belegen weder' : 'prove neither');
        const times = section(root, 'times').textContent;
        expect(times).toContain('2026-12-16T00:00:00.000Z · ' + (de ? 'behauptet, nicht unabhängig' : 'claimed, not independent'));
        expect(times).toContain(de ? 'Langzeitprüfung' : 'long-term review');
        const rows = Array.from(section(root, 'endorsements').getElementsByTagName('li'));
        expect(rows.map(row => row.getAttribute('data-signature'))).toEqual(['verified', 'verified', 'verified']);
        expect(rows[0]?.textContent).toContain(de ? 'Paket selbst nachgerechnet · Reproduziert' : 'Replayed the package itself · Reproduced');
        // Core 0.24.0: the replaying implementation and application, and every outcome of the replay.
        expect(rows[0]?.textContent).toContain(coreSoftware + ' · ChargyWebApp 1.6.0');
        expect(rows[0]?.textContent).toContain(de ? 'Befunde ohne die Software' : 'Findings apart from the software');
        expect(rows[0]?.textContent).toContain(de ? 'Archivierte Richtlinie' : 'Archived policy');
        expect(rows[0]?.textContent).toContain(review.archivePolicySha256 ?? 'missing policy digest');
        expect(rows[0]?.textContent).toContain(de
            ? 'Unsigniert, das Paket selbst wurde nicht authentifiziert' : 'Unsigned, the package itself was not authenticated');
        const serviceRow = rows[1]?.textContent ?? '';
        expect(serviceRow).toContain(de ? 'Prüfdienst, signiert für seinen Betreiber' : 'Verification service, signing for its operator');
        expect(serviceRow).toContain('ChargyVerificationService 0.1.0');
        expect(serviceRow).toContain('GraphDefined GmbH');
        expect(rows[2]?.textContent).toContain(de ? 'ohne eigene Nachrechnung' : 'without an own replay');
        expect(rows[2]?.textContent).toContain('<img src=x>Eichamt');
        expect(rows[2]?.textContent).toContain('2027-02-01T00:00:00.000Z');
        expect(rows[2]?.textContent).toContain(de ? 'nicht unabhängig belegt' : 'not independently evidenced');
        expect(section(root, 'limits').textContent).toContain(de ? 'keine richtige Abrechnung' : 'that a bill is correct');
    });

    test('lists endorsements as unchecked claims without local keys and reports swapped roles', () => {
        const unchecked = renderVerificationReview(endorsed, doc, { language });
        const rows = Array.from(section(unchecked, 'endorsements').getElementsByTagName('li'));
        expect(rows.map(row => row.getAttribute('data-signature'))).toEqual(['unchecked', 'unchecked', 'unchecked']);
        expect(rows[0]?.textContent).toContain(de ? 'keine lokalen Schlüssel' : 'no local keys');
        const swapped = renderVerificationReview(endorsed, doc, { language, endorsementTrust: () => ({ endorsers: [
            { role: 'officer', key: app.publicKey() }] }) });
        expect(Array.from(section(swapped, 'endorsements').getElementsByTagName('li')).map(row => row.getAttribute('data-signature')))
            .toEqual(['roleMismatch', 'unknownSigner', 'unknownSigner']);
        const plain = renderVerificationReview(review, doc, { language });
        expect(Array.from(plain.getElementsByTagName('section')).some(part => part.getAttribute('data-section') === 'endorsements')).toBe(false);
        expect(section(plain, 'times').textContent).toContain(de ? 'keinen unabhängigen Zeitnachweis' : 'no independent evidence of time');
        const standalone = renderVerificationReview(VerificationReview.openReport(core.serializeVerificationReport(review.report)), doc, { language });
        expect(Array.from(standalone.getElementsByTagName('section')).some(part => part.getAttribute('data-section') === 'application')).toBe(false);
    });
});
