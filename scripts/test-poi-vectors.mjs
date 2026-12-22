// Executed inside the packed consumer, using the external verifier's pinned test keys only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMImplementation } from '@oozcitak/dom';
import { CoseAlgorithms, CoseCurves, CoseKey } from '@vanaheimr/cose';
import { Chargy, MemoryPOIObservedHistory, POITrustService, createVerificationReport, createWWCPPOIEvidenceVerifier,
    evidenceForChargingSession, keyStatementURL, readSessionPOIEvidence, renderSessionVerificationView, sessionSourceDigest,
    EVSessionPanel, renderReportEnergyBalances, renderReportDCCVerification, collectDocumentPublicKeys,
    VerificationReview, supportsVerificationEvidence,
    renderVerificationReview, serializeVerificationReport, reportValueAt, measurementTraces,
    reviewLongTermArchive, renderLongTermReview, supportsLongTermReview, longTermKeyId, createTimeRoundRequest,
    renderLongTermFailure,
    appendTimeRound, signTimeRound, reviewCheckpointHistory, renderCheckpointHistory, supportsCheckpointHistory,
    trustAnchorStorageId, witnessPolicySnapshot } from '@open-charging-cloud/chargy-gui';
import { parseJSON, parseJSONObject, parseTrustedWitnesses, prettyJSON, TrustAnchor, WITNESS_PUBLICATION_POLICY_CONTEXT,
    TrustContext, POIPublicKey, RoamingNetworkOperator }
    from '@open-charging-cloud/chargy-gui/wwcp-poi';

const read = file => readFileSync(join(process.argv[2], file));
const vector = file => parseJSON(read(file).toString());
const { evaluatedAt, vectors } = JSON.parse(read('composite/manifest.json'));
const doc = new DOMImplementation().createHTMLDocument('Integration');
const raw = vector('session-price-ed.json');
const { bootstrap, priceEvidence, historicalEvidence } = raw.poiEvidence;
const policy = JSON.parse(read('composite/policy.json'));
const inputs = [];
for (const { file, canonicalId, algorithm } of vectors) {
    const data = read('composite/' + file);
    const report = async (input, keyAlgorithm, revocations = []) => {
        const { service } = fixture({ keyAlgorithm });
        const verifier = createWWCPPOIEvidenceVerifier(service.withMeterProfile(policy));
        const meterKeyTrust = { association: 'historical-attestation', evaluatedAt: Date.parse(evaluatedAt), verifiers: [verifier], revocations };
        return (await createVerificationReport([{ name: file, data: input }], { meterKeyTrust })).sessions[0];
    };
    const session = await report(data, algorithm);
    assert.equal(session.dimensions.signature, 'valid', algorithm);
    assert.equal(session.dimensions.keyTrust, 'verified', algorithm);
    assert.equal(session.dimensions.keyEvidence.documents[0].sources[0].spkiSha256, canonicalId);
    const revoked = await report(data, algorithm, [{ spkiSha256: canonicalId, effectiveAt: Date.parse('2026-06-01T10:30:00Z') }]);
    assert.equal(revoked.dimensions.signature, 'valid');
    assert.equal(revoked.dimensions.keyTrust, 'revoked');
    assert.match(renderSessionVerificationView(revoked, doc).textContent, /Revoked/);
    assert.notEqual((await report(data, 'different-profile')).dimensions.keyTrust, 'verified');
    for (const end of [false, true]) {
        const changed = JSON.parse(data);
        const parts = changed.ocmfBegin.split('|');
        const trailer = JSON.parse(parts[2]);
        const signature = Buffer.from(trailer.SD, 'base64');
        signature[end ? signature.length - 1 : 0] ^= 1;
        parts[2] = JSON.stringify({ ...trailer, SD: signature.toString('base64') });
        changed.ocmfBegin = parts.join('|');
        assert.notEqual((await report(Buffer.from(JSON.stringify(changed)), algorithm)).dimensions.signature, 'valid');
    }
    inputs.push({ name: file, data: new Uint8Array(data) });
}

// Two independent inputs share the same meter serial and EVSE. Keep their proof documents isolated.
const imported = inputs.slice(0, 2);
const core = new Chargy({}, ['en']);
const record = await core.DetectAndConvertContentFormat(imported);
assert.equal(record.chargingSessions.length, 2);
const entries = readSessionPOIEvidence(imported);
assert.equal(new Set(record.chargingSessions.map(sessionSourceDigest)).size, 2);
for (const session of record.chargingSessions) {
    const evidence = evidenceForChargingSession(entries, session, record.chargingSessions);
    assert.ok(evidence?.historicalEvidence);
    assert.equal(evidence.sourceSha256, sessionSourceDigest(session));
}

const witnesses = parseTrustedWitnesses(vector('history-witnesses.json'));
const request = { evseId: 'DE*POI*E1*1', meterSerialNumber: 'CHARGY-POI-METER-001',
    chargingStarted: Date.parse('2026-06-01T10:00:00Z'),
    startDocumentSHA256: createHash('sha256').update(raw.ocmfBegin).digest('hex') };
const meter = { evseId: request.evseId, meterSerialNumber: request.meterSerialNumber, keyFormat: 'spki-der',
    measurementTimes: [request.chargingStarted] };
const rotation = vector('chargy-fc513cd/POIHistory/key-rotation.chargy').poiEvidence;
const rotating = fixture();
const rotated = await rotating.service.verifyHistoricalMeterEvidence(rotating.id, rotation.historicalEvidence,
    { ...meter, measurementTimes: [...meter.measurementTimes, Date.parse('2026-06-01T10:30:00Z')] });
assert.equal(new Set(rotated.evidence.bindings.map(binding => binding.key.canonicalId)).size, 2);
const witnessPolicy = witnessPolicySnapshot(JSON.stringify({ '@context': WITNESS_PUBLICATION_POLICY_CONTEXT,
    requiredOrganizations: 2, witnesses: [] }));
function fixture(options = {}, transition = undefined) {
    let now = Date.parse(transition?.now ?? evaluatedAt);
    const qrCode = transition?.anchor ?? bootstrap.trustAnchor;
    const anchor = TrustAnchor.parse(qrCode);
    const id = trustAnchorStorageId(anchor);
    const record = { id, qrCode, trustedKeys: anchor.keys.map(key => ({ id: key })),
        downloadedData: { text: prettyJSON(transition?.operator ?? bootstrap.keyStatement),
            sourceURL: keyStatementURL(anchor.urls[0]), downloadedAt: new Date(now).toISOString(), origin: 'embedded' },
        transitions: transition ? [{ text: prettyJSON(transition.policy), acceptedAt: transition.now }] : [] };
    const history = new MemoryPOIObservedHistory();
    let revision = 'initial';
    const service = new POITrustService({ trustSnapshot: async () => ({ record, deleted: new Set() }) },
        [], () => now, history, { snapshot: async () => ({ ...witnessPolicy, revision }) }, options);
    return { id, service, history, advance: ms => { now += ms; }, replace: () => { revision = 'changed'; } };
}

for (const transition of [undefined, vector('trust-transitions.json')]) {
    const f = fixture({}, transition);
    const context = await f.service.resolveHistorical(f.id);
    f.advance(59999);
    context.verification.assertActive();
    f.advance(1);
    assert.throws(() => context.verification.assertActive(), { reasonCode: 'AUTHORIZATION_DEADLINE' });
    (await f.service.resolveHistorical(f.id)).verification.assertActive();
}
const missing = { ...priceEvidence };
delete missing.priceStatementProofs;
delete missing.checkpoints;
for (const priceCheckpoints of [{ requirePublication: true }, { requiredWitnesses: 1, witnesses }]) {
    const f = fixture({ priceCheckpoints });
    const diagnostic = await f.service.assessSessionPriceEvidence(f.id, missing, request);
    assert.equal(diagnostic.price.applicability, 'bound');
    assert.equal(diagnostic.price.checkpointPolicy.satisfied, false);
    assert.ok(diagnostic.price.reasonCodes.includes('CHECKPOINT_MISSING'));
    await assert.rejects(f.service.verifySessionPriceEvidence(f.id, missing, request), { reasonCode: 'CHECKPOINT_MISSING' });
    const noPrice = { ...missing, priceStatements: [] };
    const refused = await f.service.verifySessionPriceEvidence(f.id, noPrice, request);
    assert.deepEqual(refused.price.reasonCodes, ['PRICE_MISSING', 'CHECKPOINT_MISSING']);
    assert.equal(refused.price.checkpointPolicy.satisfied, false);
    assert.equal((await f.service.beginObservations(f.id)).observed.points.length, 0);
    const strict = await f.service.verifySessionPriceEvidence(f.id, priceEvidence, request);
    assert.equal(strict.price.checkpointPolicy.satisfied, true);
    assert.equal(strict.price.publication, 'valid');
    assert.equal(strict.price.publicationBeforeStart, 'not-proven');
}
const optional = fixture();
const price = (await optional.service.verifySessionPriceEvidence(optional.id, missing, request)).price;
assert.equal(price.publication, 'missing');
assert.equal(price.checkpointPolicy.satisfied, true);
const trace = [];
const bounded = fixture({ limits: { maxPriceStatements: 0 }, onTrace: (_, result) => trace.push(result) });
await assert.rejects(bounded.service.verifySessionPriceEvidence(bounded.id, priceEvidence, request), { incomplete: true });
assert.equal(trace[0].steps[0].result, 'incomplete');
assert.equal((await bounded.service.beginObservations(bounded.id)).observed.points.length, 0);
const changed = fixture({ onTrace: () => changed.replace() });
await assert.rejects(changed.service.verifySessionPriceEvidence(changed.id, priceEvidence, request), /authorization changed/);
assert.equal((await changed.service.beginObservations(changed.id)).observed.points.length, 0);
const aborted = new AbortController();
const stopped = fixture({ onTrace: () => aborted.abort() });
await assert.rejects(stopped.service.verifyHistoricalMeterEvidence(stopped.id, historicalEvidence, meter, aborted.signal),
    { name: 'AbortError' });
assert.equal((await stopped.service.beginObservations(stopped.id)).observed.points.length, 0);
if (process.argv[3]) {
    const sample = name => [{ name, data: readFileSync(join(process.argv[3], name)) }];
    const energy = await createVerificationReport(sample('POISession/completed-session-with-evse-proof.chargy'), {
        validationRules: { chargingSession: { totalEnergy: { rule: ['>', '10', 'kWh'], level: 'low' } } }
    });
    const summary = renderSessionVerificationView(energy.sessions[0], doc);
    assert.match(summary.textContent, /Valid/);
    assert.match(summary.textContent, /Implausible/);
    const energyBalance = { tolerance: '120 Wh', coverageFactor: '2', unlistedCorrelations: 'independent', alignmentUncertainty: '1 Wh' };
    const validationRules = { chargingSession: { energyBalance } };
    const evFile = 'CTR-EV/full-session-ctr-ev.json';
    const v4 = await createVerificationReport(sample(evFile), { validationRules });
    const view = renderReportEnergyBalances(v4, 0, doc);
    assert.match(view.textContent, /120 Wh/);
    assert.match(view.textContent, /Guard-band decision/);
    const ev = new Chargy({}, ['en'], validationRules);
    const importedEV = await ev.DetectAndConvertContentFormat(sample(evFile));
    const panel = doc.createElement('section');
    new EVSessionPanel(panel, { energyBalancePolicy: energyBalance }).render(importedEV.chargingSessions[0]);
    assert.match(panel.textContent, /Guard-band decision/);
    assert.match(panel.textContent, /120 Wh/);

    assert.equal(supportsVerificationEvidence(), true);
    const meterKeyTrust = JSON.parse(sample('VerificationReport/historical.key-policy.json')[0].data);
    const v2 = await createVerificationReport(sample('POISession/historical-session.chargy'), { meterKeyTrust });
    const v3 = await createVerificationReport([inputs[0]], {
        meterKeyTrust: { association: 'historical-attestation', evaluatedAt: Date.parse(evaluatedAt),
            verifiers: [createWWCPPOIEvidenceVerifier(policy)] }
    });
    const decode = file => new TextDecoder().decode(file.data);
    // Report v6: the PTB DCC scenario of Core's own fixtures, with the trust policy chosen here.
    const dcc = 'DCC/dc-overbilling-60kwh/';
    const dccInputs = ['session.json', 'station-meter-dcc.xml', 'ev-inlet-meter-dcc.xml'].map(name =>
        ({ name, type: name.endsWith('.xml') ? 'application/xml' : 'application/json', data: sample(dcc + name)[0].data }));
    const dccRules = { chargingSession: { energyBalance: { tolerance: '1.2 kWh', coverageFactor: '2', unlistedCorrelations: 'independent' } } };
    const dccKeys = collectDocumentPublicKeys(JSON.parse(dccInputs[0].data));
    const v6 = await createVerificationReport(dccInputs, {
        validationRules: dccRules, evPublicKeys: dccKeys,
        dccTrust: JSON.parse(sample(dcc + 'dcc-trust-policy.json')[0].data)
    });
    assert.match(v6.policy.dccTrustSha256, /^[0-9a-f]{64}$/u);
    assert.equal(v6.sessions[0].dccVerification.balances.charge.budget.decision, 'nonConforming');
    const dccView = renderReportDCCVerification(v6, 0, doc, { language: 'de' });
    assert.match(dccView.textContent, /Digitale Kalibrierscheine/);
    assert.match(dccView.textContent, /Hybrid Post-Quanten und klassisch/);
    assert.match(dccView.textContent, /Nicht konform/);
    assert.match(dccView.textContent, /Durch ein vertrauenswürdiges Labor authentisiert/);
    assert.equal(renderReportDCCVerification(v4, 0, doc).childNodes.length, 0);
    // Without laboratory keys Core 0.27 still checks the certificates and says their contents are unauthenticated.
    const untrusted = await createVerificationReport(dccInputs, { validationRules: dccRules, evPublicKeys: dccKeys });
    assert.equal(untrusted.sessions[0].dccVerification.status, 'not-evaluated');
    const untrustedView = renderReportDCCVerification(untrusted, 0, doc, { language: 'de' });
    assert.match(untrustedView.textContent, /Keine Laborschlüssel hinterlegt/);
    assert.match(untrustedView.textContent, /nicht authentisiert und begründen kein Kalibriervertrauen/);
    for (const [report, version] of [[energy, 1], [v2, 2], [v3, 3], [v4, 4], [v6, 6]]) {
        assert.ok(report['@context'].endsWith('/v' + version));
        const review = VerificationReview.openReport(serializeVerificationReport(report));
        const traces = measurementTraces(review, 0);
        assert.ok(traces.length);
        for (const trace of traces) {
            assert.equal(reportValueAt(review.report, trace.pointer), trace.reading);
            assert.equal(trace.reportSha256, review.decisionLog.reportSha256);
            if (version === 2 || version === 3) {
                assert.equal(trace.keyAssociation, 'matched');
                assert.equal(trace.keyDocument.documentSha256, trace.reading.ocmf.documentSha256);
            }
            if (version === 4) assert.equal(trace.balance, review.report.sessions[0].energyBalances.charge);
            if (version === 6) {
                assert.equal(trace.dccBalance, review.report.sessions[0].dccVerification.balances.charge);
                assert.equal(trace.dccBalancePointer, '/sessions/0/dccVerification/balances/charge');
                assert.ok(trace.decisions.some(d => d.ruleId === 'Metrology.EnergyBalance'
                    && d.evidence.includes('/policy/dccTrustSha256')));
            } else assert.equal(trace.dccBalance, null);
        }
        const json = decode(review.exportFile('report'));
        const log = decode(review.exportFile('decisions'));
        assert.equal(json, serializeVerificationReport(report));
        assert.equal(VerificationReview.openReport(review.exportFile('mcbor').data, log).decisionLog.reportSha256,
            review.decisionLog.reportSha256);
        assert.throws(() => VerificationReview.openReport(json, log.replace(review.decisionLog.reportSha256, '0'.repeat(64))));
        assert.throws(() => review.exportFile('vep'));
        const root = renderVerificationReview(review, doc, { language: 'de' });
        assert.ok(root.textContent.includes(report.policySha256));
        const rule = review.decisionLog.decisions[0];
        assert.ok(root.textContent.includes(rule.ruleId));
        for (const decision of review.decisionLog.decisions)
            for (const pointer of decision.evidence) assert.notEqual(reportValueAt(report, pointer), undefined);
        const filter = root.getElementsByTagName('input').item(0);
        filter.value = 'no-such-rule';
        filter.oninput();
        assert.ok(!root.textContent.includes(rule.ruleId));
        filter.value = rule.ruleId;
        filter.oninput();
        assert.ok(root.textContent.includes(rule.ruleId));
    }

    const originals = inputs.slice(0, 2);
    const review = await VerificationReview.create(originals);
    const archive = review.exportFile('vep').data;
    assert.throws(() => VerificationReview.openPackage(archive));
    const trust = { allowUnsigned: true };
    const opened = VerificationReview.openPackage(archive, trust);
    assert.deepEqual(opened.report.inputs.map(input => input.sha256),
        originals.map(input => createHash('sha256').update(input.data).digest('hex')));
    for (const payload of [originals[0].data, review.exportFile('report').data]) {
        const offset = Buffer.from(archive).indexOf(payload);
        assert.ok(offset > 0);
        const corrupted = archive.slice();
        corrupted[offset] ^= 1;
        assert.throws(() => VerificationReview.openPackage(corrupted, trust));
    }
    archive.fill(0);
    assert.deepEqual(opened.exportFile('vep').data, review.exportFile('vep').data);
    assert.equal((await opened.replay({ trust })).reproduced, true);
    await assert.rejects(opened.replay({ trust, approvedPolicySha256: '0'.repeat(64) }));
    const changedRules = await opened.replay({ trust, verification: { validationRules } });
    assert.equal(changedRules.policyMatches, false);
    assert.equal(changedRules.reproduced, false);
    let exported;
    const actions = renderVerificationReview(opened, doc, { onExport: file => { exported = file; },
        replayOptions: () => ({ trust }) });
    const buttons = Array.from(actions.getElementsByTagName('button'));
    assert.equal(exported, undefined);
    buttons.find(button => button.getAttribute('data-action') === 'vep').onclick();
    assert.deepEqual(exported.data, review.exportFile('vep').data);
    const replay = buttons.find(button => button.getAttribute('data-action') === 'replay');
    replay.onclick();
    for (let n = 0; replay.disabled && n < 100; n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(actions.textContent, /Reproduced/);
    console.log('Verified reports v1–v4 and v6 (v6 with PTB DCC), decision references, JSON/mCBOR and VEP replay');

    assert.equal(supportsLongTermReview(), true);
    const [producer, a, b] = [3, 4, 5].map(n => CoseKey.fromPrivateScalar(CoseCurves.P384,
        new Uint8Array(48).fill(n), { algorithm: CoseAlgorithms.ES384 }));
    const trusted = { trustedManifestSigner: producer.publicKey() };
    const verification = { meterKeyTrust };
    const signed = await VerificationReview.create(sample('POISession/historical-session.chargy'),
        { signing: { manifestKey: producer }, verification }, trusted);
    const vep = signed.exportFile('vep').data;
    const at = Date.UTC(2027, 0);
    const request = createTimeRoundRequest(vep, [], 'SHA-384');
    const options = {
        verification, trust: trusted, history: { bindings: [] }, evaluatedAt: Date.UTC(2029, 0),
        policy: { id: 'gui-test', version: 1,
            algorithms: ['ES384', 'SHA-384', 'SHA-512', 'SHA-256'].map(algorithm => ({
                algorithm, validFrom: 0, deprecatedFrom: null, forbiddenFrom: null })),
            keys: [producer, a, b].map(k => ({ keyId: longTermKeyId(k), validFrom: 0, validUntil: Date.UTC(2060, 0),
                revokedFrom: null, checkedThrough: Date.UTC(2050, 0) })) },
        timeAuthorities: [a.publicKey(), b.publicKey()],
        timeQuorum: { required: 2, maxUncertaintyMs: 2000, authorities: [a, b].map((k, i) => ({
            keyId: longTermKeyId(k), holder: 'TSA-' + i })) }
    };
    const votes = [signTimeRound(request, at, 10, a), signTimeRound(request, at + 5, 10, b)];
    for (const n of [1, 2]) {
        const vepl = appendTimeRound(vep, request, votes.slice(0, n));
        const result = await reviewLongTermArchive(vepl, options);
        assert.deepEqual(result.originalPackage(), vep);
        const report = result.assessment;
        assert.equal(report.reproduced, true);
        assert.equal(report.firstProvenAt, n === 2 ? at + 15 : null);
        const text = renderLongTermReview(report, doc, { language: 'de' }).textContent;
        assert.ok(text.includes(n === 2 ? 'QUORUM_MET' : 'INSUFFICIENT_HOLDERS'));
        assert.ok(text.includes('±10 ms'));
        assert.ok(text.includes('Replay reproduziert · Ja'));
        await assert.rejects(reviewLongTermArchive(vepl, { ...options, expectedArchiveSha512: '0'.repeat(128) }));
    }
}
// Independent simulated observations from the upstream long-term example, never taken from submitted records.
{
    assert.equal(supportsCheckpointHistory(), true);
    const v = JSON.parse(read('poi-lifecycle.json')).evidenceRecords.find(r => r.id === 'lifecycle-evidence-renewal-sha384-to-sha512');
    const anchor = TrustAnchor.fromJSON(parseJSON(v.trustAnchor));
    const operator = parseJSONObject(v.operator);
    const rno = RoamingNetworkOperator.parse(operator, anchor.id);
    const authority = TrustContext.create(anchor, rno.keyStatement, {
        trustedIdentityKeyIds: anchor.keys, otherIdentityKeys: rno.identityKeys, at: Date.parse('2026-10-20T12:20:00Z')
    });
    const targets = v.checkpoints.map(text => ({ checkpoint: parseJSONObject(text), operator }));
    const chain = [v.previousRecord, v.record].map(text => ({ record: parseJSONObject(text), operator }));
    const receipts = [
        { observedAt: Date.parse('2026-10-20T12:13:00Z'),
            fullRecordSHA512: '74b549cbe4bdeb138e9ce5def5b49e72de9ac6c99899e91afb6bc441fcff6b7fe94d6ceaa71c5adf44ab343f7c6d3dd27311f8593ce0ea1b1c7aa8030d83820b' },
        { observedAt: Date.parse('2026-10-20T12:15:00Z'),
            fullRecordSHA512: 'ee6c3ff58bae328f7eb5afc28eb386df5d8525207f83b506d94a1159733c208f97c1f9e0c67f57ae3cec11644e82db9001cb9bfdc7e26facd1e7e8e082863451' }
    ];
    const lifetime = { from: Date.UTC(2026, 0), until: Date.UTC(2027, 0), renewBefore: Date.UTC(2028, 0) };
    const local = {
        version: 'gui-test', hashes: { sha256: lifetime, sha512: lifetime,
            sha384: { ...lifetime, until: Date.parse('2026-10-20T12:14:00Z'), renewBefore: Date.parse('2026-10-20T12:16:00Z') } },
        signatures: { Ed25519: { ...lifetime, minPublicKeyBytes: 32 }, ES256: { ...lifetime, minPublicKeyBytes: 65 },
            'ML-DSA-65': { ...lifetime, minPublicKeyBytes: 1952 }, 'ML-DSA-87': { ...lifetime, minPublicKeyBytes: 2592 } },
        recordAlgorithms: ['ML-DSA-65', 'ML-DSA-87'],
        witnesses: v.witnesses.map(w => ({ witness: w.witness, key: POIPublicKey.parse(parseJSON(w.key)) }))
    };
    const history = reviewCheckpointHistory(authority, targets, chain, receipts, local);
    assert.deepEqual(history.records.map(r => r.hashAlgorithm), ['sha384', 'sha512']);
    assert.match(renderCheckpointHistory(history, doc).textContent, /WITNESS-1/);
    const failure = (reasonCode, index, en, de) => error => {
        assert.equal(error.reasonCode, reasonCode);
        assert.equal(error.stage, 'record');
        assert.equal(error.index, index);
        for (const [language, label] of [['de', de], ['en', en]]) {
            const view = renderLongTermFailure(error, doc, { language });
            assert.equal(view.getAttribute('data-reason'), reasonCode);
            assert.ok(view.textContent.includes(label));
            assert.ok(view.textContent.includes((language === 'de' ? 'Beleg' : 'Record') + ' · ' + index));
        }
        return true;
    };
    assert.throws(() => reviewCheckpointHistory(authority, targets, chain.slice(0, 1), receipts.slice(0, 1), local),
        failure('EVIDENCE_RENEWAL_OVERDUE', 0, 'Renewal deadline missed', 'Erneuerungsfrist überschritten'));
    assert.throws(() => reviewCheckpointHistory(authority, targets, chain.slice(1), receipts.slice(1), local),
        failure('EVIDENCE_CHAIN_INVALID', 0, 'Incomplete or invalid renewal chain', 'Erneuerungskette unvollständig'));
    const changed = [receipts[0], { ...receipts[1], fullRecordSHA512: '0'.repeat(128) }];
    assert.throws(() => reviewCheckpointHistory(authority, targets, chain, changed, local),
        failure('EVIDENCE_OBSERVATION_INVALID', 1, 'Independent observation', 'Unabhängige Beobachtung'));
    assert.throws(() => reviewCheckpointHistory(authority, targets, chain, receipts, { ...local, requiredWitnesses: 1 }),
        { reasonCode: 'WITNESS_QUORUM_NOT_REACHED' });
    console.log('Verified long-term time quorum, embedded original, replay and checkpoint renewal');
}
console.log('Verified composite profiles, rotation, revocation, sources, clocks, prices, traces and interruption');
