import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { calculateEnergyBalance } from '@open-charging-cloud/chargy-core';
import { measurementTraces } from '../src/measurementTrace.js';
import { VerificationReview } from '../src/verificationEvidence.js';
import { reportValueAt } from '../src/verificationReviewView.js';

const open = (file: string): VerificationReview =>
    VerificationReview.openReport(readFileSync('tests/fixtures/' + file, 'utf8'));

it.each([
    [1, 'ptb.json', '4e283c9ebe2e8a1e5c3cadf451ce38767557416cd9858c6e31f8c06000de4d08'],
    [2, 'historical.report.json', '479eab25a99ab86d623b941213533378a0540ab825bde814a67eff0b8031d498'],
    [3, 'historical.embedded.report.json', 'c4edaf9899a54091d0bc94fc70b16f9677f692671b9a10e3c029da97a7e0b1b7'],
    [4, 'ev.report.json', '1d459e629cbe1cbc0d17d4f12c651990610ed617bd7b9e621b90a106c4e34752'],
    [5, 'DCC/dc-overbilling-60kwh.v5.report.json', '4e27bf22b75cebb8eea159e95eacb98f3176cfb45c93b0daf068339e9e124fe3'],
    [6, 'DCC/dc-overbilling-60kwh.report.json', '357fe485bee1fc94b6624453ec740707c21fdeea93f188c6f5b9e593411b2260']
] as const)('preserves the archived v%i report digest, JSON, mCBOR and decision pointers', (version, file, digest) => {
    const review = open(file);
    expect(review.report['@context']).toMatch('/v' + String(version));
    expect(review.decisionLog.reportSha256).toBe(digest);
    const decode = new TextDecoder();
    const log = decode.decode(review.exportFile('decisions').data);
    for (const payload of [decode.decode(review.exportFile('report').data), review.exportFile('mcbor').data]) {
        expect(VerificationReview.openReport(payload, log).report).toEqual(review.report);
        expect(() => VerificationReview.openReport(payload, log.replace(digest, '0'.repeat(64)))).toThrow();
    }
    const traces = measurementTraces(review, 0);
    expect(traces.length).toBeGreaterThan(0);
    for (const trace of traces) {
        expect(trace.reportSha256).toBe(digest);
        expect(reportValueAt(review.report, trace.pointer)).toBe(trace.reading);
        expect(trace.decisions.some(d => d.ruleId === 'Reading.Verification')).toBe(true);
        if (version === 2 || version === 3) {
            expect(trace.keyAssociation).toBe('matched');
            expect(trace.keyDocument?.documentSha256).toBe(trace.reading.ocmf?.documentSha256);
            expect(trace.keyDocument?.sources[0]?.keyId).toBeTruthy();
            expect(reportValueAt(review.report, trace.keyPointer ?? '')).toBe(trace.keyDocument);
            expect(trace.decisions.filter(d => d.ruleId === 'OCMF.MeterKey.HistoricalBinding')).toHaveLength(1);
            if (version === 3) {
                expect(trace.proofPointers).toEqual(['/sessions/0/dimensions/proofChecks/0']);
                expect(trace.decisions.some(d => d.ruleId === 'MeterKey.InclusionProof')).toBe(true);
            } else expect(trace.proofPointers).toEqual([]);
        } else {
            expect(trace.keyDocument).toBeNull();
            expect(trace.keyAssociation).toBe('missing');
        }
        if (version >= 4) {
            expect(trace.balance?.budget.decision).toBe('notEvaluated');
            expect(trace.decisions.some(d => d.ruleId === 'Metrology.EnergyBalance')).toBe(true);
        } else expect(trace.balance).toBeNull();
        if (version >= 5) {
            expect(trace.dccBalance?.budget.decision).toBe('nonConforming');
            expect(trace.dccBalancePointer).toBe('/sessions/0/dccVerification/balances/charge');
            expect(reportValueAt(review.report, trace.dccBalancePointer ?? '')).toBe(trace.dccBalance);
        } else {
            expect(trace.dccBalance).toBeNull();
            expect(trace.dccBalancePointer).toBeNull();
        }
    }
    if (version === 1) {
        const original = readFileSync('tests/fixtures/ptb.mcbor');
        expect(VerificationReview.openReport(original, log).report).toEqual(review.report);
    }
});

it('does not associate a document with another meter or an ambiguous digest', () => {
    const text = readFileSync('tests/fixtures/historical.report.json', 'utf8');
    const review = open('historical.report.json');
    expect(() => measurementTraces(review, 1)).toThrow(RangeError);
    const mismatch = text.replace('"meterId":"CHARGY-POI-METER-001"', '"meterId":"different"');
    expect(() => VerificationReview.openReport(mismatch)).toThrow(/Meter identity mismatch/);
    const first = review.report.sessions[0]?.dimensions.keyEvidence?.documents[0];
    const second = review.report.sessions[0]?.dimensions.keyEvidence?.documents[1];
    if (!first || !second) throw new Error('Expected two signed documents');
    expect(() => VerificationReview.openReport(text.replace(second.documentSha256, first.documentSha256))).toThrow();
});

it('rejects older v4 claims for unsigned station uncertainty, loss estimates and auxiliary meters', () => {
    const report = structuredClone(open('ev.report.json').report);
    const balances = report.sessions[0]?.energyBalances;
    const charge = balances?.charge;
    const rule = report.policy.energyBalance;
    if (!charge || !rule) throw new Error('Missing reference balance');
    // Reference-meter example from ChargyCore MeasurementUncertainty.tests.ts.
    const terms = [
        { id: 'station.begin', sign: '-', energy: '3600000000 J', uncertainty: null },
        { id: 'station.end', sign: '+', energy: '3690000000 J', uncertainty: null },
        { id: 'vehicle.begin', sign: '+', energy: '172800000000 J', uncertainty: '360000 J',
            coverageFactor: '2', source: '(48000.000 ±0.100) kWh, k=2' },
        { id: 'vehicle.end', sign: '-', energy: '172889640000 J', uncertainty: '360000 J',
            coverageFactor: '2', source: '(48024.900 ±0.100) kWh, k=2' },
        { id: 'alignment', sign: '+', energy: '0 J', uncertainty: rule.alignmentUncertainty }
    ] as const;
    const budget = calculateEnergyBalance(terms, rule);
    balances.charge = { ...charge, budget };
    const accepted = VerificationReview.openReport(JSON.stringify(report));
    expect(measurementTraces(accepted, 0)[0]?.balance?.budget).toMatchObject({
        residual: '360000 J', decision: 'notEvaluated', reason: 'UNCERTAINTY_UNAVAILABLE'
    });
    balances.charge = { ...charge, budget: calculateEnergyBalance([
        { ...terms[0], uncertainty: '180000 J', source: '0.050 kWh' }, ...terms.slice(1)
    ], rule) };
    expect(() => VerificationReview.openReport(JSON.stringify(report))).toThrow(/station uncertainty/);
    balances.charge = { ...charge, budget: calculateEnergyBalance([...terms,
        { id: 'estimatedCableLoss', sign: '-', energy: '360000 J', uncertainty: '180000 J' }
    ], rule) };
    expect(() => VerificationReview.openReport(JSON.stringify(report))).toThrow(/register count/);
    balances.charge = { ...charge, budget, auxiliaryMeterId: 'auxiliary' };
    expect(() => VerificationReview.openReport(JSON.stringify(report))).toThrow(/register count/);
});
