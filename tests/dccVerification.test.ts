import { readFileSync } from 'node:fs';
import { DOMImplementation } from '@oozcitak/dom';
import { DCCSignatureAlgorithm } from '@vanaheimr/dcc';
import { describe, expect, test } from 'vitest';
import {
    collectDocumentPublicKeys,
    createVerificationReport,
    dccFindingCodes,
    declaredDCCDigest,
    declaredDCCs,
    EVSessionPanel,
    renderDCCVerificationView,
    renderReportDCCVerification,
    renderUnverifiedDCCNotice,
    renderVerificationReview,
    reportDeclaredDCCs,
    serializeVerificationReport,
    VerificationReview,
    type IChargeTransparencyRecord,
    type IDCCSessionDetailSummary,
    type IDCCVerificationResult,
    type IEVSessionVerificationResult,
    type IMetrologicalBalance,
    type ISessionDCCVerificationResult
} from '../src/index.js';

const doc = new DOMImplementation().createHTMLDocument('DCC') as unknown as Document;

function fields(view: Element): Record<string, string | null> {
    const out: Record<string, string | null> = {};
    for (const dd of Array.from(view.getElementsByTagName('dd'))) {
        const key = dd.getAttribute('data-field');
        if (key !== null) out[key] = dd.textContent;
    }
    return out;
}

function byClass(root: Element, name: string): Element[] {
    return Array.from(root.getElementsByTagName('*'))
        .filter(element => (element.getAttribute('class') ?? '').split(' ').includes(name));
}

describe('Declared but unchecked calibration certificates (check switched off, or a report up to v5)', () => {

    const hex = 'C'.repeat(64);
    const balance = (vehicleMeterId: string, dccHash: string | null, dccUrl: string | null): IMetrologicalBalance => ({
        stationMeterId: 'ST-1', vehicleMeterId, auxiliaryMeterId: null, interval: { begin: 't0', end: 't1' },
        calibration: { declared: true, verification: 'notEvaluated', dccHash, dccUrl },
        budget: { terms: [], varianceJoulesSquared: null, residual: null, combinedStandardUncertainty: null,
            expandedUncertainty: null, decision: 'notEvaluated', reason: 'BALANCE_UNAVAILABLE' }
    });
    const series = (energyMeterId: string, dcc: { dccHash?: string; dccUrl?: string }) => ({
        energyMeterId, name: 'EV_ENERGY_CHARGED', measuringPoint: 'inlet' as const, direction: 'charge' as const,
        independentOfEVSE: true, meterResolved: true, status: 'valid' as const, sampleCount: 2,
        valueResults: [], findings: [], ...dcc
    });
    const unchecked: IEVSessionVerificationResult = {
        status: 'warning', clockComparisonResults: [], findings: [],
        evMeasurementResults: [
            series('EV-1', { dccHash: 'sha256:' + hex, dccUrl: 'https://dcc.example/<img src=x onerror=alert(1)>.xml' }),
            series('EV-1', { dccHash: 'sha256:' + hex }),
            series('EV-3', {})
        ],
        reconciliationResult: { status: 'warning', findings: [], charge: {
            direction: 'charge', independentOfEVSE: true, calibrated: true, status: 'warning', findings: [],
            metrology: balance('EV-2', 'not-a-digest', null)
        } }
    };

    test('collects each declared vehicle certificate once and normalizes only well-formed digests', () => {
        expect(declaredDCCs(unchecked)).toEqual([
            { role: 'vehicle', meterId: 'EV-1', dccHash: 'sha256:' + hex, dccUrl: 'https://dcc.example/<img src=x onerror=alert(1)>.xml' },
            { role: 'vehicle', meterId: 'EV-2', dccHash: 'not-a-digest', dccUrl: null }
        ]);
        expect(declaredDCCDigest(hex)).toBe('SHA-256:' + hex.toLowerCase());
        expect(declaredDCCDigest('sha256:' + hex)).toBe('SHA-256:' + hex.toLowerCase());
        expect(declaredDCCDigest('not-a-digest')).toBe('not-a-digest');
    });

    test.each(['de', 'en'] as const)('the EV panel names them as unchecked instead of staying silent (%s)', language => {
        const de = language === 'de';
        const root = doc.createElement('div');
        new EVSessionPanel(root, { language }).render({ '@id': 'urn:session:declared' }, unchecked);
        const [notice] = byClass(root, 'dccUnverified');
        if (!notice) throw new Error('Missing notice for declared certificates');
        expect(notice.getAttribute('data-state')).toBe('not-evaluated');
        expect(byClass(notice, 'dccMeterCard').map(card => card.getAttribute('data-trusted'))).toEqual(['false', 'false']);
        const text = notice.textContent;
        expect(text).toContain(de ? 'Nicht geprüft' : 'Not evaluated');
        expect(text).toContain(de ? 'war keine Prüfung von Kalibrierscheinen angefordert' : 'No check of calibration certificates was requested');
        expect(text).toContain(de ? 'nicht authentifiziert' : 'not authenticated');
        expect(text).toContain('SHA-256:' + hex.toLowerCase());
        expect(text).toContain('not-a-digest');
        // The address is shown as text, once, and never becomes a link or markup.
        expect(text).toContain('https://dcc.example/<img src=x onerror=alert(1)>.xml');
        expect(root.getElementsByTagName('a').length).toBe(0);
        expect(root.getElementsByTagName('img').length).toBe(0);
        expect(text.split(de ? 'Die Adresse allein belegt nichts' : 'The address alone proves nothing').length).toBe(2);
        // The balance view words the declared certificate in the view's language as well.
        const balanceFields = fields(byClass(root, 'evBalance')[0] ?? root);
        expect(balanceFields.evBalanceDccHash).toBe('not-a-digest');
        expect(root.textContent).toContain(de ? 'Angegebener Kalibrierschein (DCC)' : 'Declared calibration certificate (DCC)');
        expect(root.textContent).not.toContain('DCC Hash');
    });

    test('stays silent without a declared certificate, and a checked result replaces the notice', () => {
        const root = doc.createElement('div');
        const panel = new EVSessionPanel(root);
        panel.render({ '@id': 'urn:session:plain-ev' }, { ...unchecked, evMeasurementResults: [], reconciliationResult: undefined });
        expect(byClass(root, 'dccVerification')).toHaveLength(0);
        const checked: ISessionDCCVerificationResult = { status: 'not-evaluated', declaredMeters: [], stationMeters: {}, evMeters: {}, findings: [] };
        panel.render({ '@id': 'urn:session:checked' }, { ...unchecked, dccVerification: checked });
        expect(byClass(root, 'dccUnverified')).toHaveLength(0);
        expect(byClass(root, 'dccVerification')).toHaveLength(1);
    });

    test('with its record the panel also names a station meter certificate, as Core collects it', () => {
        const record = JSON.parse(readFileSync('tests/fixtures/DCC/dc-overbilling-60kwh/session.json', 'utf8')) as IChargeTransparencyRecord;
        const [first] = record.chargingSessions ?? [];
        if (!first) throw new Error('Missing session');
        const root = doc.createElement('div');
        // dccTrust: null switches the check off, so Core returns no DCC result for the session.
        new EVSessionPanel(root, { language: 'en' }).render({ ...first, ctr: record },
            { ...unchecked, evMeasurementResults: [], reconciliationResult: undefined });
        const [notice] = byClass(root, 'dccUnverified');
        if (!notice) throw new Error('Missing notice for declared certificates');
        expect(byClass(notice, 'dccMeterCard').map(card => card.getAttribute('data-role'))).toEqual(['station', 'vehicle']);
        expect(notice.textContent).toContain('Station meter · DE-PTB-DC-2026-8801');
        expect(notice.textContent).toContain('SHA-256:7d562116c64db2821aba03ad2e38dcd8ef889fa1a573ca524457ec46d09d3dbb');
        // A certificate the record embeds is named as such, even without digest or address.
        const inline = renderUnverifiedDCCNotice([{ role: 'station', meterId: 'ST-9', dccHash: null, dccUrl: null, hasInlineXml: true }], doc);
        expect(inline.textContent).toContain('The record embeds the certificate itself.');
        expect(inline.getElementsByTagName('dd').length).toBe(0);
    });

    test('a stored report without a DCC block names the declared certificate of its balance', () => {
        const report = structuredClone(VerificationReview.openReport(readFileSync('tests/fixtures/ev.report.json', 'utf8')).report);
        const charge = report.sessions[0]?.energyBalances?.charge;
        if (!charge) throw new Error('Missing reference balance');
        Object.assign(charge, { calibration: { ...charge.calibration, dccHash: 'sha256:' + hex.toLowerCase(), dccUrl: 'https://dcc.example/ev.xml' } });
        const review = VerificationReview.openReport(JSON.stringify(report));
        expect(reportDeclaredDCCs(review.report.sessions[0] ?? {})).toHaveLength(1);
        const root = renderVerificationReview(review, doc, { language: 'de' });
        const [notice] = byClass(root, 'dccUnverified');
        if (!notice) throw new Error('Missing notice in the report view');
        expect(notice.textContent).toContain('Fahrzeugzähler · urn:meter:ev:fixture:1');
        expect(notice.textContent).toContain('https://dcc.example/ev.xml');
        // A report with a checked DCC block never shows the notice.
        const v6 = VerificationReview.openReport(readFileSync('tests/fixtures/DCC/dc-overbilling-60kwh.report.json', 'utf8'));
        expect(byClass(renderVerificationReview(v6, doc), 'dccUnverified')).toHaveLength(0);
        // And the unchanged v4 fixture declares nothing, so it shows no DCC section at all.
        const plain = VerificationReview.openReport(readFileSync('tests/fixtures/ev.report.json', 'utf8'));
        expect(byClass(renderVerificationReview(plain, doc), 'dccVerification')).toHaveLength(0);
    });

});

describe('PTB Digital Calibration Certificates (DCC v3.4.0) and VerificationReport v6', () => {

    test.each(['en', 'de-DE'] as const)('renders archived v6 DCC report metadata, meters, balance and reading traces (%s)', language => {
        const de = language === 'de-DE';
        const review = VerificationReview.openReport(readFileSync('tests/fixtures/DCC/dc-overbilling-60kwh.report.json', 'utf8'));
        const root = renderVerificationReview(review, doc, { language });

        expect(root.getElementsByTagName('h3').item(0)?.textContent).toBe(
            (de ? 'Prüfbericht' : 'Verification report') + ' · v6'
        );

        // Algorithm name belongs in the digest value, never in a <dt> label.
        for (const dt of Array.from(root.getElementsByTagName('dt')))
            expect(dt.textContent).not.toMatch(/SHA-\d/u);

        const text = root.textContent;
        expect(text).toContain('SHA-256:' + (review.report.policy.dccTrustSha256 ?? 'missing'));
        expect(text).toContain(de ? 'DCC-Vertrauensrichtlinie' : 'DCC trust policy');
        expect(text).toContain(de ? 'Digitale Kalibrierscheine (PTB DCC)' : 'Digital Calibration Certificates (PTB DCC)');
        expect(text).toContain('DE-DAKKS-DC-2026-8801');
        expect(text).toContain('DAkkS Accredited DC Metrology Lab · D-K-15090-01-00');
        expect(text).toContain(de ? 'Hybrid Post-Quanten und klassisch' : 'Hybrid post-quantum and classical');
        expect(text).toContain('DE-PTB-EVREF-2026-4401');
        expect(text).toContain(de ? 'Nur klassische Signatur' : 'Classical signature only');
        expect(text).toContain('SHA-256:7d562116c64db2821aba03ad2e38dcd8ef889fa1a573ca524457ec46d09d3dbb');
        expect(text).toContain(de ? 'Nicht konform' : 'Non-conforming');
        expect(text).toContain('OUTSIDE_TOLERANCE');
        expect(text).toContain('1.2 kWh');
        expect(text).toContain('DCC_BALANCE_NON_CONFORMING');

        // v6 records the five answers of each certificate; both are signed by a trusted laboratory.
        const cards = byClass(root, 'dccMeterCard');
        expect(cards.map(card => card.getAttribute('data-content-basis'))).toEqual(['authenticated', 'authenticated']);
        expect(fields(cards[0] ?? root)).toMatchObject(de
            ? { binding: 'Entspricht dem angegebenen Digest', schema: 'Gültig', signature: 'Unversehrt',
                signer: 'Vertrauenswürdiger Laborschlüssel', contentBasis: 'Durch ein vertrauenswürdiges Labor authentisiert' }
            : { binding: 'Matches the declared digest', schema: 'Valid', signature: 'Intact',
                signer: 'Trusted laboratory key', contentBasis: 'Authenticated by a trusted laboratory' });
        expect(byClass(root, 'dccUnauthenticatedNotice')).toHaveLength(0);
        // And what the record declared, listed apart from the checked results.
        const [declared] = byClass(root, 'dccDeclaredMeters');
        if (!declared) throw new Error('Missing declared certificates');
        expect(Array.from(declared.getElementsByTagName('li')).map(li => li.getAttribute('data-meter')))
            .toEqual(['DE-PTB-DC-2026-8801', 'EV-INLET-REF-4401']);
        expect(declared.textContent).toContain('SHA-256:7d562116c64db2821aba03ad2e38dcd8ef889fa1a573ca524457ec46d09d3dbb');
        expect(declared.textContent).toContain('https://dcc.open.charging.cloud/DE-DAKKS-DC-2026-8801.dcc.xml');
        expect(declared.getElementsByTagName('a').length).toBe(0);

        // Expand reading traces and inspect DCC-backed balance link
        const traces = Array.from(root.getElementsByTagName('details'))
            .find(el => el.className === 'measurementTraces');
        if (!traces) throw new Error('Missing measurementTraces');
        traces.open = true;
        const triggerToggle = (el: HTMLDetailsElement): void => {
            const handler: ((this: GlobalEventHandlers, ev: never) => unknown) | null = el.ontoggle;
            handler?.call(el, undefined as never);
        };
        triggerToggle(traces);
        const firstReading = traces.getElementsByTagName('details').item(0);
        if (!firstReading) throw new Error('Missing reading trace row');
        firstReading.open = true;
        triggerToggle(firstReading);
        expect(firstReading.textContent).toContain('/sessions/0/dccVerification/balances/charge · nonConforming · OUTSIDE_TOLERANCE');
    });

    test('renders live ISessionDCCVerificationResult with PQC/unsigned profiles, V2G bias, range violations, degraded HPC connector and XSS neutralization', () => {
        const stationMeter: IDCCVerificationResult = {
            status: 'out-of-range',
            binding: 'match',
            schema: 'valid',
            signature: 'intact',
            signer: 'unknown',
            contentBasis: 'unauthenticated',
            trusted: false,
            sha256: 'a'.repeat(64),
            certificateId: 'CERT-<img src=x onerror=alert(1)>',
            schemaVersion: '3.4.0',
            laboratoryName: '<script>evil()</script>PTB',
            laboratoryCode: 'PTB-2.3',
            beginPerformanceDate: '2026-01-10',
            endPerformanceDate: '2026-01-11',
            validUntilDate: '2028-01-11',
            signatureAlgorithms: [DCCSignatureAlgorithm.ML_DSA_65],
            isHybridProtected: false,
            isQuantumResistant: true,
            matchedItemIdentifications: ['SER-01'],
            matchedModel: 'HPC-<b onmouseover=evil()>800</b>',
            matchedFirmwareVersions: ['4.2.0'],
            calibratedRanges: [{ quantity: 'current', min: '0', max: '500', unit: 'A' }],
            rangeViolations: [{ quantity: 'current', observed: '620 A', calibratedMin: '0 A', calibratedMax: '500 A' }],
            uncertaintyConsistent: false,
            chargeCalibration: {
                relativePercent: '0.15 %',
                absoluteEnergyJoules: '36000 J',
                coverageFactor: '2',
                systematicBiasPercent: '+1.4 %'
            },
            dischargeCalibration: {
                relativePercent: '0.20 %',
                coverageFactor: '2',
                systematicBiasPercent: '-0.8 %'
            },
            v2gRoundTripBiasPercent: '2.2 %',
            cableResistance: {
                resistanceOhm: '0.0011',
                standardUncertaintyOhm: '0.000025',
                coverageFactor: '2',
                displayText: '(1.1 ±0.05) mΩ, k=2'
            },
            connectorCheck: {
                status: 'degraded',
                calibratedResistance: '(1.1 ±0.05) mΩ, k=2',
                observedResistance: '3.5 mΩ',
                excessResistanceOhm: '0.0024',
                peakExcessHeatPowerWatts: '864 W',
                estimatedUncompensatedLossKWh: '0.432 kWh'
            },
            findings: [{ code: 'DCC_OPERATING_RANGE_EXCEEDED', severity: 'warning', details: '620 A > 500 A' }]
        };

        const vehicleMeter: IDCCVerificationResult = {
            status: 'unsigned',
            binding: 'undeclared',
            schema: 'valid',
            signature: 'unsigned',
            signer: 'noTrustAnchors',
            contentBasis: 'unauthenticated',
            trusted: false,
            sha256: null,
            certificateId: null,
            schemaVersion: null,
            laboratoryName: null,
            laboratoryCode: null,
            beginPerformanceDate: null,
            endPerformanceDate: null,
            validUntilDate: null,
            signatureAlgorithms: [],
            isHybridProtected: false,
            isQuantumResistant: false,
            matchedItemIdentifications: [],
            matchedModel: null,
            matchedFirmwareVersions: [],
            calibratedRanges: [],
            rangeViolations: [],
            uncertaintyConsistent: true,
            findings: [{ code: 'DCC_UNSIGNED', severity: 'error', details: 'Unsigned DCC' }]
        };

        const liveResult: ISessionDCCVerificationResult = {
            status: 'invalid',
            declaredMeters: [
                { role: 'station', meterId: 'ST-01', dccHash: 'sha256:' + 'a'.repeat(64),
                  dccUrl: 'https://dcc.example/<img src=x onerror=alert(2)>.xml', hasInlineXml: false },
                { role: 'vehicle', meterId: 'EV-01', dccHash: null, dccUrl: null, hasInlineXml: true }
            ],
            stationMeters: { 'ST-01': stationMeter },
            evMeters: { 'EV-01': vehicleMeter },
            chargeBalance: {
                direction: 'charge',
                stationDCC: stationMeter,
                vehicleDCC: vehicleMeter,
                budget: {
                    terms: [],
                    varianceJoulesSquared: null,
                    residual: '3024000 J',
                    combinedStandardUncertainty: null,
                    expandedUncertainty: null,
                    decision: 'indeterminate',
                    reason: 'UNCERTAINTY_OVERLAPS_TOLERANCE'
                },
                estimatedStationSystematicBiasKWh: '0.840 kWh',
                biasCorrectedResidualKWh: '0.000 kWh',
                findings: [{ code: 'DCC_SYSTEMATIC_BIAS_PRESENT', severity: 'warning', details: 'Systematic bias' }]
            },
            dischargeBalance: {
                direction: 'discharge',
                budget: {
                    terms: [],
                    varianceJoulesSquared: '100',
                    residual: null,
                    combinedStandardUncertainty: '10 J',
                    expandedUncertainty: '20 J',
                    decision: 'conforming',
                    reason: 'WITHIN_TOLERANCE'
                },
                findings: []
            },
            connectorCheck: stationMeter.connectorCheck,
            findings: [{ code: 'DCC_CONNECTOR_RESISTANCE_EXCEEDED', severity: 'warning', details: 'Degraded cable' }]
        };

        const root = doc.createElement('div');
        const panel = new EVSessionPanel(root, {
            language: 'de',
            energyBalancePolicy: { tolerance: '0.5 kWh', coverageFactor: '2' }
        });
        const evResult: IEVSessionVerificationResult = {
            status: 'invalid',
            clockComparisonResults: [],
            evMeasurementResults: [],
            dccVerification: liveResult,
            findings: []
        };
        panel.render({ '@id': 'urn:session:dcc-live' }, evResult);

        // Zero injected HTML elements
        expect(root.getElementsByTagName('img').length).toBe(0);
        expect(root.getElementsByTagName('script').length).toBe(0);
        expect(root.getElementsByTagName('b').length).toBe(0);

        const text = root.textContent;
        expect(text).toContain('CERT-<img src=x onerror=alert(1)>');
        expect(text).toContain('<script>evil()</script>PTB · PTB-2.3');
        expect(text).toContain('HPC-<b onmouseover=evil()>800</b>');
        expect(text).toContain('Post-Quanten-Signatur');
        expect(text).toContain('Unterschätzt');
        expect(text).toContain('0.15 % · 36000 J · k=2 · systematische Abweichung +1.4 %');
        expect(text).toContain('0.20 % · k=2 · systematische Abweichung -0.8 %');
        expect(text).not.toMatch(/\bbias\b/u);
        expect(text).toContain('2.2 %');
        expect(text).toContain('(1.1 ±0.05) mΩ, k=2');
        expect(text).toContain('Strom: 620 A [0 A .. 500 A]');
        expect(text).not.toContain('current:');
        expect(text).toContain('0.840 kWh');
        expect(text).toContain('0.000 kWh');
        expect(text).toContain('864 W');
        expect(text).toContain('0.432 kWh');
        expect(text).toContain('Erhöhter Kontakt- / Kabelwiderstand');

        // Both certificates lack a trusted laboratory key, so both say their contents are unauthenticated.
        const cards = byClass(root, 'dccMeterCard');
        expect(cards.map(card => card.getAttribute('data-content-basis'))).toEqual(['unauthenticated', 'unauthenticated']);
        expect(byClass(root, 'dccUnauthenticatedNotice')).toHaveLength(2);
        expect(fields(cards[0] ?? root)).toMatchObject({ binding: 'Entspricht dem angegebenen Digest', signature: 'Unversehrt',
            signer: 'Unbekannter Unterzeichner', contentBasis: 'Nicht authentisiert' });
        expect(fields(cards[1] ?? root)).toMatchObject({ binding: 'Kein Digest angegeben', signature: 'Unsigniert',
            signer: 'Keine Laborschlüssel hinterlegt' });
        expect(text).toContain('nicht authentisiert und begründen kein Kalibriervertrauen');
        const [declared] = byClass(root, 'dccDeclaredMeters');
        expect(declared?.textContent).toContain('https://dcc.example/<img src=x onerror=alert(2)>.xml');
        expect(declared?.textContent).toContain('Fahrzeugzähler · EV-01 · Kalibrierschein im Datensatz eingebettet');
    });

    test.each(['en', 'de'] as const)('claims nothing about a declared certificate that was not supplied (%s)', async language => {
        const de = language === 'de';
        // Core's own report over the record alone, without the two certificates it declares.
        const report = await createVerificationReport([{ name: 'session.json', type: 'application/json',
            data: Uint8Array.from(readFileSync('tests/fixtures/DCC/dc-overbilling-60kwh/session.json')) }]);
        const current = report.sessions[0]?.dccVerification;
        if (!current) throw new Error('Missing DCC block');
        // Reports up to v5 carry no separate answers, but the same placeholders for the rest.
        const older = { ...current, meters: current.meters.map(({ binding, schema, signature, signer, contentBasis, ...rest }) => {
            expect([binding, schema, signature, signer, contentBasis])
                .toEqual(['undeclared', 'invalid', 'notCheckable', 'noTrustAnchors', 'unauthenticated']);
            return rest;
        }) };
        for (const input of [current, older]) {
            const view = renderDCCVerificationView(input, doc, { language });
            const cards = byClass(view, 'dccMeterCard');
            expect(cards).toHaveLength(2);
            for (const card of cards) {
                expect(card.getAttribute('data-status')).toBe('missing-certificate');
                expect(fields(card)).toEqual({
                    status: de ? 'Zertifikat fehlt' : 'Certificate missing',
                    trusted: de ? 'Nein' : 'No'
                });
                expect(byClass(card, 'dccMissingNotice').map(note => note.textContent)).toEqual([de
                    ? 'Der Kalibrierschein selbst liegt nicht vor. Digest, Schema, Signatur und Inhalt konnten deshalb nicht geprüft werden.'
                    : 'The certificate itself was not supplied. Its digest, schema, signature and contents could therefore not be checked.']);
                expect(byClass(card, 'dccUnauthenticatedNotice')).toHaveLength(0);
                expect(card.textContent).toContain('DCC_CERTIFICATE_MISSING');
            }
            // The digest the record declares stays visible, where it is a claim of the record.
            expect(byClass(view, 'dccDeclaredMeters')[0]?.textContent)
                .toContain('SHA-256:7d562116c64db2821aba03ad2e38dcd8ef889fa1a573ca524457ec46d09d3dbb');
        }
    });

    test.each(['en', 'de'] as const)('shows a signature that could not be checked, with the finding that says why (%s)', language => {
        const de = language === 'de';
        const summary: IDCCSessionDetailSummary = {
            status: 'warning', totalMetersCount: 1, verifiedMetersCount: 0,
            quantumResistantMetersCount: 0, hybridProtectedMetersCount: 0,
            declaredMeters: [{ role: 'vehicle', meterId: 'EV-9', dccHash: 'not-a-digest', dccUrl: null, hasInlineXml: false }],
            meters: [{
                role: 'vehicle', meterId: 'EV-9', status: 'untrusted-signer', binding: 'match', schema: 'valid',
                signature: 'notCheckable', signer: 'unknown', contentBasis: 'unauthenticated', trusted: false,
                sha256: null, certificateId: 'C-9', schemaVersion: '3.4.0', laboratoryName: null, laboratoryCode: null,
                beginPerformanceDate: null, endPerformanceDate: null, validUntilDate: null,
                signatureAlgorithms: ['p256'], isHybridProtected: false, isQuantumResistant: false,
                matchedItemIdentifications: [], matchedModel: null, matchedFirmwareVersions: [],
                calibratedRangesCount: 0, rangeViolationsCount: 0, uncertaintyConsistent: true,
                findingCodes: ['DCC_UNTRUSTED_SIGNER']
            }],
            findingCodes: []
        };
        const view = renderDCCVerificationView(summary, doc, { language });
        expect(fields(view)).toMatchObject({
            signature: de ? 'Nicht prüfbar' : 'Could not be checked',
            contentBasis: de ? 'Nicht authentisiert' : 'Not authenticated'
        });
        expect(view.textContent).toContain('DCC_UNTRUSTED_SIGNER');
        // The unauthenticated note comes before the certificate details it qualifies.
        const [card] = byClass(view, 'dccMeterCard');
        const children = Array.from(card?.childNodes ?? []).map(node => (node as Element).tagName.toLowerCase());
        expect(children.slice(0, 3)).toEqual(['h5', 'p', 'dl']);
        const [declared] = byClass(view, 'dccDeclaredMeters');
        expect(declared?.textContent).toContain('not-a-digest');
        // No address declared, so no note about addresses.
        expect(declared?.getElementsByTagName('p').length).toBe(0);
    });

    test('renders IDCCSessionDetailSummary with host localization override, range violation count and older report fallback', () => {
        const summary: IDCCSessionDetailSummary = {
            status: 'verified',
            totalMetersCount: 1,
            verifiedMetersCount: 1,
            quantumResistantMetersCount: 0,
            hybridProtectedMetersCount: 0,
            declaredMeters: [],
            meters: [{
                role: 'station',
                meterId: 'M-1',
                status: 'verified',
                binding: 'match',
                schema: 'valid',
                signature: 'intact',
                signer: 'trusted',
                contentBasis: 'authenticated',
                trusted: true,
                sha256: 'SHA-256:' + 'b'.repeat(64),
                certificateId: 'C-1',
                schemaVersion: '3.4.0',
                laboratoryName: 'PTB',
                laboratoryCode: null,
                beginPerformanceDate: '2026-03-01',
                endPerformanceDate: null,
                validUntilDate: null,
                signatureAlgorithms: ['p256'],
                isHybridProtected: false,
                isQuantumResistant: false,
                matchedItemIdentifications: [],
                matchedModel: null,
                matchedFirmwareVersions: [],
                calibratedRangesCount: 2,
                rangeViolationsCount: 1,
                uncertaintyConsistent: true,
                findingCodes: []
            }],
            connectorCheck: {
                status: 'withinCalibratedBounds',
                calibratedResistance: '1.1 mΩ',
                observedResistance: '1.12 mΩ',
                excessResistanceOhm: '0.00002'
            },
            findingCodes: []
        };

        const view = renderDCCVerificationView(summary, doc, {
            localize: key => key === 'dccVerification.heading' ? 'Custom DCC Heading' : key
        });
        expect(view.getElementsByTagName('h4').item(0)?.textContent).toBe('Custom DCC Heading');
        expect(fields(view)).toMatchObject({
            status: 'Verified',
            trusted: 'Yes',
            rangeViolations: '1',
            connectorStatus: 'Within calibrated bounds'
        });

        // Older v1–v4 reports without dccVerification render empty container; out-of-bounds index throws
        const mixedReport = {
            policy: {},
            sessions: [{}, { dccVerification: { status: 'not-evaluated' as const, meters: [], balances: { charge: null, discharge: null }, connectorCheck: null, findingCodes: [] } }]
        };
        expect(renderReportDCCVerification(mixedReport, 0, doc).childNodes.length).toBe(0);
        expect(renderReportDCCVerification(mixedReport, 1, doc).getAttribute('class')).toBe('dccReportVerification');
        expect(renderReportDCCVerification(mixedReport, 1, doc).textContent).toContain('Not evaluated');
        expect(() => renderReportDCCVerification(mixedReport, 2, doc)).toThrow(RangeError);
    });

    test.each(['en', 'de'] as const)('without laboratory keys the certificates are checked and shown as unauthenticated (%s)', async language => {
        const de = language === 'de';
        // Core 0.27.0 checks every declared certificate even without a DCC trust policy.
        const scenario = 'tests/fixtures/DCC/dc-overbilling-60kwh/';
        const input = (name: string): Uint8Array => Uint8Array.from(readFileSync(scenario + name));
        const report = await createVerificationReport([
            { name: 'session.json', type: 'application/json', data: input('session.json') },
            { name: 'station-meter-dcc.xml', type: 'application/xml', data: input('station-meter-dcc.xml') },
            { name: 'ev-inlet-meter-dcc.xml', type: 'application/xml', data: input('ev-inlet-meter-dcc.xml') }
        ], {
            evPublicKeys: collectDocumentPublicKeys(JSON.parse(readFileSync(scenario + 'session.json', 'utf8')) as IChargeTransparencyRecord)
        });
        const review = VerificationReview.openReport(serializeVerificationReport(report));
        const root = renderVerificationReview(review, doc, { language });
        expect(byClass(root, 'dccUnverified')).toHaveLength(0);
        const [dcc] = byClass(root, 'dccVerification');
        if (!dcc) throw new Error('Missing DCC section');
        expect(dcc.getAttribute('data-state')).toBe('not-evaluated');
        const cards = byClass(dcc, 'dccMeterCard');
        expect(cards.map(card => card.getAttribute('data-trusted'))).toEqual(['false', 'false']);
        expect(cards.map(card => card.getAttribute('data-content-basis'))).toEqual(['unauthenticated', 'unauthenticated']);
        expect(byClass(dcc, 'dccUnauthenticatedNotice')).toHaveLength(2);
        expect(fields(cards[0] ?? dcc)).toMatchObject(de
            ? { signature: 'Unversehrt', signer: 'Keine Laborschlüssel hinterlegt', contentBasis: 'Nicht authentisiert' }
            : { signature: 'Intact', signer: 'No laboratory keys configured', contentBasis: 'Not authenticated' });
        expect(dcc.textContent).toContain('DCC_NO_TRUST_ANCHORS');
        expect(dcc.textContent).toContain(de ? 'Nicht geprüft' : 'Not evaluated');
    });

    test('synchronizes all 22 bilingual PTB DCC finding codes into dist/core/i18n.json', () => {
        const synced = JSON.parse(readFileSync('dist/core/i18n.json', 'utf8')) as Record<string, { de?: string; en?: string }>;
        expect(dccFindingCodes.length).toBeGreaterThanOrEqual(22);
        for (const code of dccFindingCodes) {
            expect(synced[code]?.de, `Missing German i18n text for ${code}`).toBeTruthy();
            expect(synced[code]?.en, `Missing English i18n text for ${code}`).toBeTruthy();
        }
    });

    test.each(['de', 'en'] as const)('explains each finding code through the host localize, keeping the code (%s)', language => {
        const synced = JSON.parse(readFileSync('dist/core/i18n.json', 'utf8')) as Record<string, { de?: string; en?: string }>;
        // The way a host answers: Core's bare keys from its i18n.json, GUI keys left to the built-in wording.
        const localize = (key: string): string => synced[key]?.[language] ?? key;
        const review = VerificationReview.openReport(readFileSync('tests/fixtures/DCC/dc-overbilling-60kwh.report.json', 'utf8'));
        const session = review.report.sessions[0];
        if (!session?.dccVerification) throw new Error('Missing DCC verification');
        const view = renderDCCVerificationView(session.dccVerification, doc, { language, localize });
        const items = Array.from(view.getElementsByTagName('li')).filter(item => item.getAttribute('data-code') !== null);
        expect(items.length).toBeGreaterThan(0);
        for (const item of items) {
            const code = item.getAttribute('data-code') ?? '';
            expect(item.getElementsByTagName('code').item(0)?.textContent).toBe(code);
            expect(item.textContent).toBe(code + ' ' + (synced[code]?.[language] ?? 'missing'));
        }
        // Without a host translation only the code is shown, never an empty or invented text.
        const bare = renderDCCVerificationView(session.dccVerification, doc, { language });
        for (const item of Array.from(bare.getElementsByTagName('li')).filter(li => li.getAttribute('data-code') !== null))
            expect(item.textContent).toBe(item.getAttribute('data-code'));
    });

});
