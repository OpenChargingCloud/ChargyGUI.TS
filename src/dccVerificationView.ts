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
    type DCCBindingStatus,
    type DCCContentBasis,
    type DCCSchemaStatus,
    type DCCSignatureIntegrity,
    type DCCSignerTrust,
    type DCCVerificationOutcome,
    type IDCCDeclaredMeterReference,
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
    /** The record embeds the certificate itself (Core's `IDCCDeclaredMeterReference`). */
    readonly hasInlineXml?: boolean;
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
 * Only for a session without its record: with one, Core's `collectSessionDeclaredDCCs` also
 * names the certificates of the station meters.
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
 * Shows certificates the record names but Core did not check. Since Core 0.27.0 that happens only
 * when no check was requested: a report archived without a DCC block (v5 and earlier, made
 * without a DCC trust policy) or a host that switched the check off with `dccTrust: null`.
 * It says so, and keeps every declared value visibly apart from a checked result. The source
 * address is printed, not linked: a link chosen by the record proves nothing.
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
        'The charging record names calibration certificates for these meters. No check of calibration certificates was requested when this result was produced, so they were not checked. The values below are taken from the record and are not authenticated.',
        'Der Ladedatensatz nennt für diese Zähler Kalibrierscheine. Als dieses Ergebnis entstand, war keine Prüfung von Kalibrierscheinen angefordert, deshalb wurden sie nicht geprüft. Die folgenden Angaben stammen aus dem Datensatz und sind nicht authentifiziert.');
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
        if (claim.hasInlineXml === true)
            card.appendChild(doc.createElement('p')).textContent = t('declaredInlineNotice',
                'The record embeds the certificate itself.', 'Der Datensatz enthält den Kalibrierschein selbst.');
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

/**
 * The five independent answers Core 0.27.0 gives for every certificate. Reports up to v5 do not
 * carry them; for those the view shows only the combined outcome, as those reports recorded it.
 */
interface DCCDimensions {
    readonly binding: DCCBindingStatus;
    readonly schema: DCCSchemaStatus;
    readonly signature: DCCSignatureIntegrity;
    readonly signer: DCCSignerTrust;
    readonly contentBasis: DCCContentBasis;
}

interface NormalizedDCCMeter {
    readonly role: 'station' | 'vehicle';
    readonly meterId: string;
    readonly status: DCCVerificationOutcome;
    readonly dimensions: DCCDimensions | null;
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
    readonly declaredMeters: readonly IDCCDeclaredMeterReference[];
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

const bindingLabels: Readonly<Record<DCCBindingStatus, readonly [string, string]>> = {
    match: ['Matches the declared digest', 'Entspricht dem angegebenen Digest'],
    mismatch: ['Does not match the declared digest', 'Entspricht nicht dem angegebenen Digest'],
    undeclared: ['No digest declared', 'Kein Digest angegeben']
};

const schemaLabels: Readonly<Record<DCCSchemaStatus, readonly [string, string]>> = {
    valid: ['Valid', 'Gültig'],
    invalid: ['Invalid', 'Ungültig']
};

const signatureLabels: Readonly<Record<DCCSignatureIntegrity, readonly [string, string]>> = {
    intact: ['Intact', 'Unversehrt'],
    invalid: ['Invalid', 'Ungültig'],
    unsigned: ['Unsigned', 'Unsigniert'],
    // Core gives no single reason: a missing, broken or mismatching certificate, or no key material
    // to check it with. The findings below name the reason.
    notCheckable: ['Could not be checked', 'Nicht prüfbar']
};

const signerLabels: Readonly<Record<DCCSignerTrust, readonly [string, string]>> = {
    trusted: ['Trusted laboratory key', 'Vertrauenswürdiger Laborschlüssel'],
    unknown: ['Unknown signer', 'Unbekannter Unterzeichner'],
    noTrustAnchors: ['No laboratory keys configured', 'Keine Laborschlüssel hinterlegt']
};

const contentBasisLabels: Readonly<Record<DCCContentBasis, readonly [string, string]>> = {
    authenticated: ['Authenticated by a trusted laboratory', 'Durch ein vertrauenswürdiges Labor authentisiert'],
    unauthenticated: ['Not authenticated', 'Nicht authentisiert']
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
        dimensions: { binding: meter.binding, schema: meter.schema, signature: meter.signature,
                      signer: meter.signer, contentBasis: meter.contentBasis },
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
    // v6 records all five or none; a partial set would be a malformed report, shown as none.
    const { binding, schema, signature, signer, contentBasis } = meter;
    const dimensions = binding !== undefined && schema !== undefined && signature !== undefined &&
        signer !== undefined && contentBasis !== undefined
        ? { binding, schema, signature, signer, contentBasis } : null;
    return {
        role: meter.role,
        meterId: meter.meterId,
        status: meter.status,
        dimensions,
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
            declaredMeters: summary.declaredMeters,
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
            declaredMeters: input.declaredMeters ?? [],
            meters: input.meters.map(normalizeReportMeter),
            chargeBalance: normalizeReportBalance(input.balances.charge),
            dischargeBalance: normalizeReportBalance(input.balances.discharge),
            connectorCheck: input.connectorCheck,
            findingCodes: input.findingCodes
        };
    }
    return {
        status: input.status,
        declaredMeters: input.declaredMeters,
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
        'Every declared certificate is checked for its digest, schema and signature, and whether a locally configured calibration laboratory key signed it; then device binding, operating ranges and GUM uncertainty. Only a trusted laboratory key makes its contents authoritative. Unknown signers or range violations grant no calibration authority; calibration checks do not verify tariff or billing calculations.',
        'Jeder angegebene Kalibrierschein wird auf Digest, Schema und Signatur geprüft und darauf, ob ein lokal hinterlegter Kalibrierlabor-Schlüssel ihn signiert hat; danach Gerätebindung, Betriebsbereiche und GUM-Messunsicherheit. Erst ein vertrauenswürdiger Laborschlüssel macht seinen Inhalt maßgeblich. Unbekannte Unterzeichner oder Bereichsüberschreitungen begründen kein Kalibriervertrauen; Kalibrierprüfungen belegen keine Tarif- oder Abrechnungskorrektheit.'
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

    if (model.declaredMeters.length > 0)
        root.appendChild(renderDeclaredMeters(model.declaredMeters, doc, t));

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

        // Without a document there was nothing to check. Core then fills the other fields with fixed
        // placeholders ("undeclared", "invalid", consistent), which read as findings about a certificate
        // nobody has seen, so only the outcome is shown. Archived reports carry the same placeholders.
        const missing = meter.status === 'missing-certificate';
        if (missing) {
            const note = card.insertBefore(doc.createElement('p'), list);
            note.className = 'dccMissingNotice';
            note.textContent = t('missingNotice',
                'The certificate itself was not supplied. Its digest, schema, signature and contents could therefore not be checked.',
                'Der Kalibrierschein selbst liegt nicht vor. Digest, Schema, Signatur und Inhalt konnten deshalb nicht geprüft werden.');
        }

        const dims = meter.dimensions;
        if (dims) card.setAttribute('data-content-basis', dims.contentBasis);
        if (dims && !missing) {
            const answer = (key: string, label: [string, string, string],
                            table: Readonly<Record<string, readonly [string, string]>>, value: string): void => {
                const [en, de] = table[value] ?? [value, value];
                field(key, t(label[0], label[1], label[2]), t(key + '.' + value, en, de));
            };
            answer('binding', ['binding', 'Declared digest', 'Angegebener Digest'], bindingLabels, dims.binding);
            answer('schema', ['schema', 'DCC schema', 'DCC-Schema'], schemaLabels, dims.schema);
            answer('signature', ['signature', 'Signature', 'Signatur'], signatureLabels, dims.signature);
            answer('signer', ['signer', 'Signer', 'Unterzeichner'], signerLabels, dims.signer);
            answer('contentBasis', ['contentBasis', 'Certificate contents', 'Inhalt des Kalibrierscheins'],
                contentBasisLabels, dims.contentBasis);
            // Core shows the descriptive values of every schema-valid certificate. Without a trusted
            // laboratory key behind them they are what the certificate says, not what anyone vouches for.
            if (dims.contentBasis === 'unauthenticated') {
                const note = card.insertBefore(doc.createElement('p'), list);
                note.className = 'dccUnauthenticatedNotice';
                note.textContent = t('unauthenticatedNotice',
                    'No trusted laboratory key stands behind this certificate. The certificate details shown here are what it states; they are not authenticated and grant no calibration authority.',
                    'Hinter diesem Kalibrierschein steht kein vertrauenswürdiger Laborschlüssel. Die hier gezeigten Angaben sind das, was er aussagt; sie sind nicht authentisiert und begründen kein Kalibriervertrauen.');
            }
        }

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

        if (!missing) field('signatures', t('signatures', 'Signature algorithms', 'Signaturalgorithmen'),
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

        if (!missing) field('uncertaintyConsistent', t('uncertaintyConsistent', 'Declared uncertainty vs. DCC', 'Deklarierte Unsicherheit ggü. DCC'),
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
 * What the charging record names, as Core lists it in `declaredMeters`: a claim of the record,
 * printed beside the checked results and never mixed into them. Addresses are text, not links.
 */
function renderDeclaredMeters(declared: readonly IDCCDeclaredMeterReference[], doc: Document,
                              t: (key: string, en: string, de: string) => string): HTMLElement {
    const block = doc.createElement('section');
    block.className = 'dccDeclaredMeters';
    block.appendChild(doc.createElement('h5')).textContent = t('declaredHeading',
        'Certificates named by the charging record', 'Vom Ladedatensatz genannte Kalibrierscheine');
    const list = block.appendChild(doc.createElement('ul'));
    for (const meter of declared) {
        const item = list.appendChild(doc.createElement('li'));
        item.setAttribute('data-role', meter.role);
        item.setAttribute('data-meter', meter.meterId);
        item.appendChild(doc.createTextNode((meter.role === 'station'
            ? t('role.station', 'Station meter', 'Stationszähler')
            : t('role.vehicle', 'Vehicle meter', 'Fahrzeugzähler')) + ' · ' + meter.meterId));
        const parts: [string, string][] = [];
        if (meter.dccHash) parts.push(['declaredDigest', declaredDCCDigest(meter.dccHash)]);
        if (meter.dccUrl) parts.push(['declaredSource', meter.dccUrl]);
        for (const [key, value] of parts) {
            item.appendChild(doc.createTextNode(' · '));
            const code = item.appendChild(doc.createElement('code'));
            code.setAttribute('data-field', key);
            code.textContent = value;
        }
        if (meter.hasInlineXml)
            item.appendChild(doc.createTextNode(' · ' + t('declaredInline',
                'certificate embedded in the record', 'Kalibrierschein im Datensatz eingebettet')));
    }
    if (declared.some(meter => meter.dccUrl))
        block.appendChild(doc.createElement('p')).textContent = t('declaredSourceNote',
            'The address alone proves nothing. Only a certificate checked against a laboratory key does.',
            'Die Adresse allein belegt nichts. Das tut erst ein gegen einen Laborschlüssel geprüfter Kalibrierschein.');
    return block;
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
        // No DCC block: a report up to v5 made without a DCC trust policy, or the check was switched
        // off. Name what the record declared, read from the calibration entries of its balances.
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
