import { DOMImplementation } from '@oozcitak/dom';
import { describe, expect, test } from 'vitest';
import { inspectArchiveCoverage, renderArchiveCoverage, renderCheckpointHistory, renderLongTermFailure,
    renderLongTermReview, supportsArchiveCoverage, type ArchiveCoverage, type LongTermAssessment } from '../src/longTermReview.js';

const doc = new DOMImplementation().createHTMLDocument('Archive') as unknown as Document;
const state = { key: 'valid', at: 0, algorithm: 'acceptable' } as const;
const manifest = { keyId: 'issuer', algorithm: 'ES384', signature: 'valid', atProof: null, atEvaluation: state } as const;
const signature: LongTermAssessment['signatures'][number] = {
    session: 0, path: '/values/0', role: 'meter', profile: 'Alfen', subject: '<img src=x>', keyId: 'meter-key',
    algorithm: 'ES384', payloadSha256: null, binding: null, signature: 'validSignature', authorization: 'rejected',
    historicalStatus: 'rejected', reason: 'role-rejected', atEvent: state, atProof: null,
    atEvaluation: { ...state, at: 9000, key: 'revoked' }
};
const assessment: LongTermAssessment = {
    '@context': 'https://open.charging.cloud/contexts/evqi/longTermVerification/v3',
    evaluatedAt: 9000, archiveSha512: 'a', packageSha512: 'b', policySha256: 'c', historySha256: 'd', timePolicySha256: 'e',
    preservation: 'broken', firstProvenAt: null, reproduced: true, reportMatches: true, policyMatches: true,
    policy: { id: 'test', version: 1, algorithms: [], keys: [] }, history: { bindings: [] },
    originalReportSha256: 'report', replayReportSha256: 'report', manifest, reportSignature: null, timestamps: [],
    timePolicy: { authorities: [], required: 2, maxUncertaintyMs: 2000 },
    timeRounds: [{ reason: 'PROTECTION_GAP', status: 'broken', lower: 100, upper: 120, holders: ['A'], hash: 'SHA-384',
        targets: [], roundSha512: 'round',
        votes: [{ holder: 'A', uncertaintyMs: 10, issuedAt: 110, algorithm: 'ES384', status: 'preserved',
            format: 'cose', keyId: 'A-key', tokenSha512: 'token', serial: null, earliest: state,
            hashAtIssue: 'acceptable', hashAtHandover: 'acceptable', cmsHashAtIssue: null, cmsHashAtHandover: null,
            protectedUntil: { ...state, at: 9000 } }] }],
    timeDecisions: [{ ruleId: 'Time.Continuity', ruleVersion: 1, evidence: '/preservation', reason: 'NO_CONTINUITY', result: 'broken' }],
    signatures: [signature],
    publications: [{ session: 0, check: 0, checkpointId: null, candidates: [], commitId: 'base', historicalStatus: 'unproven', requiredWitnesses: 2,
        witnessedBy: ['witness'], signedBy: ['operator'] }],
    measurements: [{ ...manifest, documentSha256: 'doc', atMeasurement: null, evidenceRevokedFrom: null,
        pointer: '/sessions/0/readings/0', historicalStatus: 'unproven', authorization: 'unproven' }],
    unassessedReadings: 1
};
const counts = { supplied: 1, parsed: 1, integrityVerified: 1, authorityVerified: 0, missingCheckpointIds: [] };
const segment: ArchiveCoverage = {
    rootCommitId: 'base', endCommitId: 'c4', baseRedacted: false, redactedCommitIds: [],
    archivedPriceCheckpointCount: 1, archivedStatusCheckpointCount: 1,
    segmentNumber: 0, fromRevision: 0, toRevision: 4, verifiedCheckpointIds: ['cp1'], uncoveredCommitIds: ['c4'],
    priceCoverage: counts, statusCoverage: { ...counts, integrityVerified: 0, missingCheckpointIds: ['cp2'] }
};
function field(root: HTMLElement, key: string): HTMLElement {
    const item = Array.from(root.children).find(child => child.getAttribute('data-field') === key);
    if (!item) throw new Error('Missing field ' + key);
    return item as HTMLElement;
}

describe.each(['de-DE', 'en'])('long-term review (%s)', language => {
    const de = language === 'de-DE';
    test('separates a successful replay from a rejected role and a protection gap', () => {
        const view = renderLongTermReview(assessment, doc, { language });
        const signature = field(view, 'signature').textContent;
        expect(signature).toContain('/sessions/0/values/0');
        expect(signature).toContain(de ? 'Gültige Signatur' : 'Valid signature');
        expect(signature).toContain(de ? 'nicht berechtigt' : 'not authorized');
        expect(signature).toContain('role-rejected');
        expect(signature).toContain('<img src=x>');
        expect(view.getElementsByTagName('img').length).toBe(0);
        expect(field(view, 'event').textContent).toContain('1970-01-01T00:00:00.000Z');
        expect(field(view, 'today').textContent).toContain(de ? 'Widerrufen' : 'Revoked');
        expect(field(view, 'round').textContent).toContain(de ? 'Schutzlücke' : 'Protection gap');
        expect(field(view, 'decision').textContent).toContain('Time.Continuity · /preservation');
        expect(field(view, 'proof').textContent).toContain(de ? 'Nicht nachgewiesen' : 'Unproven');
        expect(field(view, 'vote').textContent).toContain('±10 ms');
        expect(field(view, 'publication').textContent).toContain('1/2');
        expect(field(view, 'measurement').textContent).toContain('/sessions/0/readings/0');
        expect(field(view, 'unassessed').textContent).toContain('1');
        expect(field(view, 'replay').textContent).toContain(de ? 'Ja' : 'Yes');
        expect(field(view, 'scope').textContent).toContain(de ? 'historische Berechtigung' : 'historical authorization');
    });

    // Since Core 0.25.0 this is what every fresh service answer reads as, for as long as the
    // round's uncertainty lasts: unproven, not broken. It has to read as a wait, because
    // evaluating again a moment later settles it.
    test('shows a round whose uncertainty has not passed as a wait, not as a verdict', () => {
        const round = assessment.timeRounds[0];
        if (!round) throw new Error('Missing round');
        const fresh = renderLongTermReview({ ...assessment, preservation: 'unproven',
            timeRounds: [{ ...round, reason: 'NOT_YET_SETTLED', status: 'unproven' }] }, doc, { language });
        const text = field(fresh, 'round').textContent;
        expect(text).toContain(de ? 'Noch nicht abschließend belegt' : 'Not settled yet');
        expect(text).toContain(de ? 'Zeitunsicherheit ist noch nicht verstrichen' : 'time uncertainty has not passed');
        expect(text).not.toContain(de ? 'Schutzlücke' : 'Protection gap');
        // A stamp that really lies after the evaluation time keeps saying so, and stays broken.
        expect(field(renderLongTermReview({ ...assessment,
            timeRounds: [{ ...round, reason: 'FUTURE_TIME', status: 'broken' }] }, doc, { language }), 'round').textContent)
            .toContain(de ? 'über den Prüfzeitpunkt hinaus' : 'beyond evaluation');
    });

    test('distinguishes supplied, integrity-checked and authority-checked batches', () => {
        const view = renderArchiveCoverage(segment, doc, { language });
        expect(field(view, 'mode').textContent).toContain(de ? 'Nicht geprüft' : 'Unchecked');
        expect(field(view, 'prices').textContent).toContain(de ? 'Integrität geprüft 1' : 'Integrity verified 1');
        expect(field(view, 'status').textContent).toContain(de ? 'Integrität geprüft 0' : 'Integrity verified 0');
        expect(field(view, 'missing').textContent).toContain(de ? 'Statusdaten · cp2' : 'Status batches · cp2');
        expect(field(view, 'gaps').textContent).toContain('1 · c4');
        const verified = { ...counts, authorityVerified: 1 };
        const trusted = renderArchiveCoverage({ ...segment, uncoveredCommitIds: [], statusCoverage: verified,
            priceCoverage: verified, authorities: [{ checkpointId: 'cp1', signedBy: ['Alice'], witnessedBy: ['Bob'] }] }, doc, { language });
        expect(field(trusted, 'mode').textContent).toContain(de ? 'Geprüft' : 'Verified');
        expect(field(trusted, 'gaps').textContent).toContain('0');
        expect(field(trusted, 'authorityDetails').textContent).toContain('cp1 · Alice · Bob');
    });

    test('keeps record and checkpoint indexes including zero, and renders cause data literally', () => {
        const error = { stage: 'record', index: 0, reasonCode: 'EVIDENCE_RENEWAL_OVERDUE', message: '<script>bad</script>' };
        const view = renderLongTermFailure(error, doc, { language });
        expect(view.getAttribute('role')).toBe('alert');
        expect(view.getAttribute('data-state')).toBe('invalid');
        expect(view.textContent).toContain(de ? 'Beleg · 0 · Erneuerungsfrist' : 'Record · 0 · Renewal deadline');
        expect(view.textContent).toContain(error.reasonCode);
        expect(view.getElementsByTagName('script').length).toBe(0);
        expect(renderLongTermFailure({ ...error, stage: 'checkpoint', index: 1 }, doc, { language }).textContent).toContain('Checkpoint · 1');
        const stopped = renderLongTermFailure({ incomplete: true, reasonCode: 'VERIFICATION_TIMEOUT' }, doc, { language });
        expect(stopped.getAttribute('data-state')).toBe('warning');
        expect(stopped.textContent).toContain(de ? 'nicht abgeschlossen' : 'incomplete');
        expect(stopped.textContent).toContain('VERIFICATION_TIMEOUT');
        expect(renderLongTermFailure(new Error('Unexpected evidence archive head'), doc, { language }).textContent)
            .toContain(de ? 'lokal fixierten Stand' : 'pinned head');
    });
});

test('exposes a positive time bound independently of a policy mismatch and keeps unknown codes', () => {
    const view = renderLongTermReview({ ...assessment, firstProvenAt: 0, reproduced: false, policyMatches: false,
        preservation: 'preserved', signatures: [{ ...signature, path: '/s', role: 'unknown', reason: 'new-code',
            historicalStatus: 'unproven', authorization: 'unproven' }] }, doc,
    { localize: key => key === 'longTerm.reason.preserved' ? 'Protected' : key });
    expect(field(view, 'proof').textContent).toContain('1970-01-01T00:00:00.000Z');
    expect(field(view, 'continuity').textContent).toContain('Protected (preserved)');
    expect(field(view, 'signature').textContent).toContain('new-code');
    expect(field(view, 'replay').textContent).toContain('No');
    expect(field(view, 'policy').textContent).toContain('No');
    expect(field(view, 'report').textContent).toContain('Yes');
});

test('raw evidence remains collapsed until requested and is rendered exactly once as text', () => {
    const view = renderLongTermReview(assessment, doc);
    const item = field(view, 'signature') as HTMLDetailsElement;
    expect(item.getElementsByTagName('pre').length).toBe(0);
    item.open = true;
    const event = Object.assign(new Event('toggle'), { newState: 'open', oldState: 'closed', source: null });
    item.ontoggle?.(event);
    item.ontoggle?.(event);
    expect(item.getElementsByTagName('pre').length).toBe(1);
    expect(item.getElementsByTagName('pre').item(0)?.textContent).toBe(JSON.stringify(assessment.signatures[0], null, 2));
    expect(item.getElementsByTagName('img').length).toBe(0);
});

test('renders renewal order, holders, witnesses and individual algorithm decisions', () => {
    const protection = { holders: ['H'], witnesses: ['W'], protectedThrough: 1000, hashAlgorithm: 'sha384' as const, signatures: [] };
    const view = renderCheckpointHistory({ evaluatedAt: 1000, policyVersion: 'demo',
        checkpoints: [{ ...protection, checkpointId: 'cp' }],
        records: [{ ...protection, observedAt: 0, sequence: 0, recordDigest: 'record', fullRecordSHA512: 'sha512',
            signatures: [{ keyId: 'K', algorithm: 'ES256', signedAt: 0, publicKeyBytes: 32, result: 'EVIDENCE_KEY_TOO_SMALL' }] }] }, doc);
    expect(field(view, 'checkpoint').textContent).toContain('Holders H · Witnesses W');
    expect(field(view, 'renewal').textContent).toContain('0 · 1970-01-01T00:00:00.000Z');
    expect(field(view, 'renewal').textContent).toContain('ES256 · K · Key below minimum size');
});

test('requires archive coverage support and rejects an empty archive', () => {
    expect(supportsArchiveCoverage()).toBe(true);
    expect(() => inspectArchiveCoverage({})).toThrow();
});
