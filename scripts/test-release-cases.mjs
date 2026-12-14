// The same assertions run on the extracted tarball in Node and in a real browser.
import { Chargy, OCPI, SessionVerificationResult, renderVerificationFailure, renderSessionVerificationView,
    supportsVerificationEvidence, VerificationReview, renderVerificationReview } from '@open-charging-cloud/chargy-gui';
import { parseJSON, check, leafHash, auditPath, rootFromAuditPath, merkleRootOfLeafHashes, toHex,
    hash, canonicalJSONBytes, Checkpoint, PriceStatement, verifyCheckpointPriceStatements,
    calculateChargingSessionCostFromJSON } from '@open-charging-cloud/chargy-gui/wwcp-poi';

function requireCase(condition, name) {
    if (!condition) throw new Error('Packed regression failed: ' + name);
}

export async function exerciseRelease(doc, source) {
    function failure(error, code) {
        for (const language of ['de', 'en']) {
            const body = doc.createElement('section');
            renderVerificationFailure(body, error, undefined, undefined, language);
            requireCase(body.getAttribute('data-state') === 'invalid' &&
                body.textContent.includes(language === 'de' ? 'Prüfung fehlgeschlagen' : 'Verification failed') &&
                body.getElementsByTagName('summary').item(0).textContent.includes(code), code + ' ' + language);
            requireCase(!body.getElementsByTagName('img').length, 'diagnostic injection');
        }
    }
    function refused(fn, code, pattern) {
        const result = check(fn);
        requireCase(!result.ok && pattern.test(result.error), code + ' ' + JSON.stringify(result));
        requireCase(result.reasonCode === code, 'unexpected failure code ' + result.reasonCode);
        failure(result, code);
    }
    failure({ reasonCode: 'INVALID_DATA', error: '<img src=x>' }, 'INVALID_DATA');
    for (const language of ['de', 'en']) {
        const panel = renderSessionVerificationView({}, doc, { language });
        requireCase(panel.textContent.includes(language === 'de' ? 'Keine getrennten' : 'No separate'), 'unavailable ' + language);
    }
    const leaves = [1, 2, 3].map(n => leafHash('sha256', Uint8Array.of(n)));
    const path = auditPath('sha256', leaves, 0);
    const recover = nodes => rootFromAuditPath('sha256', leaves[0], 0, leaves.length, nodes);
    const root = merkleRootOfLeafHashes('sha256', leaves);
    requireCase(toHex(recover(path)) === toHex(root), 'Merkle positive control');
    refused(() => recover(path.slice(1)), 'INVALID_DATA', /shorter/iu);
    refused(() => recover([...path, root]), 'INVALID_DATA', /longer/iu);
    requireCase(supportsVerificationEvidence(), 'Core report API');
    for (const json of ['{"x":0,"x":1}', '{"nested":{"x":0,"\\u0078":1}}'])
        refused(() => parseJSON(json), 'INVALID_JSON', /twice/iu);

    if (source === undefined) return;
    const data = parseJSON(source);
    const evidence = data.poiEvidence.priceEvidence;
    const raw = evidence.checkpoints[0].checkpoint;
    const cp = Checkpoint.parse(raw);
    const prices = evidence.priceStatements.map(item => PriceStatement.parse(item));
    verifyCheckpointPriceStatements(cp, prices);
    // Keep the correct price root and recompute the ID so network membership is the failing check.
    const foreign = { ...cp.identificationContent(), roamingNetworkId: 'other' };
    const wrong = Checkpoint.parse({ ...foreign, '@id': toHex(hash(cp.identificationHash, canonicalJSONBytes(foreign))),
        signatures: raw.signatures });
    refused(() => verifyCheckpointPriceStatements(wrong, prices), 'INVALID_DATA', /roaming network/iu);

    const from = '2026-01-01T00:00:00.000Z', until = '2026-01-01T01:00:00.000Z';
    const cost = fields => calculateChargingSessionCostFromJSON({
        tariff: { '@id': 'DE*GEF*T1', created: from, lastChange: from, currency: 'EUR', validFrom: from, validUntil: until,
            elements: [{ priceComponents: [{ type: 'ENERGY', price: 1, stepSize: 1, vat: 19 }] }], ...fields },
        periods: [{ startTimestamp: from, endTimestamp: until, energyKWh: 1 }]
    });
    requireCase(cost({}).currency === 'EUR', 'tariff valid');
    refused(() => cost({ validFrom: until }), 'INVALID_DATA', /before/iu);
    refused(() => cost({ validFrom: until, validUntil: from }), 'INVALID_DATA', /before/iu);
    refused(() => cost({ validUntil: 'invalid' }), 'INVALID_DATA', /validity/iu);

    const parse = end => new OCPI(new Chargy({}, ['en'])).tryToParseOCPIFormat({
        encoding_method: 'OCMF', public_key: data.publicKey,
        signed_values: [data.ocmfBegin, end].map(signed_data => ({ signed_data }))
    });
    const good = await parse(data.ocmfEnd);
    requireCase(good.chargingSessions?.length === 1 && good.status === SessionVerificationResult.ValidSignature, 'OCPI control');
    for (const mixed of [data.ocmfEnd.replace('METER-001', 'METER-002'), 'garbage']) {
        const invalid = await parse(mixed);
        requireCase(invalid.status === SessionVerificationResult.InvalidSessionFormat && !invalid.chargingSessions, 'mixed OCPI');
        failure(invalid, 'InvalidSessionFormat');
    }
    const review = await VerificationReview.create([{ name: 'price.chargy', data: new TextEncoder().encode(source) }]);
    const opened = VerificationReview.openPackage(review.exportFile('vep').data, { allowUnsigned: true });
    requireCase((await opened.replay({ trust: { allowUnsigned: true } })).reproduced, 'VEP replay');
    for (const language of ['de', 'en']) {
        const view = renderVerificationReview(opened, doc, { language });
        requireCase(view.textContent.includes(language === 'de' ? 'Entscheidungsprotokoll' : 'Decision log') &&
            view.textContent.includes(opened.decisionLog.reportSha256), 'report ' + language);
    }
}
