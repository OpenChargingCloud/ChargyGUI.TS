// Public, deterministic fixture keys only. Exercise the same package in Node and Chromium.
import { CoseAlgorithms, CoseCurves, CoseKey } from '@vanaheimr/cose';
import { Chargy, verifySessionEVData, collectDocumentPublicKeys, renderEVReconciliationView,
    VerificationReview, longTermKeyId, createTimeRoundRequest, signTimeRound, appendTimeRound,
    reviewLongTermArchive, renderLongTermReview, renderLongTermFailure, inspectArchiveCoverage,
    reviewTrustedArchive, renderArchiveCoverage, supportsArchiveCoverage } from '@open-charging-cloud/chargy-gui';
import { TrustAnchor, TrustContext, RoamingNetworkOperator, parseJSON, parseJSONObject }
    from '@open-charging-cloud/chargy-gui/wwcp-poi';

function expect(ok, label) {
    if (!ok) throw new Error('Long-term regression: ' + label);
}
function bilingual(doc, render, value, en, de) {
    for (const [language, pattern] of [['de', de], ['en', en]]) {
        const view = render(value, doc, { language });
        expect(view.textContent.includes(pattern), language + ' missing ' + pattern);
    }
}
async function refused(doc, operation, reason, en, de) {
    try { await operation(); }
    catch (error) {
        expect((error.reasonCode ?? error.message) === reason, String(error));
        bilingual(doc, renderLongTermFailure, error, en, de);
        return;
    }
    throw new Error('Expected refusal ' + reason);
}

export async function exerciseRelease(doc, { meter, ev, archive, evidence }) {
    const [producer, a, b] = [3, 4, 5].map(n => CoseKey.fromPrivateScalar(CoseCurves.P384,
        new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 }));
    const at = Date.UTC(2027, 0), cutoff = at + 90000;
    const trust = { trustedManifestSigner: producer.publicKey() };
    const create = async (name, data, verification = {}) => (await VerificationReview.create(
        [{ name, data: Uint8Array.from(data) }], { signing: { manifestKey: producer }, verification }, trust
    )).exportFile('vep').data;
    const stamp = (bytes, when, algorithm, targets = []) => {
        const request = createTimeRoundRequest(bytes, targets, algorithm);
        return appendTimeRound(bytes, request, [signTimeRound(request, when, 10, a), signTimeRound(request, when + 5, 10, b)]);
    };

    // Independent local pin for the upstream signed Alfen measurements.
    const keyId = 'a344aa95225aae69f62be169ce86ba146c2f181b84a5bbc3609ec095c76f9150';
    const binding = { profile: 'Alfen', role: 'meter', subject: '0a01445a470033008506', keyId,
        validFrom: 0, validUntil: Date.UTC(2030, 0) };
    const options = {
        trust, history: { bindings: [binding] }, evaluatedAt: Date.UTC(2029, 0),
        policy: { id: 'renewal-test', version: 1,
            algorithms: ['ES384', 'SHA-384', 'SHA-512', 'SHA-256', 'ECDSA-secp192r1-SHA256', 'ECDSA-secp256r1-SHA256']
                .map(algorithm => ({ algorithm, validFrom: 0, deprecatedFrom: null,
                    forbiddenFrom: algorithm === 'SHA-384' ? cutoff : null })),
            keys: [longTermKeyId(producer), longTermKeyId(a), longTermKeyId(b), keyId].map(keyId => ({
                keyId, validFrom: 0, validUntil: Date.UTC(2060, 0), revokedFrom: null, checkedThrough: Date.UTC(2050, 0) })) },
        timeAuthorities: [a.publicKey(), b.publicKey()],
        timeQuorum: { required: 2, maxUncertaintyMs: 2000, authorities: [a, b].map((k, i) => ({
            keyId: longTermKeyId(k), holder: 'TSA-' + i })) }
    };
    const original = await create('meter.alfen', meter);
    const first = stamp(original, at, 'SHA-384');
    // The later vote plus uncertainty extends the bound by 15 ms. The cutoff is exclusive.
    const timely = stamp(first, cutoff - 16, 'SHA-512');
    const good = (await reviewLongTermArchive(timely, options)).assessment;
    expect(good.preservation === 'preserved' && good.reproduced && good.signatures.length === 2 &&
        good.signatures.every(s => s.historicalStatus === 'supported'), 'authorized meter');
    const event = good.signatures[0].atEvent.at;
    const target = { kind: 'reading', session: 0, path: good.signatures[0].path, sha256: good.signatures[0].payloadSha256 };
    const bound = (await reviewLongTermArchive(stamp(original, at, 'SHA-512', [target]), options)).assessment;
    expect(bound.timeDecisions.some(d => d.ruleId === 'Time.Target' && d.result === 'supported'), 'time target');
    bilingual(doc, renderLongTermReview, bound, '/timeRounds/0/targets/0', '/timeRounds/0/targets/0');
    const swapped = stamp(original, at, 'SHA-512', [{ ...target, sha256: '0'.repeat(64) }]);
    await refused(doc, () => reviewLongTermArchive(swapped, options),
        'Unknown or substituted time target', 'Time target missing', 'Ziel des Zeitbelegs fehlt');
    for (const change of [{ subject: 'other' }, { validUntil: event }, { role: 'chargingStation' }]) {
        const result = await reviewLongTermArchive(timely, { ...options, history: { bindings: [{ ...binding, ...change }] } });
        const s = result.assessment.signatures[0];
        expect(result.assessment.reproduced && s.signature === 'validSignature' && s.authorization === 'unproven' &&
            s.reason === 'missing-binding', 'role must cover the event');
        bilingual(doc, renderLongTermReview, result.assessment, 'No matching role binding', 'Keine passende Rollenbindung');
    }
    const revoked = (await reviewLongTermArchive(timely, { ...options, policy: { ...options.policy,
        keys: options.policy.keys.map(k => k.keyId === keyId ? { ...k, revokedFrom: event } : k) } })).assessment;
    expect(revoked.signatures[0].historicalStatus === 'rejected' && revoked.reproduced, 'revocation at event');
    bilingual(doc, renderLongTermReview, revoked, 'invalid-history', 'invalid-history');

    const late = (await reviewLongTermArchive(stamp(first, cutoff - 15, 'SHA-512'), options)).assessment;
    expect(late.reproduced && late.preservation === 'broken' && late.firstProvenAt === null &&
        late.timeRounds[0].reason === 'PROTECTION_GAP' && late.timeRounds[1].reason === 'QUORUM_MET', 'late renewal');
    bilingual(doc, renderLongTermReview, late, 'Protection gap', 'Schutzlücke');
    const uncertain = (await reviewLongTermArchive(timely, { ...options,
        timeQuorum: { ...options.timeQuorum, maxUncertaintyMs: 9 } })).assessment;
    expect(uncertain.firstProvenAt === null && uncertain.timeRounds[0].reason === 'EXCESSIVE_UNCERTAINTY', 'uncertainty');
    bilingual(doc, renderLongTermReview, uncertain, 'Time uncertainty exceeds', 'Zeitunsicherheit überschreitet');
    const stale = (await reviewLongTermArchive(timely, { ...options, policy: { ...options.policy,
        keys: options.policy.keys.map(k => k.keyId === longTermKeyId(b) ? { ...k, checkedThrough: at } : k) } })).assessment;
    expect(stale.timeRounds.some(r => r.reason === 'INCOMPLETE_HISTORY') && stale.firstProvenAt === null, 'stale history');
    bilingual(doc, renderLongTermReview, stale, 'Incomplete time authority history', 'Historie der Zeitstellen unvollständig');
    await refused(doc, () => reviewLongTermArchive(first, { ...options, expectedArchiveSha512: good.archiveSha512 }),
        'Unexpected evidence archive head', 'pinned head', 'lokal fixierten Stand');

    // Trust these public fixture keys only within this test.
    const ctr = await new Chargy({}, ['en']).DetectAndConvertContentFormat([
        { name: 'ev.json', type: 'application/json', data: Uint8Array.from(ev) }
    ]);
    const reconciliation = verifySessionEVData(ctr.chargingSessions[0], ctr, {
        publicKeys: collectDocumentPublicKeys(ctr)
    }).reconciliationResult;
    const charge = reconciliation.charge;
    expect(charge.verdict === 'unknown' && charge.declaredVerdict === 'withinTolerance' &&
        charge.difference === '0.1 kWh' && charge.residual === undefined, 'unsigned EV balance inputs');
    const panel = renderEVReconciliationView(reconciliation, undefined, doc);
    expect(panel.textContent.includes('RECONCILIATION_STATION_UNCERTAINTY_UNSIGNED') &&
        panel.textContent.includes('estimatedCableLoss'), 'missing directional findings');

    const vehicle = JSON.parse(new TextDecoder().decode(Uint8Array.from(ev)));
    const evPublicKeys = [...vehicle.electricVehicles[0].publicKeys, ...vehicle.chargingStations[0].publicKeys]
        .map(k => ({ ...k, id: k['@id'] }));
    evPublicKeys[0].certificateRole = 'station';
    const verification = { evPublicKeys };
    const wrongRole = stamp(await create('ev.json', ev, verification), at, 'SHA-512');
    const rejected = (await reviewLongTermArchive(wrongRole, { ...options, verification })).assessment;
    expect(rejected.reproduced && rejected.signatures.some(s => s.signature === 'validSignature' &&
        s.authorization === 'rejected' && s.reason === 'role-rejected' && s.historicalStatus === 'rejected') &&
        rejected.signatures.some(s => s.reason === 'primary-rejected'), 'EV role and countersignature');
    bilingual(doc, renderLongTermReview, rejected, 'Signer not authorized', 'Signierer für diese Rolle nicht berechtigt');

    expect(supportsArchiveCoverage(), 'missing archive verifier');
    const anchor = TrustAnchor.fromJSON(parseJSON(evidence.trustAnchor));
    const operator = parseJSONObject(evidence.operator);
    const rno = RoamingNetworkOperator.parse(operator, anchor.id);
    const authority = TrustContext.create(anchor, rno.keyStatement, { trustedIdentityKeyIds: anchor.keys,
        otherIdentityKeys: rno.identityKeys, at: Date.parse('2026-10-20T12:20:00Z') });
    const segment = parseJSONObject(archive.segment);
    const checkpoints = archive.checkpoints.map(c => parseJSONObject(c));
    const line = checkpoints.map(checkpoint => ({ checkpoint, operator }));
    const trusted = reviewTrustedArchive(authority, segment, line);
    expect(trusted.uncoveredCommitIds.length === 0 && trusted.authorities.length === 2, 'trusted segment');
    const partial = inspectArchiveCoverage(segment, checkpoints.slice(0, 1));
    expect(partial.uncoveredCommitIds.length === 1, 'uncovered commit');
    bilingual(doc, renderArchiveCoverage, partial, 'Uncovered commits · 1', 'Nicht abgedeckte Commits · 1');
    await refused(doc, () => reviewTrustedArchive(authority, segment, line.slice(0, 1)),
        'ARCHIVE_COVERAGE_MISSING', 'do not cover every commit', 'decken nicht alle Commits ab');
    const missing = inspectArchiveCoverage(segment);
    const integrity = inspectArchiveCoverage(segment, checkpoints);
    for (const field of ['priceCoverage', 'statusCoverage']) {
        expect(missing[field].missingCheckpointIds.length === 1 && missing[field].integrityVerified === 0, field + ' missing');
        expect(integrity[field].integrityVerified === 1 && integrity[field].authorityVerified === 0, field + ' integrity only');
        expect(trusted[field].authorityVerified === 1, field + ' authority');
    }
    bilingual(doc, renderArchiveCoverage, missing, 'Missing checkpoints', 'Fehlende Checkpoints');
    bilingual(doc, renderArchiveCoverage, trusted, 'Checkpoint authority verified 1', 'Checkpoint-Berechtigung geprüft 1');
    const foreign = { ...segment, checkpointStatusStatements: segment.checkpointStatusStatements.map(batch =>
        ({ ...batch, checkpointId: 'f'.repeat(64) })) };
    await refused(doc, () => reviewTrustedArchive(authority, foreign, line),
        'CHECKPOINT_MISSING', 'Authenticated checkpoint missing', 'Authentifizierter Checkpoint fehlt');
}
