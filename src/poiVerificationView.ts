import type { CheckpointDecision } from './poiVerification.js';
import { verificationFailure } from './poiVerification.js';

export function renderPOIFailure(body: HTMLElement, error: unknown, failureLabel = 'poiVerificationFailed',
    localize: (key: string) => string = key => key, language = 'en'): void {
    const { incomplete, detail, code } = verificationFailure(error, language);
    const doc = body.ownerDocument;
    const de = language.toLowerCase().startsWith('de');
    const text = (key: string, fallback: string): string => {
        const label = localize(key);
        return label && label !== key ? label : fallback;
    };
    body.setAttribute('data-state', incomplete ? 'warning' : 'invalid');
    body.appendChild(doc.createElement('p')).textContent = incomplete
        ? text('poiIncomplete', de ? 'Prüfung nicht abgeschlossen' : 'Verification incomplete')
        : text(failureLabel, de ? 'Prüfung fehlgeschlagen' : 'Verification failed');
    const details = body.appendChild(doc.createElement('details'));
    details.appendChild(doc.createElement('summary')).textContent =
        text('poiDiagnostics', de ? 'Diagnose' : 'Diagnostics') + (code ? ' · ' + code : '');
    details.appendChild(doc.createElement('pre')).textContent = detail;
}

export function renderCheckpointPolicy(body: HTMLElement, decision: CheckpointDecision,
    witnessedBy: readonly string[], language: string): void {
    const de = language.startsWith('de');
    const p = body.appendChild(body.ownerDocument.createElement('p'));
    p.className = 'poiCheckpointPolicy';
    const witnesses = new Set(witnessedBy).size;
    const label = de ? 'Checkpoint-Zeugen' : 'Checkpoint witnesses';
    const parts = [
        label + ' ' + String(witnesses),
        (de ? 'erforderlich ' : 'required ') + String(decision.requiredWitnesses),
        decision.required ? (de ? 'Veröffentlichung erforderlich' : 'Publication required')
            : (de ? 'Veröffentlichung optional' : 'Publication optional')
    ];
    if (!decision.satisfied) {
        parts.push(de ? 'Bedingungen nicht erfüllt' : 'Conditions not met');
        p.setAttribute('data-state', decision.required ? 'invalid' : 'warning');
    }
    p.textContent = parts.join(' · ');
}
