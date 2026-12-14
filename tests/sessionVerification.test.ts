import { describe, expect, test } from 'vitest';
import { DOMImplementation } from '@oozcitak/dom';
import { SessionVerificationResult, type IChargingSession, type IEVReconciliationVerificationResult } from '@open-charging-cloud/chargy-core';
import { renderSessionVerificationView, type SessionDimensions } from '../src/sessionVerificationView.js';
import { liveSessionStage } from '../src/livePOISession.js';
import { evidenceForSession, exportSessionPOIEvidence, readSessionPOIEvidence, replaceSessionPOIEvidence,
    sessionPOIContext } from '../src/sessionPOIData.js';
import { assertMeterProfile } from '../src/poiVerification.js';
import { renderMeterKeyProvenance } from '../src/meterKeyProvenance.js';
import { renderEVReconciliationView } from '../src/evVerificationViews.js';
import { renderEVBalanceView, renderReportEnergyBalances, type EVMetrologicalBalance } from '../src/evBalanceView.js';

const document = new DOMImplementation().createHTMLDocument('Session') as unknown as Document;
const dimensions: SessionDimensions = {
    verifierStatus: SessionVerificationResult.ValidSignature, format: 'recognized', signature: 'valid', signatureScope: 'readings',
    readings: { valid: 2, invalid: 0, notEvaluated: 0 },
    publicKey: 'used', keyTrust: 'not-evaluated', completeness: 'complete',
    timestampOrder: 'increasing', totalEnergyPlausibility: 'implausible', ev: 'not-evaluated',
    evReconciliation: { charge: 'not-evaluated', discharge: 'not-evaluated' }
};
function session(series: string[][], verdict?: SessionDimensions): IChargingSession {
    return { '@id': 'S', verificationResult: verdict && { dimensions: verdict, status: verdict.verifierStatus, certainty: 1 },
        measurements: series.map(row => ({ values: row.map(transaction => ({ transaction })) })) } as unknown as IChargingSession;
}
function fields(view: HTMLElement, attr: string): Record<string, string | null> {
    const result: Record<string, string | null> = {};
    for (const row of Array.from(view.getElementsByTagName('dd'))) {
        const key = row.getAttribute(attr);
        if (key !== null) result[key] = row.textContent;
    }
    return result;
}

describe('session verdicts and live boundaries', () => {
    test('11 kWh over the 10 kWh threshold does not make the two signatures invalid', () => {
        const view = renderSessionVerificationView(session([['B', 'E']], dimensions), document, { language: 'de' });
        expect(fields(view, 'data-dimension')).toMatchObject({
            signature: 'Gültig', validReadings: '2', keyTrust: 'Nicht geprüft', totalEnergyPlausibility: 'Unplausibel'
        });
        expect(renderSessionVerificationView({ '@id': 'old' }, document).textContent).toContain('No separate');
    });
    test('deduplicates original OCMF documents and ignores missing or malformed document references', () => {
        const input = session([['B', 'C', 'C', 'E']], dimensions);
        const documents = [{ raw: 'first' }, { raw: 'first' }, { raw: 7 }, { raw: 'last' }];
        input.measurements?.[0]?.values.forEach((value, i) => Object.assign(value, { ocmfDocument: documents[i] }));
        const view = renderSessionVerificationView(input, document, {
            localize: key => key === 'sessionVerification.heading' ? 'Check' : key
        });
        expect(view.getElementsByTagName('h4').item(0)?.textContent).toBe('Check');
        expect(fields(view, 'data-dimension').documents).toBe('2');
    });
    test('counts one OCMF document with two readings only once', () => {
        const reading = { timestamp: null, energy: null, status: null, errorCodes: [],
            ocmf: { documentSha256: 'digest', payloadSha256: null, signatureAlgorithm: 'ECDSA', ecPointSha256: null } };
        const view = renderSessionVerificationView({
            id: 'S', context: null, evseId: null, status: dimensions.verifierStatus, errorCodes: [], evFindingCodes: [],
            dimensions, measurements: [{ meterId: null, obis: null, direction: null, energyDelta: null, readings: [reading, reading] }]
        }, document);
        expect(fields(view, 'data-dimension')).toMatchObject({ documents: '1', validReadings: '2' });
    });
    test.each(['E', 'L', 'R', 'A', 'P'])('requires Core completeness even with a final %s on every series', stop => {
        const series = [['B', 'C', stop], ['B', stop]];
        expect(liveSessionStage(session(series))).toBe('charging');
        expect(liveSessionStage(session(series, dimensions))).toBe('complete');
        expect(liveSessionStage(session(series, { ...dimensions, completeness: 'incomplete' }))).toBe('charging');
    });
    test('a stop anywhere is insufficient and Core takes precedence', () => {
        expect(liveSessionStage(session([]))).toBe('waiting');
        expect(liveSessionStage(session([['B']]))).toBe('start');
        expect(liveSessionStage(session([['B', 'E', 'B']]))).toBe('charging');
        expect(liveSessionStage(session([['B', 'E'], ['B', 'C']]))).toBe('charging');
        expect(liveSessionStage(session([['B', 'E']], { ...dimensions, completeness: 'not-evaluated' }))).toBe('charging');
    });
});

describe('source and profile boundaries', () => {
    const evse = 'DE*POI*E1*1';
    const input = (archiveAudit: string) => ({ name: 'same.json', data: new TextEncoder().encode(JSON.stringify({
        poiEvidence: { '@context': sessionPOIContext, EVSEId: evse, sessionId: 'S', archiveAudit, sourceSha256: 'forged' }
    })) });
    test('colliding session IDs, names and foreign errors stay scoped to the original bytes', () => {
        const entries = readSessionPOIEvidence([input('a'), input('b'), { name: 'bad', data: new TextEncoder().encode('{"poiEvidence":{}}') }]);
        const [a, b, bad] = entries;
        if (!a || !b || !bad) throw new Error('Missing fixture');
        expect(a.sourceSha256).toMatch(/^[a-f0-9]{64}$/u);
        expect(a.sourceSha256).not.toBe(b.sourceSha256);
        expect(() => evidenceForSession(entries, evse, 'S', 1)).toThrow(/source/u);
        expect(evidenceForSession(entries, evse, 'S', 1, a.sourceSha256)?.archiveAudit).toBe('a');
        expect(() => evidenceForSession(entries, evse, 'S', 1, bad.sourceSha256)).toThrow(/Unsupported/u);
        expect(evidenceForSession(entries, evse, 'S', 1, 'other')).toBeUndefined();
        const replaced = replaceSessionPOIEvidence(entries, { ...a, archiveAudit: 'changed' }, 'S', 1);
        expect(evidenceForSession(replaced, evse, 'S', 1, b.sourceSha256)).toBe(b);
        expect(exportSessionPOIEvidence(a)).not.toHaveProperty('sourceSha256');
    });
    test('a profile pin cannot choose a matching subset of bindings', () => {
        const key = { algorithm: 'MLDSA44-Ed25519-SHA512' };
        expect(() => { assertMeterProfile([{ key }], key.algorithm); }).not.toThrow();
        expect(() => { assertMeterProfile([{ key }, { key: { algorithm: 'other' } }], key.algorithm); }).toThrow();
        expect(() => { assertMeterProfile([], key.algorithm); }).toThrow();
    });
    test('displays the full SPKI digest and never relabels a COSE thumbprint', () => {
        const digest = 'abc01234'.repeat(8);
        const rows = (sourceFormat: 'spki-der' | 'cose-key') => renderMeterKeyProvenance({
            meterSource: 'evse-meter', certificateTrust: 'none',
            key: { sourceFormat, canonicalId: digest, algorithm: 'MLDSA44-Ed25519-SHA512',
                certificateChain: [], certificateThumbprints: [] }
        }, key => key, 'en', document).map(row => row.textContent).join(' ');
        expect(rows('spki-der')).toContain('poiMeterKeySPKI: ' + digest);
        expect(rows('spki-der')).toContain('poiMeterKeyProfile: MLDSA44-Ed25519-SHA512');
        expect(rows('cose-key')).not.toContain('SPKI');
    });
    test('distinguishes the local decision window from certificate validity', () => {
        const rows = renderMeterKeyProvenance({
            meterSource: 'evse-meter', certificateTrust: 'none',
            key: { algorithm: 'P-384', sourceFormat: 'spki-der', certificateChain: [], certificateThumbprints: [] },
            evidence: { verifiedAt: 100, validUntil: 60100 }
        }, key => key, 'de', document);
        const text = rows.map(row => row.textContent).join(' ');
        expect(text).toContain('poiMeterKeyProfile: P-384');
        expect(text).toContain('poiMeterLocalAuthorization: ');
        expect(text).not.toContain('poiMeterCertificateValidity');
    });
});

const balance: EVMetrologicalBalance = {
    stationMeterId: null, vehicleMeterId: null, auxiliaryMeterId: null,
    interval: { begin: 't0', end: 't1' },
    calibration: { declared: true, verification: 'notEvaluated', dccHash: null, dccUrl: null },
    budget: { terms: [], varianceJoulesSquared: null, residual: '2 Wh', combinedStandardUncertainty: null, expandedUncertainty: null,
        decision: 'notEvaluated', reason: 'Missing uncertainty' }
};
describe('EV reconciliation and report v4', () => {
    test.each(['de', 'en'])('explains an unresolved balance in its own direction (%s)', language => {
        const view = renderEVReconciliationView({ status: 'warning', findings: [], charge: {
            direction: 'charge', difference: '0.1 kWh', declaredResidual: '0.000 kWh', independentOfEVSE: true,
            calibrated: true, verdict: 'unknown', declaredVerdict: 'withinTolerance', status: 'warning',
            findings: [
                { code: 'RECONCILIATION_STATION_UNCERTAINTY_UNSIGNED', severity: 'informational', details: 'Unsigned' },
                { code: 'RECONCILIATION_UNRESOLVED', severity: 'warning', details: 'Unsigned interval estimate: estimatedCableLoss' }
            ]
        } }, undefined, document, { language });
        const values = fields(view, 'data-field');
        expect(values).toMatchObject({ evRawDifference: '0.1 kWh', evDeclaredResidual: '0.000 kWh',
            evBalanceVerdict: language === 'de' ? 'Unbekannt' : 'Unknown' });
        expect(values).not.toHaveProperty('evResidual');
        expect(values).not.toHaveProperty('evUncertaintyBound');
        expect(view.textContent).toContain(language === 'de' ? 'Zählersignatur' : 'meter signature');
        expect(view.textContent).toContain(language === 'de' ? 'Energiebilanz' : 'energy balance');
        expect(view.textContent).toContain('[RECONCILIATION_UNRESOLVED] Unsigned interval estimate: estimatedCableLoss');
    });
    test('discharge, auxiliary consumption and losses retain independent raw, declared and calculated results', () => {
        const result: IEVReconciliationVerificationResult = {
            status: 'warning', findings: [], discharge: {
                direction: 'discharge', difference: '-5 Wh', evAuxiliaryEnergy: '1 Wh',
                residual: '2 Wh', declaredResidual: '7 Wh', uncertaintyBound: '1 Wh',
                verdict: 'deviation', declaredVerdict: 'withinTolerance', status: 'warning',
                independentOfEVSE: true, calibrated: false, findings: []
            }
        };
        const view = renderEVReconciliationView(result, undefined, document, { language: 'de' });
        expect(fields(view, 'data-field')).toMatchObject({ evRawDifference: '-5 Wh', evResidual: '2 Wh',
            evDeclaredResidual: '7 Wh', evAuxiliaryEnergy: '1 Wh', evUncertaintyBound: '1 Wh',
            evBalanceVerdict: 'Abweichung', evDeclaredVerdict: 'Innerhalb der Toleranz' });
    });
    test('no calculated residual is synthesized from a declared value or a raw charging delta', () => {
        const view = renderEVReconciliationView({ status: 'warning', findings: [], charge: {
            direction: 'charge', difference: '3 Wh', declaredResidual: '1 Wh', independentOfEVSE: true,
            calibrated: false, status: 'warning', findings: []
        } }, undefined, document);
        expect(fields(view, 'data-field')).not.toHaveProperty('evResidual');
    });
    test.each(['conforming', 'nonConforming', 'indeterminate', 'notEvaluated'] as const)('preserves %s without recalculation', decision => {
        const view = renderEVBalanceView({ ...balance, budget: { ...balance.budget, decision } }, document);
        expect(view.getAttribute('data-decision')).toBe(decision);
        expect(fields(view, 'data-field')).toMatchObject({ evBalanceStandard: 'Unavailable',
            evBalanceExpanded: 'Unavailable', evBalanceClaim: 'Yes', evBalanceCalibration: 'Not evaluated' });
    });
    test('selects policy and session together, including null direction and older reports', () => {
        const report = { policy: { energyBalance: { tolerance: '3 Wh', coverageFactor: '2' } },
            sessions: [{}, { energyBalances: { charge: balance, discharge: null } }] };
        expect(renderReportEnergyBalances(report, 0, document).childNodes.length).toBe(0);
        const view = renderReportEnergyBalances(report, 1, document);
        expect(view.childNodes.length).toBe(1);
        expect(fields(view, 'data-field')).toMatchObject({ evBalanceTolerance: '3 Wh', evBalanceFactor: '2' });
        expect(() => renderReportEnergyBalances(report, 2, document)).toThrow(RangeError);
    });
});
