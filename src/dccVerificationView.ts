/*
 * Copyright (c) 2018-2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of ChargyGUI <https://github.com/OpenChargingCloud/ChargyGUI.TS>
 *
 * Licensed under the Affero GPL license, Version 3.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.gnu.org/licenses/agpl.html
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {
    buildDCCSessionDetailSummary,
    normalizeExpectedDccHash,
    type DCCVerificationOutcome,
    type IDCCConnectorCheckDetailSummary,
    type IDCCEnergyBalanceDetailSummary,
    type IDCCMeterDetailSummary,
    type IDCCRangeViolation,
    type IDCCSessionDetailSummary,
    type IEnergyBudget,
    type IEVSessionVerificationResult,
    type ISessionDCCVerificationResult,
    type IVerificationReportDCC,
    type IVerificationReportDCCBalance,
    type IVerificationReportDCCDirection,
    type IVerificationReportDCCMeter,
    type IVerificationReportSession
} from '@open-charging-cloud/chargy-core';
import type { IEVRenderOptions } from './evLocalization.js';
import { namedDigest, verificationTexts } from './verificationTexts.js';

export type DCCVerificationInput = ISessionDCCVerificationResult | IDCCSessionDetailSummary | IVerificationReportDCC;
export type ReportDCCVerification = IVerificationReportDCC;

/**
 * A calibration certificate the charging record names for a meter, as Core reports it, but
 * which Core did not check. Nothing in it is authenticated: the record could name any digest.
 */
export interface DeclaredDCC {
    readonly role: 'station' | 'vehicle';
    readonly meterId: string;
    readonly dccHash: string | null;
    readonly dccUrl: string | null;
}

/** A declared digest in the form every other digest of the views uses, or the text as declared. */
export function declaredDCCDigest(declared: string): string {
    const hex = normalizeExpectedDccHash(declared);
    return hex === null ? declared : 'SHA-256:' + hex;
}

function addDeclared(claims: DeclaredDCC[], role: DeclaredDCC['role'], meterId: string | null | undefined,
                     dccHash: string | null | undefined, dccUrl: string | null | undefined): void {
    if (!meterId || (!dccHash && !dccUrl)) return;
    if (claims.some(claim => claim.role === role && claim.meterId === meterId)) return;
    claims.push({ role, meterId, dccHash: dccHash ?? null, dccUrl: dccUrl ?? null });
}

/**
 * The vehicle meter certificates Core names in a live EV result. Core resolves them from the
 * record while verifying the vehicle series; this function only collects what Core put there.
 */
export function declaredDCCs(result: IEVSessionVerificationResult): readonly DeclaredDCC[] {
    const claims: DeclaredDCC[] = [];
    for (const series of result.evMeasurementResults)
        addDeclared(claims, 'vehicle', series.energyMeterId, series.dccHash, series.dccUrl);
    for (const direction of [result.reconciliationResult?.charge, result.reconciliationResult?.discharge]) {
        const balance = direction?.metrology;
        addDeclared(claims, 'vehicle', balance?.vehicleMeterId, balance?.calibration.dccHash, balance?.calibration.dccUrl);
    }
    return claims;
}

/** The same for a stored report, read from the calibration entries of its energy balances. */
export function reportDeclaredDCCs(session: Pick<IVerificationReportSession, 'energyBalances'>): readonly DeclaredDCC[] {
    const claims: DeclaredDCC[] = [];
    for (const balance of [session.energyBalances?.charge, session.energyBalances?.discharge])
        addDeclared(claims, 'vehicle', balance?.vehicleMeterId, balance?.calibration.dccHash, balance?.calibration.dccUrl);
    return claims;
}

/**
 * Shows certificates the record names but Core did not check, because no laboratory keys were
 * configured. It says so, and keeps every declared value visibly apart from a checked result.
 * The source address is printed, not linked: a link chosen by the record proves nothing.
 */
export function renderUnverifiedDCCNotice(claims: readonly DeclaredDCC[], doc: Document,
                                          options: IEVRenderOptions = {}): HTMLElement {
    const { t } = verificationTexts('dccVerification', options);
    const root = doc.createElement('section');
    root.className = 'dccVerification dccUnverified';
    root.setAttribute('data-state', 'not-evaluated');
    const header = root.appendChild(doc.createElement('header'));
    header.className = 'dccHeader';
    header.appendChild(doc.createElement('h4')).textContent = t(
        'heading', 'Digital Calibration Certificates (PTB DCC)', 'Digitale Kalibrierscheine (PTB DCC)');
    const badge = header.appendChild(doc.createElement('span'));
    badge.className = 'dccStatusBadge';
    badge.setAttribute('data-state', 'not-evaluated');
    badge.textContent = t('status.not-evaluated', 'Not evaluated', 'Nicht geprüft');
    root.appendChild(doc.createElement('p')).textContent = t('unverifiedNotice',
        'The charging record names calibration certificates for these meters. They were not checked, because no keys of calibration laboratories were configured for the check. The values below are taken from the record and are not authenticated.',
        'Der Ladedatensatz nennt für diese Zähler Kalibrierscheine. Sie wurden nicht geprüft, weil für die Prüfung keine Schlüssel von Kalibrierlaboren hinterlegt waren. Die folgenden Angaben stammen aus dem Datensatz und sind nicht authentifiziert.');
    for (const claim of claims) {
        const card = root.appendChild(doc.createElement('article'));
        card.className = 'dccMeterCard';
        card.setAttribute('data-role', claim.role);
        card.setAttribute('data-status', 'not-evaluated');
        card.setAttribute('data-trusted', 'false');
        card.appendChild(doc.createElement('h5')).textContent = (claim.role === 'station'
            ? t('role.station', 'Station meter', 'Stationszähler')
            : t('role.vehicle', 'Vehicle meter', 'Fahrzeugzähler')) + ' · ' + claim.meterId;
        const list = card.appendChild(doc.createElement('dl'));
        const field = (key: string, label: string, value: string): void => {
            list.appendChild(doc.createElement('dt')).textContent = label;
            const dd = list.appendChild(doc.createElement('dd'));
            dd.setAttribute('data-field', key);
            dd.appendChild(doc.createElement('code')).textContent = value;
        };
        if (claim.dccHash)
            field('declaredDigest', t('declaredDigest', 'Declared certificate digest', 'Angegebener Zertifikatsdigest'),
                declaredDCCDigest(claim.dccHash));
        if (claim.dccUrl) {
            field('declaredSource', t('declaredSource', 'Declared source', 'Angegebene Bezugsquelle'), claim.dccUrl);
            card.appendChild(doc.createElement('p')).textContent = t('declaredSourceNote',
                'The address alone proves nothing. Only a certificate checked against a laboratory key does.',
                'Die Adresse allein belegt nichts. Das tut erst ein gegen einen Laborschlüssel geprüfter Kalibrierschein.');
        }
    }
    return root;
}

interface NormalizedDirectionCalibration {
    readonly relativePercent: string | null;
    readonly absoluteEnergyJoules: string | null;
    readonly coverageFactor: string;
    readonly systematicBiasPercent: string | null;
}

interface NormalizedDCCMeter {
    readonly role: 'station' | 'vehicle';
    readonly meterId: string;
    readonly status: DCCVerificationOutcome;
    readonly trusted: boolean;
    readonly sha256: string | null;
    readonly certificateId: string | null;
    readonly schemaVersion: string | null;
    readonly laboratoryName: string | null;
    readonly laboratoryCode: string | null;
    readonly beginPerformanceDate: string | null;
    readonly endPerformanceDate: string | null;
    readonly validUntilDate: string | null;
    readonly signatureAlgorithms: readonly string[];
    readonly isHybridProtected: boolean;
    readonly isQuantumResistant: boolean;
    readonly matchedItemIdentifications: readonly string[];
    readonly matchedModel: string | null;
    readonly matchedFirmwareVersions: readonly string[];
    readonly uncertaintyConsistent: boolean;
    readonly chargeCalibration: NormalizedDirectionCalibration | null;
    readonly dischargeCalibration: NormalizedDirectionCalibration | null;
    readonly v2gRoundTripBiasPercent: string | null;
    readonly cableResistance: string | null;
    readonly rangeViolations: readonly IDCCRangeViolation[];
    readonly rangeViolationsCount: number;
    readonly findingCodes: readonly string[];
}

interface NormalizedDCCBalance {
    readonly direction: 'charge' | 'discharge';
    readonly stationMeterId: string | null;
    readonly vehicleMeterId: string | null;
    readonly stationDCCTrusted: boolean;
    readonly vehicleDCCTrusted: boolean;
    readonly decision: IEnergyBudget['decision'];
    readonly reason: string;
    readonly residual: string | null;
    readonly combinedStandardUncertainty: string | null;
    readonly expandedUncertainty: string | null;
    readonly estimatedStationSystematicBiasKWh: string | null;
    readonly biasCorrectedResidualKWh: string | null;
    readonly findingCodes: readonly string[];
}

interface NormalizedConnectorCheck {
    readonly status: 'withinCalibratedBounds' | 'degraded';
    readonly calibratedResistance: string;
    readonly observedResistance: string;
    readonly excessResistanceOhm: string;
    readonly peakExcessHeatPowerWatts: string | null;
    readonly estimatedUncompensatedLossKWh: string | null;
}

interface NormalizedDCCSession {
    readonly status: IVerificationReportDCC['status'];
    readonly meters: readonly NormalizedDCCMeter[];
    readonly chargeBalance: NormalizedDCCBalance | null;
    readonly dischargeBalance: NormalizedDCCBalance | null;
    readonly connectorCheck: NormalizedConnectorCheck | null;
    readonly findingCodes: readonly string[];
}

const sessionStatusLabels: Readonly<Record<IVerificationReportDCC['status'], readonly [string, string]>> = {
    verified: ['Verified', 'Geprüft'],
    warning: ['Warning', 'Warnung'],
    invalid: ['Invalid', 'Ungültig'],
    'not-evaluated': ['Not evaluated', 'Nicht geprüft']
};

const meterOutcomeLabels: Readonly<Record<DCCVerificationOutcome, readonly [string, string]>> = {
    verified: ['Verified', 'Geprüft'],
    'missing-certificate': ['Certificate missing', 'Zertifikat fehlt'],
    'hash-mismatch': ['Certificate digest mismatch', 'Zertifikatsdigest stimmt nicht überein'],
    'schema-invalid': ['Invalid DCC schema', 'Ungültiges DCC-Schema'],
    unsigned: ['Unsigned', 'Unsigniert'],
    'signature-invalid': ['Invalid signature', 'Ungültige Signatur'],
    'untrusted-signer': ['Untrusted signer', 'Nicht vertrauenswürdiger Unterzeichner'],
    'device-mismatch': ['Device identity mismatch', 'Geräteidentität stimmt nicht überein'],
    'firmware-mismatch': ['Firmware version mismatch', 'Firmwareversion stimmt nicht überein'],
    'not-yet-valid': ['Not yet valid', 'Noch nicht gültig'],
    expired: ['Expired', 'Abgelaufen'],
    'out-of-range': ['Calibrated operating range exceeded', 'Kalibrierter Betriebsbereich überschritten'],
    'uncertainty-understated': ['Declared uncertainty understated', 'Deklarierte Messunsicherheit unterschätzt']
};

const decisionLabels: Readonly<Record<IEnergyBudget['decision'], readonly [string, string]>> = {
    conforming: ['Conforming', 'Konform'],
    nonConforming: ['Non-conforming', 'Nicht konform'],
    indeterminate: ['Indeterminate', 'Nicht eindeutig entscheidbar'],
    notEvaluated: ['Not evaluated', 'Nicht geprüft']
};

const connectorLabels: Readonly<Record<'withinCalibratedBounds' | 'degraded', readonly [string, string]>> = {
    withinCalibratedBounds: ['Within calibrated bounds', 'Innerhalb der kalibrierten Grenzen'],
    degraded: ['Degraded contact / cable resistance', 'Erhöhter Kontakt- / Kabelwiderstand']
};

function summaryDirection(
    relativePercent: string | undefined,
    absoluteEnergyJoules: string | undefined,
    coverageFactor: string | undefined,
    systematicBiasPercent: string | undefined
): NormalizedDirectionCalibration | null {
    if (coverageFactor === undefined) return null;
    return {
        relativePercent: relativePercent ?? null,
        absoluteEnergyJoules: absoluteEnergyJoules ?? null,
        coverageFactor,
        systematicBiasPercent: systematicBiasPercent ?? null
    };
}

function normalizeSummaryMeter(meter: IDCCMeterDetailSummary, violations: readonly IDCCRangeViolation[]): NormalizedDCCMeter {
    return {
        role: meter.role,
        meterId: meter.meterId,
        status: meter.status,
        trusted: meter.trusted,
        sha256: meter.sha256,
        certificateId: meter.certificateId,
        schemaVersion: meter.schemaVersion,
        laboratoryName: meter.laboratoryName,
        laboratoryCode: meter.laboratoryCode,
        beginPerformanceDate: meter.beginPerformanceDate,
        endPerformanceDate: meter.endPerformanceDate,
        validUntilDate: meter.validUntilDate,
        signatureAlgorithms: meter.signatureAlgorithms,
        isHybridProtected: meter.isHybridProtected,
        isQuantumResistant: meter.isQuantumResistant,
        matchedItemIdentifications: meter.matchedItemIdentifications,
        matchedModel: meter.matchedModel,
        matchedFirmwareVersions: meter.matchedFirmwareVersions,
        uncertaintyConsistent: meter.uncertaintyConsistent,
        chargeCalibration: summaryDirection(
            meter.chargeRelativeUncertainty,
            meter.chargeAbsoluteUncertaintyJoules,
            meter.chargeCoverageFactor,
            meter.chargeSystematicBiasPercent
        ),
        dischargeCalibration: summaryDirection(
            meter.dischargeRelativeUncertainty,
            meter.dischargeAbsoluteUncertaintyJoules,
            meter.dischargeCoverageFactor,
            meter.dischargeSystematicBiasPercent
        ),
        v2gRoundTripBiasPercent: meter.v2gRoundTripBiasPercent ?? null,
        cableResistance: meter.cableResistance ?? null,
        rangeViolations: violations,
        rangeViolationsCount: meter.rangeViolationsCount,
        findingCodes: meter.findingCodes
    };
}

function normalizeReportMeter(meter: IVerificationReportDCCMeter): NormalizedDCCMeter {
    const dir = (cal: IVerificationReportDCCDirection | null): NormalizedDirectionCalibration | null =>
        cal ? {
            relativePercent: cal.relativePercent,
            absoluteEnergyJoules: cal.absoluteEnergyJoules,
            coverageFactor: cal.coverageFactor,
            systematicBiasPercent: cal.systematicBiasPercent
        } : null;
    return {
        role: meter.role,
        meterId: meter.meterId,
        status: meter.status,
        trusted: meter.trusted,
        sha256: meter.sha256,
        certificateId: meter.certificateId,
        schemaVersion: meter.schemaVersion,
        laboratoryName: meter.laboratoryName,
        laboratoryCode: meter.laboratoryCode,
        beginPerformanceDate: meter.beginPerformanceDate,
        endPerformanceDate: meter.endPerformanceDate,
        validUntilDate: meter.validUntilDate,
        signatureAlgorithms: meter.signatureAlgorithms,
        isHybridProtected: meter.isHybridProtected,
        isQuantumResistant: meter.isQuantumResistant,
        matchedItemIdentifications: meter.matchedItemIdentifications,
        matchedModel: meter.matchedModel,
        matchedFirmwareVersions: meter.matchedFirmwareVersions,
        uncertaintyConsistent: meter.uncertaintyConsistent,
        chargeCalibration: dir(meter.chargeCalibration),
        dischargeCalibration: dir(meter.dischargeCalibration),
        v2gRoundTripBiasPercent: meter.v2gRoundTripBiasPercent,
        cableResistance: meter.cableResistance?.displayText ?? null,
        rangeViolations: meter.rangeViolations,
        rangeViolationsCount: meter.rangeViolations.length,
        findingCodes: meter.findingCodes
    };
}

function normalizeSummaryBalance(balance: IDCCEnergyBalanceDetailSummary | undefined): NormalizedDCCBalance | null {
    if (!balance) return null;
    return {
        direction: balance.direction,
        stationMeterId: null,
        vehicleMeterId: null,
        stationDCCTrusted: balance.stationDCCTrusted,
        vehicleDCCTrusted: balance.vehicleDCCTrusted,
        decision: balance.decision,
        reason: balance.reason,
        residual: balance.residualKWh ?? balance.residual,
        combinedStandardUncertainty: balance.combinedStandardUncertaintyKWh ?? balance.combinedStandardUncertainty,
        expandedUncertainty: balance.expandedUncertaintyKWh ?? balance.expandedUncertainty,
        estimatedStationSystematicBiasKWh: balance.estimatedStationSystematicBiasKWh ?? null,
        biasCorrectedResidualKWh: balance.biasCorrectedResidualKWh ?? null,
        findingCodes: balance.findingCodes
    };
}

function normalizeReportBalance(balance: IVerificationReportDCCBalance | null): NormalizedDCCBalance | null {
    if (!balance) return null;
    return {
        direction: balance.direction,
        stationMeterId: balance.stationMeterId,
        vehicleMeterId: balance.vehicleMeterId,
        stationDCCTrusted: balance.stationDCCTrusted,
        vehicleDCCTrusted: balance.vehicleDCCTrusted,
        decision: balance.budget.decision,
        reason: balance.budget.reason,
        residual: balance.budget.residual,
        combinedStandardUncertainty: balance.budget.combinedStandardUncertainty,
        expandedUncertainty: balance.budget.expandedUncertainty,
        estimatedStationSystematicBiasKWh: balance.estimatedStationSystematicBiasKWh,
        biasCorrectedResidualKWh: balance.biasCorrectedResidualKWh,
        findingCodes: balance.findingCodes
    };
}

function normalizeSummaryConnector(check: IDCCConnectorCheckDetailSummary | undefined): NormalizedConnectorCheck | null {
    if (!check) return null;
    return {
        status: check.status,
        calibratedResistance: check.calibratedResistance,
        observedResistance: check.observedResistance,
        excessResistanceOhm: check.excessResistanceOhm,
        peakExcessHeatPowerWatts: check.peakExcessHeatPowerWatts ?? null,
        estimatedUncompensatedLossKWh: check.estimatedUncompensatedLossKWh ?? null
    };
}

function normalizeDCCInput(input: DCCVerificationInput): NormalizedDCCSession {
    if ('stationMeters' in input) {
        const summary = buildDCCSessionDetailSummary(input);
        return {
            status: summary.status,
            meters: summary.meters.map(m => normalizeSummaryMeter(
                m,
                (m.role === 'station' ? input.stationMeters : input.evMeters)[m.meterId]?.rangeViolations ?? []
            )),
            chargeBalance: normalizeSummaryBalance(summary.chargeBalance),
            dischargeBalance: normalizeSummaryBalance(summary.dischargeBalance),
            connectorCheck: normalizeSummaryConnector(summary.connectorCheck),
            findingCodes: summary.findingCodes
        };
    }
    if ('balances' in input) {
        return {
            status: input.status,
            meters: input.meters.map(normalizeReportMeter),
            chargeBalance: normalizeReportBalance(input.balances.charge),
            dischargeBalance: normalizeReportBalance(input.balances.discharge),
            connectorCheck: input.connectorCheck,
            findingCodes: input.findingCodes
        };
    }
    return {
        status: input.status,
        meters: input.meters.map(m => normalizeSummaryMeter(m, [])),
        chargeBalance: normalizeSummaryBalance(input.chargeBalance),
        dischargeBalance: normalizeSummaryBalance(input.dischargeBalance),
        connectorCheck: normalizeSummaryConnector(input.connectorCheck),
        findingCodes: input.findingCodes
    };
}

function formatDirectionCalibration(cal: NormalizedDirectionCalibration, biasLabel: string): string {
    const parts: string[] = [];
    if (cal.relativePercent) parts.push(cal.relativePercent);
    if (cal.absoluteEnergyJoules) parts.push(cal.absoluteEnergyJoules);
    parts.push('k=' + cal.coverageFactor);
    if (cal.systematicBiasPercent) parts.push(biasLabel + ' ' + cal.systematicBiasPercent);
    return parts.join(' · ');
}

const quantityLabels: Readonly<Record<IDCCRangeViolation['quantity'], readonly [string, string]>> = {
    current: ['Current', 'Strom'],
    voltage: ['Voltage', 'Spannung'],
    power: ['Power', 'Leistung'],
    temperature: ['Temperature', 'Temperatur']
};

/**
 * Renders PTB Digital Calibration Certificate (DCC v3.4.0 / mCBOR-DCC) verification
 * results produced by ChargyCore.TS without performing any metrological recalculation.
 * All certificate and laboratory strings are inserted strictly as DOM text nodes.
 */
export function renderDCCVerificationView(
    input: DCCVerificationInput,
    doc: Document,
    options: IEVRenderOptions = {}
): HTMLElement {
    const model = normalizeDCCInput(input);
    const { t } = verificationTexts('dccVerification', options);
    const root = doc.createElement('section');
    root.className = 'dccVerification';
    root.setAttribute('data-state', model.status);

    const header = root.appendChild(doc.createElement('header'));
    header.className = 'dccHeader';
    header.appendChild(doc.createElement('h4')).textContent = t(
        'heading',
        'Digital Calibration Certificates (PTB DCC)',
        'Digitale Kalibrierscheine (PTB DCC)'
    );
    const statusBadge = header.appendChild(doc.createElement('span'));
    statusBadge.className = 'dccStatusBadge';
    statusBadge.setAttribute('data-state', model.status);
    const [statusEn, statusDe] = sessionStatusLabels[model.status];
    statusBadge.textContent = t('status.' + model.status, statusEn, statusDe);

    root.appendChild(doc.createElement('p')).textContent = t(
        'scopeNotice',
        'Checked against locally configured calibration laboratory keys, device binding, operating ranges and GUM uncertainty. Untrusted signers or range violations grant no calibration authority; calibration checks do not verify tariff or billing calculations.',
        'Geprüft gegen lokal konfigurierte Kalibrierlabor-Schlüssel, Gerätebindung, Betriebsbereiche und GUM-Messunsicherheit. Nicht vertrauenswürdige Unterzeichner oder Bereichsüberschreitungen begründen kein Kalibriervertrauen; Kalibrierprüfungen belegen keine Tarif- oder Abrechnungskorrektheit.'
    );

    const yesNo = (flag: boolean): string => flag ? t('yes', 'Yes', 'Ja') : t('no', 'No', 'Nein');
    const unavailable = (): string => t('unavailable', 'Unavailable', 'Nicht verfügbar');
    const bias = t('systematicBias', 'systematic bias', 'systematische Abweichung');
    const quantity = (kind: IDCCRangeViolation['quantity']): string => {
        const [en, de] = quantityLabels[kind];
        return t('quantity.' + kind, en, de);
    };
    const findings = (parent: HTMLElement, heading: string, codes: readonly string[]): void => {
        appendFindingCodes(parent, doc, heading, codes, options.localize);
    };

    for (const meter of model.meters) {
        const card = root.appendChild(doc.createElement('article'));
        card.className = 'dccMeterCard';
        card.setAttribute('data-role', meter.role);
        card.setAttribute('data-status', meter.status);
        card.setAttribute('data-trusted', String(meter.trusted));

        const roleLabel = meter.role === 'station'
            ? t('role.station', 'Station meter', 'Stationszähler')
            : t('role.vehicle', 'Vehicle meter', 'Fahrzeugzähler');
        card.appendChild(doc.createElement('h5')).textContent = roleLabel + ' · ' + meter.meterId;

        const list = card.appendChild(doc.createElement('dl'));
        const field = (key: string, label: string, value: string): void => {
            list.appendChild(doc.createElement('dt')).textContent = label;
            const dd = list.appendChild(doc.createElement('dd'));
            dd.setAttribute('data-field', key);
            dd.textContent = value;
        };

        const [outcomeEn, outcomeDe] = meterOutcomeLabels[meter.status];
        field('status', t('meterStatus', 'Verification outcome', 'Prüfergebnis'),
            t('outcome.' + meter.status, outcomeEn, outcomeDe));
        field('trusted', t('trusted', 'Calibration trusted locally', 'Kalibrierung lokal vertrauenswürdig'),
            yesNo(meter.trusted));

        if (meter.certificateId)
            field('certificateId', t('certificateId', 'Certificate ID', 'Zertifikatskennung'), meter.certificateId);
        if (meter.schemaVersion)
            field('schemaVersion', t('schemaVersion', 'DCC schema version', 'DCC-Schemaversion'), meter.schemaVersion);
        if (meter.sha256)
            field('digest', t('digest', 'Certificate digest', 'Zertifikatsdigest'), namedDigest('SHA-256', meter.sha256));

        const lab = [meter.laboratoryName, meter.laboratoryCode].filter(Boolean).join(' · ');
        if (lab)
            field('laboratory', t('laboratory', 'Calibration laboratory', 'Kalibrierlabor'), lab);

        const perf = [meter.beginPerformanceDate, meter.endPerformanceDate].filter(Boolean).join(' – ');
        if (perf)
            field('performancePeriod', t('performancePeriod', 'Calibration date', 'Kalibrierzeitraum'), perf);
        if (meter.validUntilDate)
            field('validUntil', t('validUntil', 'Valid until', 'Gültig bis'), meter.validUntilDate);

        field('signatures', t('signatures', 'Signature algorithms', 'Signaturalgorithmen'),
            meter.signatureAlgorithms.length
                ? meter.signatureAlgorithms.join(', ')
                : t('outcome.unsigned', 'Unsigned', 'Unsigniert'));

        if (meter.signatureAlgorithms.length > 0) {
            const cryptoProfile = meter.isHybridProtected
                ? t('cryptoHybrid', 'Hybrid post-quantum and classical', 'Hybrid Post-Quanten und klassisch')
                : meter.isQuantumResistant
                    ? t('cryptoPqc', 'Post-quantum signature', 'Post-Quanten-Signatur')
                    : t('cryptoClassical', 'Classical signature only', 'Nur klassische Signatur');
            field('cryptoProtection', t('cryptoProtection', 'Cryptographic profile', 'Kryptografisches Profil'), cryptoProfile);
        }

        if (meter.matchedModel)
            field('matchedModel', t('matchedModel', 'Matched device model', 'Zugeordnetes Gerätemodell'), meter.matchedModel);
        if (meter.matchedItemIdentifications.length > 0)
            field('matchedSerials', t('matchedSerials', 'Matched identifications', 'Zugeordnete Kennungen'),
                meter.matchedItemIdentifications.join(', '));
        if (meter.matchedFirmwareVersions.length > 0)
            field('matchedFirmware', t('matchedFirmware', 'Matched firmware', 'Zugeordnete Firmware'),
                meter.matchedFirmwareVersions.join(', '));

        field('uncertaintyConsistent', t('uncertaintyConsistent', 'Declared uncertainty vs. DCC', 'Deklarierte Unsicherheit ggü. DCC'),
            meter.uncertaintyConsistent
                ? t('consistent', 'Consistent', 'Konsistent')
                : t('understated', 'Understated', 'Unterschätzt'));

        if (meter.chargeCalibration)
            field('chargeCalibration', t('chargeCalibration', 'Charge calibration', 'Kalibrierung Laden'),
                formatDirectionCalibration(meter.chargeCalibration, bias));
        if (meter.dischargeCalibration)
            field('dischargeCalibration', t('dischargeCalibration', 'Discharge calibration', 'Kalibrierung Entladen'),
                formatDirectionCalibration(meter.dischargeCalibration, bias));
        if (meter.v2gRoundTripBiasPercent)
            field('v2gBias', t('v2gBias', 'V2G round-trip bias', 'V2G-Rundlaufabweichung'), meter.v2gRoundTripBiasPercent);
        if (meter.cableResistance)
            field('cableResistance', t('cableResistance', 'Calibrated 4-wire loop resistance', 'Kalibrierter 4-Leiter-Schleifenwiderstand'),
                meter.cableResistance);

        if (meter.rangeViolations.length > 0) {
            const violations = meter.rangeViolations
                .map(v => `${quantity(v.quantity)}: ${v.observed} [${v.calibratedMin} .. ${v.calibratedMax}]`)
                .join('; ');
            field('rangeViolations', t('rangeViolations', 'Operating range violations', 'Betriebsbereichsverletzungen'), violations);
        } else if (meter.rangeViolationsCount > 0) {
            field('rangeViolations', t('rangeViolations', 'Operating range violations', 'Betriebsbereichsverletzungen'),
                String(meter.rangeViolationsCount));
        }

        findings(card, t('findings', 'DCC findings', 'DCC-Prüfhinweise'), meter.findingCodes);
    }

    for (const balance of [model.chargeBalance, model.dischargeBalance]) {
        if (!balance) continue;
        const card = root.appendChild(doc.createElement('section'));
        card.className = 'dccEnergyBalance';
        card.setAttribute('data-direction', balance.direction);
        card.setAttribute('data-decision', balance.decision);
        const dirTitle = balance.direction === 'charge'
            ? t('balanceCharge', 'DCC-backed energy balance · Charging (1.8.0)', 'DCC-gestützte Energiebilanz · Laden (1.8.0)')
            : t('balanceDischarge', 'DCC-backed energy balance · Discharging / V2G (2.8.0)', 'DCC-gestützte Energiebilanz · Entladen / V2G (2.8.0)');
        card.appendChild(doc.createElement('h5')).textContent = dirTitle;

        const list = card.appendChild(doc.createElement('dl'));
        const field = (key: string, label: string, value: string | null | undefined): void => {
            list.appendChild(doc.createElement('dt')).textContent = label;
            const dd = list.appendChild(doc.createElement('dd'));
            dd.setAttribute('data-field', key);
            dd.textContent = value ?? unavailable();
        };

        if (balance.stationMeterId)
            field('stationMeterId', t('stationMeter', 'Station meter', 'Stationszähler'), balance.stationMeterId);
        if (balance.vehicleMeterId)
            field('vehicleMeterId', t('vehicleMeter', 'Vehicle meter', 'Fahrzeugzähler'), balance.vehicleMeterId);
        field('stationDCCTrusted', t('stationDCCTrusted', 'Station DCC trusted', 'Stations-DCC vertrauenswürdig'),
            yesNo(balance.stationDCCTrusted));
        field('vehicleDCCTrusted', t('vehicleDCCTrusted', 'Vehicle DCC trusted', 'Fahrzeug-DCC vertrauenswürdig'),
            yesNo(balance.vehicleDCCTrusted));
        field('residual', t('residual', 'Calculated residual', 'Berechnetes Residuum'), balance.residual);
        if (options.energyBalancePolicy) {
            field('tolerance', t('tolerance', 'Tolerance', 'Toleranz'), options.energyBalancePolicy.tolerance);
            field('coverageFactor', t('coverageFactor', 'Coverage factor k', 'Erweiterungsfaktor k'),
                options.energyBalancePolicy.coverageFactor);
        }
        field('combinedStandardUncertainty',
            t('standardUncertainty', 'Combined standard uncertainty', 'Kombinierte Standardmessunsicherheit'),
            balance.combinedStandardUncertainty);
        field('expandedUncertainty',
            t('expandedUncertainty', 'Expanded uncertainty', 'Erweiterte Messunsicherheit'),
            balance.expandedUncertainty);
        const [decEn, decDe] = decisionLabels[balance.decision];
        field('decision', t('guardBandDecision', 'Guard-band decision', 'Entscheidung mit Schutzabstand'),
            t('decision.' + balance.decision, decEn, decDe));
        field('reason', t('reason', 'Reason', 'Begründung'), balance.reason);
        if (balance.estimatedStationSystematicBiasKWh)
            field('stationSystematicBias',
                t('stationSystematicBias', 'Estimated station systematic bias', 'Geschätzte systematische Stationsabweichung'),
                balance.estimatedStationSystematicBiasKWh);
        if (balance.biasCorrectedResidualKWh)
            field('biasCorrectedResidual',
                t('biasCorrectedResidual', 'Bias-corrected residual', 'Abweichungsbereinigtes Residuum'),
                balance.biasCorrectedResidualKWh);

        findings(card, t('findings', 'DCC findings', 'DCC-Prüfhinweise'), balance.findingCodes);
    }

    if (model.connectorCheck) {
        const check = model.connectorCheck;
        const card = root.appendChild(doc.createElement('section'));
        card.className = 'dccConnectorCheck';
        card.setAttribute('data-status', check.status);
        card.appendChild(doc.createElement('h5')).textContent = t(
            'connectorHeading',
            '4-wire DC cable and HPC connector resistance check',
            '4-Leiter-DC-Kabel- und HPC-Steckerwiderstandsprüfung'
        );
        const list = card.appendChild(doc.createElement('dl'));
        const field = (key: string, label: string, value: string): void => {
            list.appendChild(doc.createElement('dt')).textContent = label;
            const dd = list.appendChild(doc.createElement('dd'));
            dd.setAttribute('data-field', key);
            dd.textContent = value;
        };
        const [connEn, connDe] = connectorLabels[check.status];
        field('connectorStatus', t('connectorStatus', 'Connector status', 'Steckerstatus'),
            t('connector.' + check.status, connEn, connDe));
        field('calibratedResistance', t('calibratedResistance', 'Calibrated loop resistance', 'Kalibrierter Schleifenwiderstand'),
            check.calibratedResistance);
        field('observedResistance', t('observedResistance', 'Observed loop resistance', 'Beobachteter Schleifenwiderstand'),
            check.observedResistance);
        field('excessResistance', t('excessResistance', 'Excess resistance (Ω)', 'Mehrwiderstand (Ω)'),
            check.excessResistanceOhm);
        if (check.peakExcessHeatPowerWatts)
            field('peakExcessHeatPower', t('peakExcessHeatPower', 'Peak uncompensated contact heat power', 'Unkompensierte Spitzen-Kontaktwärmeleistung'),
                check.peakExcessHeatPowerWatts);
        if (check.estimatedUncompensatedLossKWh)
            field('uncompensatedLoss', t('uncompensatedLoss', 'Estimated uncompensated energy loss', 'Geschätzter unkompensierter Energieverlust'),
                check.estimatedUncompensatedLossKWh);
    }

    findings(root, t('sessionFindings', 'Session DCC findings', 'Sitzungsweite DCC-Prüfhinweise'), model.findingCodes);
    return root;
}

/**
 * The code always stays visible, so a reader can cite it. The explanation comes from the host's
 * `localize`, which resolves Core's bare `i18n.json` keys (`DCC_*`); GUI prose stays out of Core.
 */
function appendFindingCodes(parent: HTMLElement, doc: Document, headingText: string, codes: readonly string[],
                            localize: IEVRenderOptions['localize']): void {
    if (codes.length === 0) return;
    const block = parent.appendChild(doc.createElement('div'));
    block.className = 'dccFindingsBlock';
    block.appendChild(doc.createElement('h6')).textContent = headingText;
    const ul = block.appendChild(doc.createElement('ul'));
    ul.className = 'dccFindings';
    for (const code of codes) {
        const item = ul.appendChild(doc.createElement('li'));
        item.setAttribute('data-code', code);
        item.appendChild(doc.createElement('code')).textContent = code;
        const text = localize?.(code);
        if (text !== undefined && text !== '' && text !== code)
            item.appendChild(doc.createTextNode(' ' + text));
    }
}

/** Read the policy and the indexed session from the same report. Never join by EVSE or meter ID. */
export function renderReportDCCVerification(report: {
    readonly policy: {
        readonly energyBalance?: IEVRenderOptions['energyBalancePolicy'];
        readonly dccTrustSha256?: string;
    };
    readonly sessions: readonly Pick<IVerificationReportSession, 'dccVerification' | 'energyBalances'>[];
}, index: number, doc: Document, options: Omit<IEVRenderOptions, 'energyBalancePolicy'> = {}): HTMLElement {
    const session = report.sessions[index];
    if (!session) throw new RangeError('Unknown verification report session');
    const root = doc.createElement('section');
    root.className = 'dccReportVerification';
    if (!session.dccVerification) {
        // Without a DCC trust policy the report has no DCC block; name what the record declared.
        const claims = reportDeclaredDCCs(session);
        if (claims.length) root.appendChild(renderUnverifiedDCCNotice(claims, doc, options));
        return root;
    }
    const policy = report.policy.energyBalance;
    root.appendChild(renderDCCVerificationView(
        session.dccVerification,
        doc,
        { ...options, ...(policy ? { energyBalancePolicy: policy } : {}) }
    ));
    return root;
}
