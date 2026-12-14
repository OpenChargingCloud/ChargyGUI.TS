import { renderCheckpointPolicy, renderPOIFailure } from './poiVerificationView.js';
import {renderPOIConsistency} from './poiConsistencyView.js';
import type {VersionComparison} from '@open-charging-cloud/wwcp-poi';
import type { HistoricalMeterVerification } from '@open-charging-cloud/wwcp-poi';
import type { IHistoricalOCMFResult, IMeasurementValue } from '@open-charging-cloud/chargy-core';
import { renderSecurityFingerprint } from './securityFingerprintView.js';
import { renderMeterKeyProvenance } from './meterKeyProvenance.js';
import { clearElement } from './domHelpers.js';

export interface HistoricalSessionCheck {
    readonly consistency?:VersionComparison;
    readonly evidence: HistoricalMeterVerification;
    readonly readings: IHistoricalOCMFResult;
}
export interface HistoricalSessionActions {
    readonly check: (policyId: string, signal: AbortSignal) => Promise<HistoricalSessionCheck>;
    readonly save: (policyId: string, signal: AbortSignal) => Promise<void>;
    readonly showReading: (value: IMeasurementValue) => void;
}

export class HistoricalSessionPanel {
    private controller: AbortController | null = null;
    public constructor(private readonly root: HTMLElement, private readonly actions: HistoricalSessionActions,
        private readonly localize: (key: string) => string, private readonly language: string) { root.className = 'historicalSession'; }
    public dispose(): void { this.controller?.abort(); this.controller = null; }
    public async check(policyId: string): Promise<void> {
        const document = this.root.ownerDocument;
        this.dispose(); clearElement(this.root);
        this.root.appendChild(document.createElement('h4')).textContent = this.localize('poiHistoryTitle');
        if (policyId === '') { this.root.appendChild(document.createElement('p')).textContent = this.localize('poiChoosePolicy'); return; }
        const controller = new AbortController(); this.controller = controller;
        const body = this.root.appendChild(document.createElement('div')); body.className = 'historicalSessionResult'; body.setAttribute('data-state','pending');
        body.setAttribute('role','status'); body.textContent = this.localize('poiHistoryChecking');
        try {
            const checked = await this.actions.check(policyId,controller.signal); controller.signal.throwIfAborted();
            clearElement(body);
            const icons = { valid: '✅ ', invalid: '❌ ', warning: '⏳ ' };
            const row = (key: string, state: keyof typeof icons): void => {
                const p = body.appendChild(document.createElement('p'));
                p.setAttribute('data-state',state);
                p.textContent = icons[state] + this.localize(key);
            };
            if(checked.consistency!==undefined)body.appendChild(renderPOIConsistency(checked.consistency,this.localize));
            const {checks} = checked.readings;
            const {versions} = checked.evidence;
            const statuses = new Set(checks.map(check => check.status));
            // Identity/record conflicts can terminate before any cryptographic check.
            const invalidSignature = checks.some(check => check.status === 'invalid-signature' ||
                (check.status === 'key-conflict' && check.signatureCount > 0 && !check.signaturesValid));
            const signaturesValid = checks.length > 0 && checked.readings.signaturesValid;
            if (invalidSignature) row('poiMeterSignatureFailed','invalid');
            else if (signaturesValid) row('poiHistorySignaturesValid','valid');
            else row('documentSignaturesNotVerifiedLabel','warning');
            const association = checks.length > 0 && checks.every(check => check.historicalAssociation === 'rno-attested-at-reading-times');
            row(association ? 'poiHistoryAssociationValid' : 'poiHistoryAssociationUnproven',association ? 'valid' : 'warning');
            if (statuses.has('identity-conflict')) row('poiMeterIdentityConflict','invalid');
            if (statuses.has('record-conflict')) row('poiMeterRecordConflict','invalid');
            if (statuses.has('key-conflict')) row('poiMeterKeyConflict','warning');
            if (statuses.has('unsupported')) row('poiMeterUnsupported','warning');
            if (statuses.has('evidence-expired')) row('poiMeterEvidenceExpired','warning');
            const inclusion = versions.length > 0 && versions.every(version => version.publication !== 'missing');
            const policy = checked.evidence.checkpointPolicy;
            const invalid = (policy.required && !policy.satisfied) || invalidSignature || statuses.has('identity-conflict') || statuses.has('record-conflict') || checked.consistency?.accepted === false;
            const verified = checked.readings.status === 'verified' && signaturesValid && association && inclusion && policy.satisfied;
            body.setAttribute('data-state', invalid ? 'invalid' : verified ? 'valid' : 'warning');
            row(inclusion ? 'poiHistoryInclusionValid' : 'poiHistoryInclusionMissing',inclusion ? 'valid' : 'warning');
            const witnessed = versions.length > 0 && versions.every(version => version.publication === 'witnessed-checkpoint');
            row(witnessed ? 'poiHistoryWitnessed' : 'poiHistoryWitnessMissing',witnessed ? 'valid' : 'warning');
            for (const version of versions)
                renderCheckpointPolicy(body, policy, version.witnessedBy, this.language);
            body.appendChild(document.createElement('p')).textContent = this.localize('poiHistoryTimeLimit');
            const details = body.appendChild(document.createElement('details'));
            details.appendChild(document.createElement('summary')).textContent = this.localize('poiHistoryDetails');
            details.appendChild(document.createElement('p')).textContent =
                this.localize('poiMeterDocumentCount') + ' ' + String(checked.readings.signatureCount) + ' · ' +
                this.localize('poiMeterReadingCount') + ' ' + String(checked.readings.measurementCount);
            details.appendChild(document.createElement('p')).textContent = `${this.localize('poiCheckedAt')}: ${new Date(checked.evidence.checkedAt).toLocaleString(this.language)}`;
            for (const binding of checked.evidence.bindings) {
                details.appendChild(document.createElement('p')).textContent = `${binding.evseId} · ${binding.meterSerialNumber} · ${binding.evidence.measurementTimes.map(time => new Date(time).toLocaleString(this.language)).join(', ')}`;
                details.appendChild(document.createElement('p')).textContent = `${this.localize('poiCommit')}: ${binding.evidence.commitId}`;
                details.appendChild(renderSecurityFingerprint(binding.key.id,this.localize,document));
                for (const provenance of renderMeterKeyProvenance(binding,this.localize,this.language,document))
                    details.appendChild(provenance);
            }
            details.appendChild(document.createElement('pre')).textContent = JSON.stringify(checked.evidence.versions,null,2);
            for (const check of checked.readings.checks) {
                details.appendChild(document.createElement('p')).textContent = check.detail;
                for (const session of check.record?.chargingSessions ?? []) for (const measurement of session.measurements ?? []) for (const value of measurement.values) {
                    const button = details.appendChild(document.createElement('button')); button.type = 'button';
                    button.textContent = `${new Date(value.timestamp).toLocaleString(this.language)} · ${value.value.toString()} ${measurement.unit ?? ''}`;
                    button.onclick = (): void => { this.actions.showReading(value); };
                }
            }
            const save = body.appendChild(document.createElement('button')); save.type = 'button'; save.setAttribute('data-action','save-evidence');
            save.textContent = this.localize('poiHistorySave');
            let saveError: HTMLElement | null = null;
            save.onclick = (): void => {
                saveError?.remove(); saveError = null;
                save.disabled = true;
                void this.actions.save(policyId,controller.signal).then(() => {
                    if (!controller.signal.aborted) save.textContent = this.localize('poiHistorySaved');
                }).catch(() => {
                    if (controller.signal.aborted) return;
                    save.disabled = false;
                    saveError = body.appendChild(document.createElement('p')); saveError.setAttribute('role','alert');
                    saveError.textContent = this.localize('poiHistorySaveFailed');
                });
            };
        }
        catch (error) {
            if (controller.signal.aborted) return;
            clearElement(body);
            renderPOIFailure(body, error, 'poiHistoryFailed', this.localize, this.language);
        }
    }
}
