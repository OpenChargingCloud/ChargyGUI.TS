import type { IChargingSession, ISessionVerificationDimensions, IVerificationReportSession } from '@open-charging-cloud/chargy-core';
import type { IEVRenderOptions } from './evLocalization.js';
import { renderSessionNotices } from './sessionNotices.js';

export type SessionDimensions = ISessionVerificationDimensions;
export type SessionVerificationInput = IChargingSession | IVerificationReportSession;

export function sessionDimensions(session: IChargingSession): SessionDimensions | undefined {
    return session.verificationResult?.dimensions;
}

const labels: Record<string, readonly [string, string]> = {
    heading: ['Session verification', 'Prüfung des Ladevorgangs'],
    unavailable: ['No separate verification results available', 'Keine getrennten Prüfergebnisse verfügbar'],
    format: ['Format', 'Format'], signature: ['Signature', 'Signatur'],
    signatureScope: ['Signature scope', 'Signaturumfang'], documents: ['Signed OCMF documents', 'Signierte OCMF-Dokumente'],
    validReadings: ['Valid readings', 'Gültige Messwerte'], invalidReadings: ['Invalid readings', 'Ungültige Messwerte'],
    uncheckedReadings: ['Unchecked readings', 'Ungeprüfte Messwerte'],
    publicKey: ['Public key', 'Öffentlicher Schlüssel'], keyTrust: ['Key authorization', 'Schlüsselautorisierung'],
    completeness: ['Completeness', 'Vollständigkeit'], timestampOrder: ['Time order', 'Zeitfolge'],
    totalEnergyPlausibility: ['Energy plausibility', 'Energieplausibilität'], ev: ['Vehicle', 'Fahrzeug'],
    charge: ['Charging balance', 'Ladebilanz'], discharge: ['Discharging balance', 'Entladebilanz'],
    'not-evaluated': ['Not evaluated', 'Nicht geprüft'], valid: ['Valid', 'Gültig'], invalid: ['Invalid', 'Ungültig'],
    recognized: ['Recognized', 'Erkannt'], session: ['Session', 'Ladevorgang'], readings: ['Readings', 'Messwerte'],
    unknown: ['Unknown', 'Unbekannt'], partial: ['Partial', 'Teilweise'], used: ['Used', 'Verwendet'],
    verified: ['Verified', 'Bestätigt'], missing: ['Missing', 'Fehlt'], unsupported: ['Unsupported', 'Nicht unterstützt'],
    complete: ['Complete', 'Vollständig'], incomplete: ['Incomplete', 'Unvollständig'],
    increasing: ['Increasing', 'Aufsteigend'], 'non-increasing': ['Non-increasing', 'Nicht aufsteigend'],
    plausible: ['Plausible', 'Plausibel'], implausible: ['Implausible', 'Unplausibel'],
    withinTolerance: ['Within tolerance', 'Innerhalb der Toleranz'], deviation: ['Deviation', 'Abweichung'],
    unsigned: ['Unsigned', 'Unsigniert'], warning: ['Warning', 'Warnung'], revoked: ['Revoked', 'Widerrufen'],
    conflict: ['Conflict', 'Konflikt'], ambiguous: ['Ambiguous', 'Mehrdeutig'],
    'invalid-evidence': ['Invalid evidence', 'Ungültiger Nachweis'], 'current-only': ['Current only', 'Nur aktuell bestätigt'],
    'insufficient-quorum': ['Insufficient quorum', 'Quorum nicht erreicht'],
    'evidence-expired': ['Evidence expired', 'Nachweis abgelaufen'], 'key-conflict': ['Key conflict', 'Schlüsselkonflikt'],
    'identity-conflict': ['Identity conflict', 'Identitätskonflikt'], 'record-conflict': ['Record conflict', 'Datensatzkonflikt'],
    'invalid-signature': ['Invalid signature', 'Ungültige Signatur']
};

function documentCount(input: SessionVerificationInput, dimensions: SessionDimensions): number | undefined {
    const documents = new Set<string>();
    for (const series of input.measurements ?? []) {
        if ('readings' in series) {
            for (const reading of series.readings)
                if (reading.ocmf?.documentSha256) documents.add(reading.ocmf.documentSha256);
        } else {
            for (const value of series.values) {
                const doc = 'ocmfDocument' in value ? value.ocmfDocument : undefined;
                if (doc && typeof doc === 'object' && 'raw' in doc && typeof doc.raw === 'string') documents.add(doc.raw);
            }
        }
    }
    if (documents.size > 0) return documents.size;
    const evidence = dimensions.keyEvidence?.documents;
    return evidence ? new Set(evidence.map(item => item.documentSha256)).size : undefined;
}

/**
 * Present the verifier's independent findings without deriving an overall verdict. Errors and
 * warnings of a verified session follow as notices; a report carries only their number.
 */
export function renderSessionVerificationView(input: SessionVerificationInput, doc: Document,
                                              options: IEVRenderOptions = {}): HTMLElement {
    const root = doc.createElement('section');
    root.className = 'sessionVerification';
    const label = (key: string): string => {
        const name = 'sessionVerification.' + key;
        const localized = options.localize?.(name);
        return localized && localized !== name ? localized :
            Object.hasOwn(labels, key) ? labels[key]?.[options.language?.startsWith('de') ? 1 : 0] ?? key : key;
    };
    root.appendChild(doc.createElement('h4')).textContent = label('heading');
    const d = 'dimensions' in input ? input.dimensions : sessionDimensions(input);
    const notices = 'dimensions' in input ? undefined : renderSessionNotices(input, doc, options);
    if (!d) {
        root.appendChild(doc.createElement('p')).textContent = label('unavailable');
        if (notices) root.appendChild(notices);
        return root;
    }
    const list = root.appendChild(doc.createElement('dl'));
    function row(name: string, value: string | number): void {
        list.appendChild(doc.createElement('dt')).textContent = label(name);
        const dd = list.appendChild(doc.createElement('dd'));
        dd.setAttribute('data-dimension', name);
        dd.setAttribute('data-value', String(value));
        dd.textContent = typeof value === 'string' ? label(value) : String(value);
    }
    row('format', d.format);
    row('signatureScope', d.signatureScope);
    row('signature', d.signature);
    const count = documentCount(input, d);
    if (count !== undefined) row('documents', count);
    row('validReadings', d.readings.valid);
    row('invalidReadings', d.readings.invalid);
    row('uncheckedReadings', d.readings.notEvaluated);
    row('publicKey', d.publicKey);
    row('keyTrust', d.keyTrust);
    row('completeness', d.completeness);
    row('timestampOrder', d.timestampOrder);
    row('totalEnergyPlausibility', d.totalEnergyPlausibility);
    row('ev', d.ev);
    row('charge', d.evReconciliation.charge);
    row('discharge', d.evReconciliation.discharge);
    if (notices) root.appendChild(notices);
    return root;
}
