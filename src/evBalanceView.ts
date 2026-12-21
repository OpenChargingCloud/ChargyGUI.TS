import type { IMetrologicalBalance, IVerificationReportSession } from '@open-charging-cloud/chargy-core';
import { declaredDCCDigest } from './dccVerificationView.js';
import { resolveEVLabel, type IEVRenderOptions } from './evLocalization.js';

export type EVMetrologicalBalance = IMetrologicalBalance;

export function renderEVBalanceView(balance: EVMetrologicalBalance, doc: Document,
                                    options: IEVRenderOptions = {}): HTMLElement {
    const { interval, calibration, budget } = balance;
    const label = (key: string): string => resolveEVLabel(key, options);
    const root = doc.createElement('section');
    root.className = 'evBalance';
    root.setAttribute('data-decision', budget.decision);
    root.appendChild(doc.createElement('h5')).textContent = label('evBalanceBudget');
    const list = root.appendChild(doc.createElement('dl'));
    function field(key: string, value: string | null | undefined): void {
        list.appendChild(doc.createElement('dt')).textContent = label(key);
        const dd = list.appendChild(doc.createElement('dd'));
        dd.setAttribute('data-field', key);
        dd.textContent = value ?? label('evBalanceUnavailable');
    }
    field('evBalanceInterval', interval && interval.begin + ' – ' + interval.end);
    field('evResidual', budget.residual);
    field('evBalanceTolerance', options.energyBalancePolicy?.tolerance);
    field('evBalanceFactor', options.energyBalancePolicy?.coverageFactor);
    field('evBalanceStandard', budget.combinedStandardUncertainty);
    field('evBalanceExpanded', budget.expandedUncertainty);
    field('evBalanceDecision', label('evBalance_' + budget.decision));
    field('evBalanceReason', budget.reason);
    field('evBalanceClaim', calibration.declared === null ? null : label(calibration.declared ? 'evBalanceYes' : 'evBalanceNo'));
    // Declared by the record, never checked here: Core reports their verification separately.
    if (calibration.dccHash) field('evBalanceDccHash', declaredDCCDigest(calibration.dccHash));
    if (calibration.dccUrl) field('evBalanceDccUrl', calibration.dccUrl);
    field('evBalanceCalibration', label('evBalance_' + calibration.verification));
    return root;
}

/** Read the policy and the indexed session from the same report. Never join by EVSE or meter ID. */
export function renderReportEnergyBalances(report: {
    readonly policy: { readonly energyBalance?: IEVRenderOptions['energyBalancePolicy'] };
    readonly sessions: readonly Pick<IVerificationReportSession, 'energyBalances'>[];
}, index: number, doc: Document, options: Omit<IEVRenderOptions, 'energyBalancePolicy'> = {}): HTMLElement {
    const session = report.sessions[index];
    if (!session) throw new RangeError('Unknown verification report session');
    const root = doc.createElement('section');
    root.className = 'evReportBalances';
    const policy = report.policy.energyBalance;
    for (const direction of ['charge', 'discharge'] as const) {
        const balance = session.energyBalances?.[direction];
        if (!balance) continue;
        const card = root.appendChild(doc.createElement('section'));
        card.setAttribute('data-direction', direction);
        card.appendChild(doc.createElement('h4')).textContent =
            resolveEVLabel(direction === 'charge' ? 'evDirectionCharge' : 'evDirectionDischarge', options);
        card.appendChild(renderEVBalanceView(balance, doc, { ...options, ...(policy ? { energyBalancePolicy: policy } : {}) }));
    }
    return root;
}
