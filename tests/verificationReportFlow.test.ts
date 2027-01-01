import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DOMImplementation } from '@oozcitak/dom';
import { describe, expect, test } from 'vitest';
import { CoseKey } from '@vanaheimr/cose';
import * as core from '@open-charging-cloud/chargy-core';
import { canonicalJSONBytes, type JSONObject } from '@open-charging-cloud/wwcp-poi';
import { reviewLongTermArchive } from '../src/longTermReview.js';
import { VerificationReview, type ReviewEndorsementTrust } from '../src/verificationEvidence.js';
import { renderVerificationReview } from '../src/verificationReviewView.js';

/**
 * The GUI against the verification report flow fixtures of ChargyCore.TS, which say what an
 * application has to show for each package and chain. Everything asserted here comes from
 * `expected.json`, not from this repository's own idea of the flow.
 */

const doc = new DOMImplementation().createHTMLDocument('Flow') as unknown as Document;
const folder = new URL('./fixtures/VerificationReportFlow/', import.meta.url);
const bytesOf = (name: string): Uint8Array => Uint8Array.from(readFileSync(new URL(name, folder)));
const jsonOf = (name: string): unknown => JSON.parse(readFileSync(new URL(name, folder), 'utf8'));

interface Expectation {
    readonly opens: boolean;
    readonly error?: string;
    readonly manifestSignature?: string;
    readonly createdAt?: string;
    readonly software?: { readonly name: string; readonly version: string };
    readonly application?: { readonly name: string; readonly version: string; readonly commit: string | null };
    /** Core's own value over the identity's delivered files, `ALGORITHM:hex`. */
    readonly buildDigest?: string;
    readonly replay?: { readonly findingsMatch: boolean; readonly policyMatches: boolean; readonly differences: readonly string[] };
    readonly endorsements?: readonly {
        readonly role: string; readonly signature: string; readonly statement: string; readonly authority: string;
        readonly findingsMatch: boolean; readonly applicationCheck: string;
        /** `name version` of the release the signer named, or absent for `unknownRelease`. */
        readonly release?: string;
        readonly releaseReference: { readonly uri: string; readonly digest: string };
        readonly coveringTimeRounds: readonly number[]; readonly differences: readonly string[];
    }[];
    readonly time?: {
        readonly context: string; readonly manifest: null; readonly reproduced: boolean;
        readonly preservation: string; readonly firstProvenAt: string;
    };
}

const expected = jsonOf('expected.json') as Record<string, Expectation>;
const keys = jsonOf('keys.json') as {
    readonly service: { readonly keyId: string; readonly coseKey: string };
    readonly timeAuthorities: readonly { readonly coseKey: string }[];
    readonly timeQuorum: core.ITimeQuorum;
    readonly longTermPolicy: core.ILongTermPolicy;
    readonly evaluatedAt: string;
};
const meterKeyTrust = jsonOf('historical.key-policy.json') as core.MeterKeyPolicy;
const serviceKey = CoseKey.parse(core.hexToBytes(keys.service.coseKey));
const trust: ReviewEndorsementTrust = { endorsers: [{ role: 'service', key: serviceKey }] };
const unsigned = { allowUnsigned: true } as const;
/** The verification the application runs locally. Trust is always chosen here, never read from the package. */
const verification = { meterKeyTrust };

function expectationFor(name: string): Expectation {
    const entry = expected[name];
    if (!entry) throw new Error('No expectation for ' + name);
    return entry;
}

describe('Verification report flow, step 1: export and reload', () => {
    test.each(['step1-export.vep', 'step1-deviating.vep'])('%s opens and replays as expected', async name => {
        const want = expectationFor(name);
        const review = VerificationReview.openPackage(bytesOf(name), unsigned);
        expect(review.manifestSignature).toBe(want.manifestSignature);
        expect(review.report.createdAt).toBe(want.createdAt);
        expect(review.report.software).toEqual(want.software);
        expect(review.application?.application).toMatchObject(want.application ?? {});

        // One value over all delivered files, computed here and compared with Core's own, so
        // this GUI and another implementation can be shown to pin a build identically.
        expect(core.applicationBuildDigest(review.application?.artifacts ?? [])).toBe(want.buildDigest);

        const replay = await review.replay({ trust: unsigned, verification });
        expect(replay.findingsMatch).toBe(want.replay?.findingsMatch);
        expect(replay.policyMatches).toBe(want.replay?.policyMatches);
        expect(replay.differences).toEqual(want.replay?.differences);
    });

    test('step1-tampered.vep does not open', () => {
        const want = expectationFor('step1-tampered.vep');
        expect(want.opens).toBe(false);
        expect(() => VerificationReview.openPackage(bytesOf('step1-tampered.vep'), unsigned)).toThrow(want.error);
    });
});

/** An export made with Core 0.27.0, kept unchanged. Its software version is all that differs today. */
const archived = Uint8Array.from(readFileSync(new URL('./fixtures/core-0.27.0-export.vep', import.meta.url)));
const settled = async (root: HTMLElement): Promise<string> => {
    const button = Array.from(root.getElementsByTagName('button')).find(item => item.getAttribute('data-action') === 'replay');
    button?.onclick?.({} as PointerEvent);
    for (let i = 0; i < 200 && button?.disabled !== false; i++) await new Promise(resolve => setTimeout(resolve, 10));
    return root.textContent;
};

describe.each(['de-DE', 'en'])('A report of another software version (%s)', language => {
    const de = language === 'de-DE';

    test('is explained as a version difference when the findings are the same', async () => {
        const review = VerificationReview.openPackage(archived, unsigned);
        const replay = await review.replay({ trust: unsigned, verification });
        expect(replay).toMatchObject({ reproduced: false, findingsMatch: true, policyMatches: true, differences: ['/software/version'] });
        const text = await settled(renderVerificationReview(review, doc,
            { language, replayOptions: () => Promise.resolve({ trust: unsigned, verification }) }));
        expect(text).toContain('@open-charging-cloud/chargy-core 0.27.0');
        expect(text).toContain(de ? 'Beide kommen zu denselben Befunden' : 'Both reached the same findings');
        expect(text).toContain(de ? 'Gleiche Befunde mit anderer Softwareversion' : 'Same findings with another software version');
        expect(text).not.toContain(de ? 'Abweichung bei erneuter Prüfung' : 'Replay differs');
    });

    test('leaves other findings open instead of calling them a forgery or explaining them away', async () => {
        const review = VerificationReview.openPackage(archived, unsigned);
        // Without the meter key trust the findings differ as well.
        const text = await settled(renderVerificationReview(review, doc,
            { language, replayOptions: () => Promise.resolve({ trust: unsigned, verification: {} }) }));
        expect(text).toContain(de ? 'belegt daher keine Fälschung' : 'does not show a forgery');
        expect(text).toContain(de ? 'mit der Version, die den Bericht erstellt hat' : 'with the version that made the report');
        expect(text).toContain(de ? 'Abweichung bei erneuter Prüfung' : 'Replay differs');
    });

    test('says nothing about versions when they are the same', async () => {
        const review = VerificationReview.openPackage(bytesOf('step1-export.vep'), unsigned);
        const text = await settled(renderVerificationReview(review, doc,
            { language, replayOptions: () => Promise.resolve({ trust: unsigned, verification }) }));
        expect(text).toContain(de ? 'Reproduziert' : 'Reproduced');
        expect(text).not.toContain(de ? 'Der Bericht wurde erstellt mit' : 'The report was made with');
    });

    test('names the implementation that made it', () => {
        const rust = readFileSync(new URL('./fixtures/chargycore-rs-v7.json', import.meta.url), 'utf8');
        const shown = (json: string): string => renderVerificationReview(VerificationReview.openReport(json), doc, { language }).textContent;
        expect(shown(rust)).toContain('v7');
        expect(shown(rust)).toContain('ChargyCore.RS 0.1.0');
        // No published v7 report of ChargyCore.NET exists as a fixture: this one states C# sources and NuGet packages.
        const own = JSON.parse(rust) as { software: { name: string; components: Record<string, unknown> } };
        const module = { path: 'ChargyCore.NET/ChargyCore/Audit/VerificationReport.cs', sha256: 'b'.repeat(64) };
        const { sha256: _digest, ...inventory } = own.software.components;
        Object.assign(inventory, { modules: [module], bySession: [[module.path]],
            dependencies: [{ purl: 'pkg:nuget/Newtonsoft.Json@13.0.4', integrity: 'sha512-' + 'B'.repeat(86) + '==' }] });
        own.software = { ...own.software, name: 'ChargyCore.NET',
            components: { ...inventory, sha256: createHash('sha256').update(canonicalJSONBytes(inventory as JSONObject)).digest('hex') } };
        expect(shown(JSON.stringify(own))).toContain('ChargyCore.NET 0.1.0');
        // v6 carries no inventory of its implementation, so renaming it makes a valid ChargyCore.NET report.
        const net = JSON.parse(readFileSync(new URL('./fixtures/DCC/dc-overbilling-60kwh.report.json', import.meta.url), 'utf8')) as Record<string, unknown>;
        net['software'] = { name: 'ChargyCore.NET', version: '1.0.0' };
        net['recordErrorCount'] = 1;
        expect(shown(JSON.stringify(net))).toContain('ChargyCore.NET 1.0.0');
        expect(shown(JSON.stringify(net))).toContain(de ? 'Fehler des Datensatzes' : 'Errors of the record');
        expect(shown(rust)).not.toContain(de ? 'Fehler des Datensatzes' : 'Errors of the record');
    });
});

describe('Verification report flow, step 2: the answer of the service', () => {
    test.each(['step2-endorsed.vepl', 'step2-refused.vepl', 'step2-unknown-service.vepl'])(
        '%s shows the service signature as expected', name => {
            const want = expectationFor(name);
            const review = VerificationReview.openPackage(bytesOf(name), unsigned);
            const assessed = review.endorsements(trust);
            expect(assessed.endorsements).toHaveLength(want.endorsements?.length ?? 0);
            for (const [index, entry] of assessed.endorsements.entries()) {
                const expectation = want.endorsements?.[index];
                if (!expectation) throw new Error('No expectation for endorsement ' + String(index));
                expect(entry.signature).toBe(expectation.signature);
                expect(entry.coveringTimeRounds).toEqual(expectation.coveringTimeRounds);
                expect(entry.claim).toMatchObject({
                    role: expectation.role, statement: expectation.statement, authority: expectation.authority,
                    applicationCheck: { result: expectation.applicationCheck, reference: expectation.releaseReference }
                });
                // Since Core 0.24.0 a `knownRelease` names the release itself, so a reader sees
                // which application and version were meant without fetching the reference.
                const named = entry.claim.applicationCheck?.release;
                expect(named === null || named === undefined ? undefined : named.name + ' ' + named.version)
                    .toBe(expectation.release);
                expect(entry.claim.replay?.findingsMatch).toBe(expectation.findingsMatch);
                // The signer's own report travels in the chain, so the differences are recomputed here.
                const stored = entry.report;
                if (!stored) throw new Error('The chain carries no report for endorsement ' + String(index));
                expect(review.differencesFrom(stored).differences).toEqual(expectation.differences);
            }
        });

    test('step2-wrong-package.vepl does not open', () => {
        const want = expectationFor('step2-wrong-package.vepl');
        expect(want.opens).toBe(false);
        expect(() => VerificationReview.openPackage(bytesOf('step2-wrong-package.vepl'), unsigned)).toThrow(want.error);
    });

    test.each(['step2-endorsed.vepl', 'step2-refused.vepl'])('%s is dated by its time round, as report v4', async name => {
        const want = expectationFor(name);
        const { assessment } = await reviewLongTermArchive(bytesOf(name), {
            trust: unsigned, verification, evaluatedAt: Date.parse(keys.evaluatedAt), policy: keys.longTermPolicy,
            timeAuthorities: keys.timeAuthorities.map(authority => CoseKey.parse(core.hexToBytes(authority.coseKey))),
            timeQuorum: keys.timeQuorum, history: { bindings: [] }
        });
        // An unsigned package has no producer to authenticate; its bytes can still be dated.
        expect(assessment['@context']).toBe(want.time?.context);
        expect(assessment.manifest).toBeNull();
        expect(assessment.reproduced).toBe(want.time?.reproduced);
        expect(assessment.preservation).toBe(want.time?.preservation);
        expect(assessment.firstProvenAt).toBe(Date.parse(want.time?.firstProvenAt ?? ''));
    });
});

describe.each(['de-DE', 'en'])('Verification report flow, the display (%s)', language => {
    const de = language === 'de-DE';

    test('names the algorithm in the digest, never in the label', () => {
        const review = VerificationReview.openPackage(bytesOf('step1-export.vep'), unsigned);
        const root = renderVerificationReview(review, doc, { language, endorsementTrust: () => trust });

        // The label says what was hashed, the value says with what. A new algorithm needs no new label.
        for (const label of Array.from(root.getElementsByTagName('dt')))
            expect(label.textContent).not.toMatch(/SHA-\d/u);

        const shown = root.textContent;
        expect(shown).toContain(expectationFor('step1-export.vep').buildDigest);
        expect(shown).toContain('SHA-256:' + review.decisionLog.reportSha256);
        expect(shown).toContain('SHA-256:' + review.report.policySha256);
        expect(shown).toContain('SHA-256:' + (review.archivePolicySha256 ?? 'missing'));
        for (const input of review.report.inputs)
            expect(shown).toContain('SHA-256:' + input.sha256);
        for (const artifact of review.application?.artifacts ?? [])
            expect(shown).toContain('SHA-256:' + artifact.sha256);
    });

    test('shows a confirmation as a confirmation', () => {
        const review = VerificationReview.openPackage(bytesOf('step2-endorsed.vepl'), unsigned);
        const root = renderVerificationReview(review, doc, { language, endorsementTrust: () => trust });
        const rows = Array.from(root.getElementsByTagName('li'))
            .filter(row => row.getAttribute('data-signature') !== null);
        expect(rows).toHaveLength(1);
        const row = rows[0];
        expect(row?.getAttribute('data-signature')).toBe('verified');
        expect(row?.getAttribute('data-findings')).toBeNull();
        expect(row?.textContent).toContain(de ? 'Prüfdienst' : 'Verification service');
        expect(row?.textContent).toContain('Example Open Source Services');
        expect(row?.textContent).toContain(de ? 'veröffentlichten Version' : 'a published release');

        // The release and the reference, as the endorsement carries them. Asserted on the
        // rendered text because a view that printed the reference as a string showed
        // "[object Object]" once the field became an object, and every test stayed green.
        const check = expectationFor('step2-endorsed.vepl').endorsements?.[0];
        expect(row?.textContent).toContain((check?.release ?? '').replace(' ', ' · '));
        expect(row?.textContent).toContain(check?.releaseReference.uri);
        expect(row?.textContent).toContain(check?.releaseReference.digest);
        expect(row?.textContent).toContain(de ? 'Der Link allein belegt nichts'
                                              : 'The link alone proves nothing');
        expect(row?.textContent).not.toContain('[object Object]');
    });

    test('shows a signed refusal as a refusal, with the differences of its own report', () => {
        const review = VerificationReview.openPackage(bytesOf('step2-refused.vepl'), unsigned);
        const root = renderVerificationReview(review, doc, { language, endorsementTrust: () => trust });
        const row = Array.from(root.getElementsByTagName('li'))
            .find(entry => entry.getAttribute('data-signature') !== null);
        expect(row?.getAttribute('data-signature')).toBe('verified');
        expect(row?.getAttribute('data-findings')).toBe('differ');
        expect(row?.textContent).toContain(de ? 'nicht bestätigt' : 'did not confirm the report');
        for (const path of expectationFor('step2-refused.vepl').endorsements?.[0]?.differences ?? [])
            expect(row?.textContent).toContain(path);
    });

    test('names an unknown service key instead of trusting it', () => {
        const review = VerificationReview.openPackage(bytesOf('step2-unknown-service.vepl'), unsigned);
        const root = renderVerificationReview(review, doc, { language, endorsementTrust: () => trust });
        const row = Array.from(root.getElementsByTagName('li'))
            .find(entry => entry.getAttribute('data-signature') !== null);
        expect(row?.getAttribute('data-signature')).toBe('unknownSigner');
        expect(row?.textContent).toContain(de ? 'Unbekannter Schlüssel' : 'Unknown key');
    });
});
