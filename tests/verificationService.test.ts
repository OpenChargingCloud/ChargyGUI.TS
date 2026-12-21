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
const serviceKey = key(7), otherKey = key(11), timeKey = key(4);
const unsigned = { allowUnsigned: true };
/** The implementation that builds and replays here, from Core rather than written out. */
const software = core.verificationSoftware.name + ' ' + core.verificationSoftware.version;
const bundle = core.applicationArtifact('chargyWebApp-bundle.js', Uint8Array.of(1, 2, 3));

/** The identity the WebApp claims about itself. Never verified by the app or the GUI. */
const application: core.IApplicationIdentityInput = {
    application: { name: 'ChargyWebApp', version: '1.6.0' }, runtime: { kind: 'browser' },
    components: [{ name: '@open-charging-cloud/chargy-gui', version: '0.8.1' }],
    artifacts: [bundle],
    origin: 'https://chargy.example'
};

/**
 * The release the service finds in its reference, and the published document itself. Core
 * checks on signing that the release matches the claimed identity, so the two are built from
 * the same artifact rather than written out twice.
 */
const release: core.IApplicationReleaseInput = {
    name: 'ChargyWebApp', version: '1.6.0', commit: null, artifacts: [bundle]
};
const releaseURI = 'https://releases.example.org/chargy-webapp/1.6.0/release.json';
const releaseDocument = new TextEncoder().encode(
    JSON.stringify(core.normalizeApplicationRelease(release)));
/** The service describes itself with its own implementation instead of chargy-core. */
const serviceIdentity: core.IApplicationIdentityInput = {
    application: { name: 'ChargyVerificationService', version: '0.1.0' }, runtime: { kind: 'node' }
};

const review = await VerificationReview.create([file], { application,
    verification: { createdAt: new Date(Date.UTC(2026, 11, 16)) } }, unsigned);

/** A policy of its own makes the service's report differ, so it signs a refusal instead of a confirmation. */
const deviating: core.IValidationRules = {
    chargingSession: { totalEnergy: { level: core.WarningLevel.low, rule: ['>', '1', 'kWh'] } }
};

interface ServiceOptions {
    readonly signer?: CoseKey;
    readonly verification?: core.IVerificationReportOptions;
    /** Store the service's own replayed report beside its endorsement. A refusal must. */
    readonly storeReport?: boolean;
    readonly checkIdentity?: boolean;
}

/**
 * Stand-in for the verification service of package 6, with ChargyCore.TS instead of ChargyCore.NET.
 * Since 0.24.0 it signs a refusal as well: the endorsement then records `findingsMatch: false` and
 * binds its own report, which travels in the chain.
 */
async function serviceReply(submitted: Uint8Array, options: ServiceOptions = {}): Promise<ServiceResponse> {
    const { signer = serviceKey, storeReport = true, checkIdentity = true } = options;
    // A chain cannot be replayed directly: the service extracts the package and appends to what it got.
    const replay = await core.reproduceEvidencePackage(core.extractOriginalEvidencePackage(submitted), {
        trust: unsigned, ...(options.verification ? { verification: options.verification } : {})
    });
    const endorsement = core.createEvidenceEndorsement(submitted, {
        role: 'service', statement: 'replayed', reproduction: replay, application: serviceIdentity,
        authority: 'Example Open Source Services',
        ...(checkIdentity
                ? { applicationCheck: { result: 'knownRelease' as const, release,
                                        reference: { uri: releaseURI, document: releaseDocument } } }
                : {})
    }, signer);
    const chain = storeReport
        ? core.appendEvidenceEndorsement(submitted, endorsement, replay.actualReport)
        : core.appendEvidenceEndorsement(submitted, endorsement);
    // A time round, not a serial timestamp: only a round gives quorum evidence and can hold RFC 3161.
    const request = core.createTimeRoundRequest(chain);
    return { outcome: 'answered',
        evidence: core.appendTimeRound(chain, request, [core.signTimeRound(request, Date.UTC(2027, 0, 1), 1000, timeKey)]) };
}

/** The time services of the host. An unsigned package needs a quorum and yields report v4. */
function timeServices(): core.LongTermVerificationOptionsV4 {
    return {
        trust: { allowUnsigned: true }, evaluatedAt: Date.UTC(2027, 5, 1), history: { bindings: [] },
        timeAuthorities: [timeKey.publicKey()],
        policy: { id: 'test', version: 1, keys: [], algorithms: [
            { algorithm: 'ES384', validFrom: 0, deprecatedFrom: null, forbiddenFrom: null },
            { algorithm: 'SHA-384', validFrom: 0, deprecatedFrom: null, forbiddenFrom: null },
            { algorithm: 'SHA-512', validFrom: 0, deprecatedFrom: null, forbiddenFrom: null }
        ] },
        timeQuorum: { required: 1, maxUncertaintyMs: 60000,
            authorities: [{ keyId: core.longTermKeyId(timeKey.publicKey()), holder: 'PTB' }] }
    };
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
        expect(result.claim).toMatchObject({ role: 'service', statement: 'replayed',
            packageDigest: 'SHA-512:' + review.packageSha512,
            applicationCheck: { result: 'knownRelease',
                release:   { name: 'ChargyWebApp', version: '1.6.0', commit: null },
                reference: { uri: releaseURI, digest: expect.stringMatching(/^SHA-512:[0-9a-f]+$/u) as string } },
            replay: {
                findingsMatch: true, policyMatches: true, manifestSignature: 'unsigned',
                archivedPolicyDigest: expect.stringMatching(/^SHA-256:[0-9a-f]{64}$/u) as string,
                originalReportDigest: expect.stringMatching(/^SHA-256:[0-9a-f]{64}$/u) as string,
                implementation: core.verificationSoftware,
                application: { application: { name: 'ChargyVerificationService' } } } });
        // A confirmation stores the service's report too; its findings simply do not differ.
        expect(result.report).not.toBeNull();
        expect(result.differences).toEqual([]);
        const signed = result.review;
        if (!signed) throw new Error('Missing adopted review');
        // The run never changes: same report, same package, only the chain around it grew.
        expect(signed.report).toBe(review.report);
        expect(signed.exportFile('vep')).toEqual(review.exportFile('vep'));
        expect(signed.chain).toEqual({ timestamps: null, endorsements: 1, timeRounds: true });
    });

    test('reports an unknown key, a chain around other bytes and a transport failure', async () => {
        const foreign = await submitForEndorsement(review, config(s => serviceReply(s.evidence, { signer: otherKey })));
        expect(foreign).toMatchObject({ outcome: 'endorsed', signature: 'unknownSigner', samePackage: true });
        expect(foreign.signedBy).not.toBe(foreign.fingerprint);

        const other = await VerificationReview.create([file], { verification: { createdAt: new Date(Date.UTC(2026, 0, 1)) } }, unsigned);
        const swapped = await submitForEndorsement(review,
            config(() => serviceReply(other.exportFile('vep').data, { checkIdentity: false })));
        expect(swapped).toMatchObject({ outcome: 'failed', signature: 'missing', samePackage: false, review: null });
        expect(swapped.reason).toMatch(/different evidence package/u);

        const failed = await submitForEndorsement(review, config(() =>
            Promise.resolve({ outcome: 'failed', reason: 'Service unreachable' })));
        expect(failed).toMatchObject({ outcome: 'failed', signature: 'missing', review: null, reason: 'Service unreachable' });
    });

    test('shows a signed refusal as a refusal and recomputes the differences from the stored report', async () => {
        const refused = await submitForEndorsement(review,
            config(s => serviceReply(s.evidence, { verification: { validationRules: deviating } })));
        // The refusal is authenticated: the signature verifies, only the findings do not match.
        expect(refused.outcome).toBe('refused');
        expect(refused.signature).toBe('verified');
        expect(refused.claim?.replay?.findingsMatch).toBe(false);
        expect(refused.report).not.toBeNull();
        expect(refused.differences.length).toBeGreaterThan(0);
        expect(refused.differences).toContain('/policySha256');
        expect(refused.truncated).toBe(false);
        // The chain is adopted all the same: it carries the service's statement about these bytes.
        expect(refused.review?.chain?.endorsements).toBe(1);

        // Since Core 0.24.0 a refusal without its report cannot even be assembled, so the case
        // the GUI used to excuse - a refusal whose differences cannot be shown - no longer
        // exists. The service fails while building the answer rather than sending half of one.
        await expect(submitForEndorsement(review, config(s =>
            serviceReply(s.evidence, { verification: { validationRules: deviating }, storeReport: false }))))
            .rejects.toThrow(/replayed report/u);
    });

    test('checks the time round of an unsigned package against the configured time services', async () => {
        const result = await submitForEndorsement(review, config(s => serviceReply(s.evidence), { timeServices }));
        expect(result.signature).toBe('verified');
        expect(result.timeError).toBeNull();
        // Report v4: a package from a browser has no manifest signature to assess, but its bytes can be dated.
        expect(result.time?.['@context']).toBe(core.longTermReportContextV4);
        expect(result.time?.manifest).toBeNull();
        expect(result.time?.timeRounds).toHaveLength(1);
        expect(result.time?.preservation).toBeTypeOf('string');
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
        expect(dropped).toMatchObject({ outcome: 'failed', signature: 'missing', review: null });
        expect(dropped.reason).toMatch(/dropped signatures/u);
    });

    test('assesses a chain that arrives through another route', async () => {
        const response = await serviceReply(review.exportFile('vep').data);
        if (response.outcome !== 'answered') throw new Error('Expected an answer of the service');
        const result = await assessServiceEndorsement(review, response.evidence, config(() => {
            throw new Error('The transport must not be used');
        }));
        expect(result).toMatchObject({ outcome: 'endorsed', signature: 'verified', samePackage: true });
    });

    test('never treats an answer without a service endorsement as a pass', async () => {
        // The chain extends the bytes that were sent, but the only signature in it is an officer's:
        // there is no answer of the service, so nothing about it may read as verified or refused.
        const officerOnly = review.withEndorsement({ role: 'officer', statement: 'acknowledged',
            authority: 'Eichamt' }, key(9)).exportFile('vepl').data;
        const result = await submitForEndorsement(review, config(() =>
            Promise.resolve({ outcome: 'answered', evidence: officerOnly })));
        expect(result).toMatchObject({ outcome: 'failed', signature: 'missing', samePackage: true,
            signedBy: null, claim: null, report: null, differences: [], truncated: false, reason: null });
        // The chain is still adopted: it does extend what was sent, it just answers nothing.
        expect(result.review?.chain?.endorsements).toBe(1);
        expect(result.fingerprint).toBe(core.longTermKeyId(serviceKey.publicKey()));
    });

    test('keeps the result of the signature when the time services fail, and says why', async () => {
        const failing: readonly [IVerificationServiceConfig['timeServices'], string][] = [
            [() => { throw new Error('No time service configured'); }, 'No time service configured'],
            [() => Promise.reject(new Error('Time service unreachable')), 'Time service unreachable'],
            // A host adapter may throw something that is not an Error; its words are still shown.
            // eslint-disable-next-line @typescript-eslint/only-throw-error
            [() => { throw 'quorum not reachable'; }, 'quorum not reachable']
        ];
        for (const [services, reason] of failing) {
            const result = await submitForEndorsement(review,
                config(s => serviceReply(s.evidence), services ? { timeServices: services } : {}));
            // The signature is checked independently of the time; a failed time check is never a pass either.
            expect(result).toMatchObject({ outcome: 'endorsed', signature: 'verified', time: null, timeError: reason });
        }
    });

    test('reports a structurally broken answer as failed instead of throwing', async () => {
        // withChain reads the answer before chainExtends does, with the same reader, so a broken
        // archive is turned into a failed result there and never reaches the comparison.
        for (const evidence of [new Uint8Array(0), Uint8Array.of(1, 2, 3), review.exportFile('vep').data.slice(0, 100)]) {
            const result = await submitForEndorsement(review, config(() =>
                Promise.resolve({ outcome: 'answered', evidence })));
            expect(result).toMatchObject({ outcome: 'failed', signature: 'missing', review: null, samePackage: false });
            expect(result.reason).toBeTruthy();
        }
    });

    test('passes the words of the transport on, and only those', async () => {
        const silent = await submitForEndorsement(review, config(() => Promise.resolve({ outcome: 'failed' })));
        expect(silent).toMatchObject({ outcome: 'failed', review: null, reason: null });

        // A service may add a note to its answer. It is shown as text and decides nothing:
        // the outcome is still read from the signed claim.
        const noted = await submitForEndorsement(review, config(async s => {
            const reply = await serviceReply(s.evidence);
            return { ...reply, reason: '<b>Replayed</b> with ChargyCore.NET' };
        }));
        expect(noted).toMatchObject({ outcome: 'endorsed', signature: 'verified',
            reason: '<b>Replayed</b> with ChargyCore.NET' });
    });

    test('groups a fingerprint for reading and keeps an empty one empty', () => {
        expect(fingerprintGroups('0123456789abcdef01')).toBe('01234567 89abcdef 01');
        expect(fingerprintGroups('0123456789', 4)).toBe('0123 4567 89');
        expect(fingerprintGroups('')).toBe('');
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
        // D6 also has to say what comes back, now that a refusal is signed as well.
        expect(text).toContain(de ? 'signierte Ablehnung' : 'signed refusal');
        expect(text).toContain(fingerprintGroups(fingerprint));
        // The algorithm travels with the digest, here as in an endorsement.
        expect(text).toContain('SHA-512:' + submission.packageSha512);
        for (const label of Array.from(notice.getElementsByTagName('dt')))
            expect(label.textContent).not.toMatch(/SHA-\d/u);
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

    test('allows a new decision only after a failed callback, never after success', async () => {
        let attempts = 0, declines = 0;
        const notice = renderVerificationSubmissionNotice(verificationSubmission(review), {
            operator: 'Example', purpose: 'Review', keySource: 'Local', fingerprint,
            endpoint: 'https://verify.example/v1/packages'
        }, doc, {
            language,
            onSubmit: () => {
                attempts++;
                if (attempts === 1) return Promise.reject(new DOMException('private', 'TimeoutError'));
                if (attempts === 2) throw new DOMException('private', 'AbortError');
                throw new Error('private');
            },
            onDecline: () => { declines++; }
        });
        const actions = section(notice, 'submissionActions');
        const submit = actions.querySelector<HTMLButtonElement>('[data-action="submit"]');
        const decline = actions.querySelector<HTMLButtonElement>('[data-action="decline"]');
        const status = actions.querySelector('[role="status"]');
        if (!submit?.onclick || !decline?.onclick || !status) throw new Error('Missing notice controls');
        // Invoke the handlers directly to exercise the guard even on disabled controls.
        Reflect.apply(submit.onclick, submit, []);
        Reflect.apply(decline.onclick, decline, []);
        expect(declines).toBe(0);
        expect(submit.disabled && decline.disabled).toBe(true);
        await Promise.resolve();
        expect(status.textContent).toContain(de ? 'Zeitüberschreitung' : 'Timed out');
        expect(submit.disabled || decline.disabled).toBe(false);
        Reflect.apply(submit.onclick, submit, []);
        expect(status.textContent).toContain(de ? 'abgebrochen' : 'cancelled');
        Reflect.apply(submit.onclick, submit, []);
        expect(status.textContent).toContain(de ? 'fehlgeschlagen' : 'failed');
        expect(status.textContent).not.toContain('private');
        Reflect.apply(decline.onclick, decline, []);
        await Promise.resolve();
        Reflect.apply(submit.onclick, submit, []);
        expect(status.textContent).toBe('');
        expect(submit.disabled && decline.disabled).toBe(true);
        expect(attempts).toBe(3);
        expect(declines).toBe(1);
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
        expect(text).toContain(software);
        expect(text).toContain('ChargyVerificationService 0.1.0');
        // The identity check is a claim of the service, never a verified property of the package.
        expect(text).toContain(de ? 'nach Angabe des Dienstes' : 'as it claims');
        // The release it named, the document it consulted, and the caveat that belongs to a
        // link: the digest is what pins the document, the address on its own pins nothing.
        expect(text).toContain('ChargyWebApp · 1.6.0');
        expect(text).toContain(releaseURI);
        expect(text).toContain(de ? 'Der Link allein belegt nichts' : 'The link alone proves nothing');
        expect(text).toContain('chargyWebApp-bundle.js');
        // The release lists the same file as the identity, so both pin the build with the
        // same value - which is what makes a comparison by one value worth anything.
        expect(text).toContain(core.applicationBuildDigest(release.artifacts ?? []));
        expect(core.applicationBuildDigest(release.artifacts ?? []))
            .toBe(core.applicationBuildDigest(application.artifacts ?? []));
        expect(text).not.toContain('[object Object]');
        expect(section(view, 'serviceLimits').textContent).toContain(de ? 'Erklärung eines Dritten' : 'statement of a third party');
        expect(section(view, 'serviceLimits').textContent).toContain(de ? 'nie gültiger' : 'never makes the package more valid');
        expect(section(view, 'serviceTimestamp').textContent).toContain(de ? 'keine Zeitdienste konfiguriert' : 'no time services are configured');
    });

    // Every service answer is seconds old, so since Core 0.25.0 its round reads unproven /
    // NOT_YET_SETTLED for as long as its uncertainty lasts. A bare "unproven" over a sound
    // answer is the wrong thing to leave a reader with.
    test('explains a round whose uncertainty has not passed instead of leaving "unproven"', async () => {
        const result = await submitForEndorsement(review, config(s => serviceReply(s.evidence), { timeServices }));
        const time = result.time;
        if (!time) throw new Error('Expected a time assessment');
        const round = time.timeRounds[0];
        if (!round) throw new Error('Expected a time round');
        const fresh = renderVerificationServiceResult({ ...result, time: { ...time, preservation: 'unproven',
            timeRounds: [{ ...round, reason: 'NOT_YET_SETTLED', status: 'unproven' }] } },
            'GraphDefined GmbH', doc, { language });
        const stamp = section(fresh, 'serviceTimestamp').textContent;
        expect(stamp).toContain(de ? 'Noch nicht abschließend belegt' : 'Not settled yet');
        expect(stamp).toContain(de ? 'kein Urteil' : 'not a verdict');
        // A settled answer says none of that.
        expect(section(renderVerificationServiceResult(result, 'GraphDefined GmbH', doc, { language }), 'serviceTimestamp')
            .textContent).not.toContain(de ? 'Noch nicht abschließend' : 'Not settled yet');
    });

    test('labels a signed refusal as a refusal, never as a confirmation', async () => {
        const refused = await submitForEndorsement(review,
            config(s => serviceReply(s.evidence, { verification: { validationRules: deviating } })));
        const view = renderVerificationServiceResult(refused, 'GraphDefined GmbH', doc, { language });
        expect(view.getAttribute('data-signed')).toBe('no');
        expect(view.getAttribute('data-outcome')).toBe('refused');
        expect(view.getAttribute('data-signature')).toBe('verified');
        expect(view.textContent).toContain(de ? 'Ablehnung signiert' : 'signed a refusal');
        const differences = section(view, 'serviceDifferences').textContent;
        expect(differences).toContain('/policySha256');
        expect(differences).toContain(de ? 'hier aus diesem Bericht neu berechnet' : 'recomputed from that report here');
        expect(section(view, 'serviceLimits').textContent)
            .toContain(de ? 'Rechnen Sie das Paket selbst nach' : 'Replay the package yourself');
    });

    test('labels an unknown key and a missing answer clearly', async () => {
        const foreign = await submitForEndorsement(review, config(s => serviceReply(s.evidence, { signer: otherKey })));
        const unknown = renderVerificationServiceResult(foreign, 'GraphDefined GmbH', doc, { language });
        expect(unknown.getAttribute('data-signed')).toBe('no');
        expect(unknown.textContent).toContain(de ? 'nicht der hinterlegte Schlüssel' : 'not the pinned key');

        const failed = renderVerificationServiceResult(
            await submitForEndorsement(review, config(() =>
                Promise.resolve({ outcome: 'failed', reason: '<img src=x>offline' }))),
            'GraphDefined GmbH', doc, { language });
        expect(failed.textContent).toContain(de ? 'Keine Signatur für die Rolle' : 'No signature for the role');
        expect(failed.textContent).toContain('<img src=x>offline');
        expect(failed.getElementsByTagName('img').length).toBe(0);
        expect(section(failed, 'serviceTimestamp').textContent)
            .toContain(de ? 'Ohne Antwort des Dienstes' : 'Without an answer of the service');
    });
});
