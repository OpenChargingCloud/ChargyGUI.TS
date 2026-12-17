import { readFileSync } from 'node:fs';
import { DOMImplementation } from '@oozcitak/dom';
import { describe, expect, test } from 'vitest';
import { CoseAlgorithms, CoseCurves, CoseKey } from '@vanaheimr/cose';
import * as core from '@open-charging-cloud/chargy-core';
import { VerificationReview } from '../src/verificationEvidence.js';
import {
    assessServiceEndorsement, fingerprintGroups, submitForEndorsement, supportsVerificationService,
    verificationSubmission, type IVerificationServiceConfig, type ServiceResponse
} from '../src/verificationService.js';
import { renderVerificationServiceResult, renderVerificationSubmissionNotice } from '../src/verificationServiceView.js';

const doc = new DOMImplementation().createHTMLDocument('Service') as unknown as Document;
const data = readFileSync(new URL('./fixtures/signed-negative-scale.alfen', import.meta.url));
const file = { name: 'signed.alfen', data: Uint8Array.from(data) };
const key = (n: number): CoseKey => CoseKey.fromPrivateScalar(CoseCurves.P384, new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 });
const serviceKey = key(7), otherKey = key(11), timeKey = key(4), manifestKey = key(5);
const unsigned = { allowUnsigned: true };

/** The identity the WebApp claims about itself. Never verified by the app or the GUI. */
const application: core.IApplicationIdentityInput = {
    application: { name: 'ChargyWebApp', version: '1.6.0' }, runtime: { kind: 'browser' },
    components: [{ name: '@open-charging-cloud/chargy-gui', version: '0.8.1' }],
    artifacts: [core.applicationArtifact('chargyWebApp-bundle.js', Uint8Array.of(1, 2, 3))],
    origin: 'https://chargy.example'
};
/** The service describes itself with its own implementation instead of chargy-core. */
const serviceIdentity: core.IApplicationIdentityInput = {
    application: { name: 'ChargyVerificationService', version: '0.1.0' }, runtime: { kind: 'node' }
};

const review = await VerificationReview.create([file], { application,
    verification: { createdAt: new Date(Date.UTC(2026, 11, 16)) } }, unsigned);

/**
 * Stand-in for the verification service of package 6, with ChargyCore.TS instead of ChargyCore.NET:
 * it replays the submitted bytes with its own policy and signs only when the findings match.
 */
async function serviceReply(submitted: Uint8Array, signer: CoseKey = serviceKey, round = false,
                            trust: core.IEvidencePackageTrust = unsigned): Promise<ServiceResponse> {
    // A chain cannot be replayed directly, and a signed manifest is not covered by `allowUnsigned`:
    // the service extracts the package first and needs the manifest signer's key for a signed one.
    const replay = await core.reproduceEvidencePackage(core.extractOriginalEvidencePackage(submitted), { trust });
    if (!replay.findingsMatch || !replay.policyMatches)
        return { outcome: 'refused', differences: replay.differences, truncated: replay.truncated };
    const endorsement = core.createEvidenceEndorsement(submitted, { role: 'service', statement: 'replayed',
        reproduction: replay, application: serviceIdentity }, signer);
    let chain = core.appendEvidenceEndorsement(submitted, endorsement);
    // D2: the service fetches the timestamp right after it signs. A serial timestamp carries no quorum.
    if (round) {
        const request = core.createTimeRoundRequest(chain);
        chain = core.appendTimeRound(chain, request, [core.signTimeRound(request, Date.UTC(2027, 0, 1), 1000, timeKey)]);
    } else chain = core.appendEvidenceTimestamp(chain, core.signEvidenceTimeRequest(
        core.createEvidenceTimeRequest(chain), Date.UTC(2027, 0, 1), timeKey));
    return { outcome: 'endorsed', evidence: chain };
}

function config(send: IVerificationServiceConfig['send'],
                extra: Partial<IVerificationServiceConfig> = {}): IVerificationServiceConfig {
    return {
        operator: 'GraphDefined GmbH', purpose: 'Replay by an independent implementation and signature of the result',
        serviceKey: serviceKey.publicKey(), keySource: 'built into this release', endpoint: 'https://verify.example/v1/packages',
        send, ...extra
    };
}

function section(root: HTMLElement, name: string): HTMLElement {
    const found = Array.from(root.getElementsByTagName('section')).find(part => part.getAttribute('data-section') === name);
    if (!found) throw new Error('Missing section ' + name);
    return found;
}

describe('Verification service flow', () => {
    test('names what is sent, to whom and for what purpose, taken from the package itself', () => {
        expect(supportsVerificationService()).toBe(true);
        const submission = verificationSubmission(review);
        expect(submission.packageSha512).toBe(review.packageSha512);
        expect(submission.bytes).toBe(submission.evidence.byteLength);
        expect(submission.manifestSignature).toBe('unsigned');
        expect(submission.application?.application.name).toBe('ChargyWebApp');
        expect(submission.inputs).toEqual([{ name: 'signed.alfen', mediaType: null, bytes: data.byteLength,
            sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) as string }]);
        expect(submission.sessions).toBe(review.report.sessions.length);
        // The notice must list the original records, not only digests: they leave the device.
        expect(submission.evidence).toEqual(review.exportFile('vep').data);
    });

    test('verifies the returned endorsement against the pinned key and adopts the chain', async () => {
        const result = await submitForEndorsement(review, config(s => serviceReply(s.evidence)));
        expect(result.outcome).toBe('endorsed');
        expect(result.signature).toBe('verified');
        expect(result.samePackage).toBe(true);
        expect(result.fingerprint).toBe(core.longTermKeyId(serviceKey.publicKey()));
        expect(result.signedBy).toBe(result.fingerprint);
        expect(result.claim).toMatchObject({ role: 'service', statement: 'replayed', replay: {
            findingsMatch: true, policyMatches: true, manifestSignature: 'unsigned',
            implementation: { name: '@open-charging-cloud/chargy-core', version: '0.24.0' },
            application: { application: { name: 'ChargyVerificationService' } } } });
        const signed = result.review;
        if (!signed) throw new Error('Missing adopted review');
        // The run never changes: same report, same package, only the chain around it grew.
        expect(signed.report).toBe(review.report);
        expect(signed.exportFile('vep')).toEqual(review.exportFile('vep'));
        expect(signed.chain).toEqual({ timestamps: 1, endorsements: 1, timeRounds: false });
        expect(result.time).toBeNull();
        expect(result.timeError).toBeNull();
    });

    test('reports an unknown key, a chain around other bytes and a transport failure', async () => {
        const foreign = await submitForEndorsement(review, config(s => serviceReply(s.evidence, otherKey)));
        expect(foreign).toMatchObject({ outcome: 'endorsed', signature: 'unknownSigner', samePackage: true });
        expect(foreign.signedBy).not.toBe(foreign.fingerprint);

        const other = await VerificationReview.create([file], { verification: { createdAt: new Date(Date.UTC(2026, 0, 1)) } }, unsigned);
        const swapped = await submitForEndorsement(review, config(() => serviceReply(other.exportFile('vep').data)));
        expect(swapped).toMatchObject({ outcome: 'endorsed', signature: 'missing', samePackage: false, review: null });
        expect(swapped.reason).toMatch(/different evidence package/u);

        const failed = await submitForEndorsement(review, config(() =>
            Promise.resolve({ outcome: 'failed', reason: 'Service unreachable' })));
        expect(failed).toMatchObject({ outcome: 'failed', signature: 'missing', review: null, reason: 'Service unreachable' });
    });

    test('keeps a refusal unsigned and passes the differences through unchanged', async () => {
        const differences = ['/sessions/0/measurements/0/readings/0/energy', '/invalidDataSetCount'];
        const refused = await submitForEndorsement(review, config(() =>
            Promise.resolve({ outcome: 'refused', differences, truncated: true, reason: 'findings differ' })));
        expect(refused).toMatchObject({ outcome: 'refused', signature: 'missing', review: null,
            differences, truncated: true, reason: 'findings differ' });
    });

    test('checks the timestamp against the configured time services only where Core can', async () => {
        const signedReview = await VerificationReview.create([file], { verification: { createdAt: new Date(Date.UTC(2026, 11, 16)) },
            signing: { manifestKey } }, { trustedManifestSigner: manifestKey.publicKey() });
        const trust = { trustedManifestSigner: manifestKey.publicKey() };
        const timeServices = (): core.LongTermVerificationOptionsV3 => ({
            trust, evaluatedAt: Date.UTC(2027, 5, 1), history: { bindings: [] }, timeAuthorities: [timeKey.publicKey()],
            policy: { id: 'test', version: 1, keys: [],
                algorithms: [{ algorithm: 'ES384', validFrom: 0, deprecatedFrom: null, forbiddenFrom: null }] },
            timeQuorum: { required: 1, maxUncertaintyMs: 60000,
                authorities: [{ keyId: core.longTermKeyId(timeKey.publicKey()), holder: 'PTB' }] }
        });
        const inRound = await submitForEndorsement(signedReview,
            config(s => serviceReply(s.evidence, serviceKey, true, trust), { timeServices }));
        expect(inRound.signature).toBe('verified');
        expect(inRound.timeError).toBeNull();
        expect(inRound.time?.timeRounds).toHaveLength(1);
        expect(inRound.time?.preservation).toBeTypeOf('string');

        // A package from a browser is unsigned, and Core's long-term check refuses it either way.
        // The view therefore reports the timestamp as unchecked, never as checked. Gap, not a pass.
        const unsignedTime = await submitForEndorsement(review, config(s => serviceReply(s.evidence, serviceKey, true), {
            timeServices: () => ({ ...timeServices(), trust: unsigned }) }));
        expect(unsignedTime.signature).toBe('verified');
        expect(unsignedTime.time).toBeNull();
        expect(unsignedTime.timeError).toMatch(/requires a trusted manifest signer/u);
        const pinned = await submitForEndorsement(review, config(s => serviceReply(s.evidence, serviceKey, true), { timeServices }));
        expect(pinned.time).toBeNull();
        expect(pinned.timeError).toMatch(/Missing VEP signature/u);
    });

    test('refuses an answer that dropped a signature sent with the package', async () => {
        const officer = key(9);
        // The officer signs first, so the submission is a chain and the answer must keep that entry.
        const signedFirst = review.withEndorsement({ role: 'officer', statement: 'acknowledged',
            authority: 'Eichamt' }, officer);
        expect(verificationSubmission(signedFirst)).toMatchObject({ isChain: true, endorsements: 1 });
        const kept = await submitForEndorsement(signedFirst, config(s => serviceReply(s.evidence)));
        expect(kept.signature).toBe('verified');
        expect(kept.review?.chain?.endorsements).toBe(2);

        // A service that replies with a chain around the bare package loses the officer's signature.
        const dropped = await submitForEndorsement(signedFirst,
            config(() => serviceReply(review.exportFile('vep').data)));
        expect(dropped).toMatchObject({ outcome: 'endorsed', signature: 'missing', review: null });
        expect(dropped.reason).toMatch(/dropped signatures/u);
    });

    test('assesses a chain that arrives through another route', async () => {
        const response = await serviceReply(review.exportFile('vep').data);
        if (response.outcome !== 'endorsed') throw new Error('Expected an endorsed response');
        const result = await assessServiceEndorsement(review, response.evidence, config(() => {
            throw new Error('The transport must not be used');
        }));
        expect(result).toMatchObject({ outcome: 'endorsed', signature: 'verified', samePackage: true });
    });
});

describe.each(['de-DE', 'en'])('service views (%s)', language => {
    const de = language === 'de-DE';
    const fingerprint = core.longTermKeyId(serviceKey.publicKey());

    test('states what is sent, to whom, for what purpose and that packages stay stored', () => {
        const submission = verificationSubmission(review);
        const clicks: string[] = [];
        const notice = renderVerificationSubmissionNotice(submission, { operator: 'GraphDefined GmbH',
            purpose: de ? 'Nachrechnung und Signatur' : 'Replay and signature', endpoint: 'https://verify.example/v1/packages',
            keySource: de ? 'in dieser Version hinterlegt' : 'built into this release', fingerprint }, doc, {
            language, onSubmit: () => { clicks.push('submit'); }, onDecline: () => { clicks.push('decline'); } });
        const text = notice.textContent;
        expect(text).toContain(de ? 'Original-Ladedatensätze' : 'original charging records');
        expect(text).toContain('GraphDefined GmbH');
        expect(text).toContain('https://verify.example/v1/packages');
        expect(text).toContain(de ? 'Nachrechnung und Signatur' : 'Replay and signature');
        expect(text).toContain(de ? 'automatische Löschung gibt es vorerst nicht' : 'no automatic deletion');
        expect(text).toContain(fingerprintGroups(fingerprint));
        expect(text).toContain('signed.alfen');
        expect(section(notice, 'submissionIdentity').textContent).toContain(de ? 'Nichts davon ist geprüft' : 'Nothing here is verified');
        expect(section(notice, 'submissionIdentity').textContent).toContain('https://chargy.example');
        expect(text).toContain(de ? 'bauartbedingt unsigniert' : 'unsigned by construction');
        const actions = section(notice, 'submissionActions');
        expect(actions.querySelector('[data-action="submit"]')?.textContent)
            .toBe(de ? 'Zur Prüfung und Signatur senden' : 'Send for verification and signature');
        expect(actions.querySelector('[data-action="decline"]')?.textContent)
            .toContain(de ? 'ohne Signatur' : 'without a service signature');
        expect(clicks).toEqual([]);
        expect(notice.getElementsByTagName('img').length).toBe(0);
    });

    test('shows a verified endorsement with its fingerprint and what it does not state', async () => {
        const result = await submitForEndorsement(review, config(s => serviceReply(s.evidence)));
        const view = renderVerificationServiceResult(result, 'GraphDefined GmbH', doc, { language });
        expect(view.getAttribute('data-signed')).toBe('yes');
        expect(view.getAttribute('data-signature')).toBe('verified');
        const text = view.textContent;
        expect(text).toContain(de ? 'Vom Prüfdienst signiert' : 'Signed by the verification service');
        expect(text).toContain(fingerprintGroups(result.fingerprint));
        expect(text).toContain(de ? 'der hinterlegte Schlüssel' : 'the pinned key');
        expect(text).toContain('@open-charging-cloud/chargy-core 0.24.0');
        expect(text).toContain('ChargyVerificationService 0.1.0');
        expect(section(view, 'serviceLimits').textContent).toContain(de ? 'Erklärung eines Dritten' : 'statement of a third party');
        expect(section(view, 'serviceLimits').textContent).toContain(de ? 'nie gültiger' : 'never makes the package more valid');
        expect(section(view, 'serviceTimestamp').textContent).toContain(de ? 'keine Zeitdienste konfiguriert' : 'no time services are configured');
    });

    test('labels a refusal, an unknown key and a missing signature clearly', async () => {
        const refused = await submitForEndorsement(review, config(() => Promise.resolve({ outcome: 'refused',
            differences: ['/sessions/0/measurements/0/readings/0/energy'], reason: '<img src=x>findings differ' })));
        const view = renderVerificationServiceResult(refused, 'GraphDefined GmbH', doc, { language });
        expect(view.getAttribute('data-signed')).toBe('no');
        expect(view.textContent).toContain(de ? 'ohne Signatur des Prüfdienstes' : 'without a service signature');
        expect(view.textContent).toContain('<img src=x>findings differ');
        expect(view.getElementsByTagName('img').length).toBe(0);
        const differences = section(view, 'serviceDifferences').textContent;
        expect(differences).toContain('/sessions/0/measurements/0/readings/0/energy');
        expect(differences).toContain(de ? 'ebenfalls nicht signiert' : 'not signed either');
        expect(section(view, 'serviceTimestamp').textContent).toContain(de ? 'Ohne Signatur' : 'Without a signature');
        expect(section(view, 'serviceLimits').textContent).toContain(de ? 'Ohne Senden des Pakets' : 'no signature without sending');

        const foreign = await submitForEndorsement(review, config(s => serviceReply(s.evidence, otherKey)));
        const unknown = renderVerificationServiceResult(foreign, 'GraphDefined GmbH', doc, { language });
        expect(unknown.getAttribute('data-signed')).toBe('no');
        expect(unknown.textContent).toContain(de ? 'nicht der hinterlegte Schlüssel' : 'not the pinned key');

        const failed = renderVerificationServiceResult(
            await submitForEndorsement(review, config(() => Promise.resolve({ outcome: 'failed', reason: 'offline' }))),
            'GraphDefined GmbH', doc, { language });
        expect(failed.textContent).toContain(de ? 'Keine Signatur für die Rolle' : 'No signature for the role');
        expect(failed.textContent).toContain('offline');
    });
});
