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
    collectSessionDeclaredDCCs,
    type IChargingSession,
    type IDualCTRMergeResult,
    type IEVSessionVerificationResult
} from "@open-charging-cloud/chargy-core";
import { clearElement } from "./domHelpers.js";
import { declaredDCCs, renderDCCVerificationView, renderUnverifiedDCCNotice } from "./dccVerificationView.js";
import { resolveEVLabel, type IEVRenderOptions } from "./evLocalization.js";
import {
    renderEVClockComparisonView,
    renderEVConfirmationsView,
    renderEVMeasurementSeriesView,
    renderEVReconciliationView,
    renderEVScheduledReadingsView,
    renderEVStatusBadge
} from "./evVerificationViews.js";


export interface IDualCTRMergeRenderOptions extends IEVRenderOptions {
    /** Optional action invoked when the user clicks "Inspect merged CTR". */
    readonly onOpenMergedCTR?: (mergedCTR: unknown) => void;
}

/**
 * Renders a compact summary badge for a charging session header showing the
 * overall EV verification state and any vehicle rejection count.
 */
export function renderEVSessionSummaryBadge(
    result:   IEVSessionVerificationResult,
    doc:      Document,
    options?: IEVRenderOptions
): HTMLSpanElement {

    const rejectedCount = (result.evConfirmationResults ?? []).filter(c => c.decision === "rejected").length;
    const baseLabel     = resolveEVLabel("evSummaryStatus", options);
    const suffix        = rejectedCount > 0
        ? ` · ${String(rejectedCount)} ${resolveEVLabel("evDecisionRejected", options)}`
        : "";

    const badge = renderEVStatusBadge(result.status, doc, options, `${baseLabel}${suffix}`);
    badge.className = "evSessionSummaryBadge";
    badge.setAttribute("data-rejected-count", String(rejectedCount));
    return badge;

}

/**
 * Drop-in DOM panel rendering all CTR-EV verification views for a single
 * `IChargingSession` (confirmations, reconciliation, EV measurement series,
 * clock-offset time series, scheduled readings, and Control Pilot events).
 *
 * When a session carries no EV extension data (`verificationResult === undefined`),
 * the panel clears its root and stays empty so station-only CTRs remain untouched.
 */
export class EVSessionPanel {

    public constructor(
        private readonly root:    HTMLElement,
        private readonly options: IEVRenderOptions = {}
    ) {
        this.root.className = "evSessionPanel";
    }

    public clear(): void {
        clearElement(this.root);
        this.root.removeAttribute("data-state");
    }

    public render(
        session:            IChargingSession,
        verificationResult: IEVSessionVerificationResult | undefined = session.evVerificationResult
    ): void {

        clearElement(this.root);
        if (verificationResult === undefined) {
            this.root.removeAttribute("data-state");
            return;
        }

        const doc = this.root.ownerDocument;
        this.root.setAttribute("data-state", verificationResult.status);

        const header = doc.createElement("header");
        header.className = "evPanelHeader";
        const title = doc.createElement("h3");
        title.textContent = resolveEVLabel("evPanelTitle", this.options);
        header.appendChild(title);
        header.appendChild(renderEVSessionSummaryBadge(verificationResult, doc, this.options));
        this.root.appendChild(header);

        // 1. Confirmations first so any vehicle rejection is immediately visible
        const confirmationResults = verificationResult.evConfirmationResults ?? [];
        if ((session.evConfirmations?.length ?? 0) > 0 && confirmationResults.length > 0) {
            this.root.appendChild(
                renderEVConfirmationsView(
                    session.evConfirmations ?? [],
                    confirmationResults,
                    doc,
                    this.options
                )
            );
        }

        // 2. Energy reconciliation (V2G charge/discharge + auxiliary) & Control Pilot milestones
        if (verificationResult.reconciliationResult !== undefined || verificationResult.controlPilotResult !== undefined) {
            this.root.appendChild(
                renderEVReconciliationView(
                    verificationResult.reconciliationResult,
                    verificationResult.controlPilotResult,
                    doc,
                    this.options
                )
            );
        }

        // 2b. PTB Digital Calibration Certificates (DCC v3.4.0 / mCBOR-DCC). Since Core 0.27.0 they
        //     are checked whenever the record declares one, laboratory keys or not; only a host that
        //     switched the check off (dccTrust: null) gets no result, and then they are named as unchecked.
        if (verificationResult.dccVerification !== undefined) {
            this.root.appendChild(
                renderDCCVerificationView(
                    verificationResult.dccVerification,
                    doc,
                    this.options
                )
            );
        } else {
            // Core names the declared certificates of station and vehicle meters from the record;
            // without the record only the vehicle meters of the EV result are known.
            const claims = session.ctr !== undefined
                ? collectSessionDeclaredDCCs(session, session.ctr)
                : declaredDCCs(verificationResult);
            if (claims.length > 0)
                this.root.appendChild(renderUnverifiedDCCNotice(claims, doc, this.options));
        }

        // 3. EV measurement series
        const evSeriesList = session.evMeasurements ?? [];
        if (evSeriesList.length > 0 && verificationResult.evMeasurementResults.length > 0) {
            const group = doc.createElement("section");
            group.className = "evMeasurementsGroup";
            const heading = doc.createElement("h4");
            heading.textContent = resolveEVLabel("evMeasurementsTitle", this.options);
            group.appendChild(heading);

            for (let i = 0; i < evSeriesList.length; i++) {
                const series = evSeriesList[i];
                const res    = verificationResult.evMeasurementResults[i];
                if (series !== undefined && res !== undefined)
                    group.appendChild(renderEVMeasurementSeriesView(series, res, doc, this.options));
            }
            this.root.appendChild(group);
        }

        // 4. Clock comparison time series
        const clockSeriesList = session.clockComparisons ?? [];
        if (clockSeriesList.length > 0 && verificationResult.clockComparisonResults.length > 0) {
            const group = doc.createElement("section");
            group.className = "evClockComparisonsGroup";
            const heading = doc.createElement("h4");
            heading.textContent = resolveEVLabel("evClockComparisonsTitle", this.options);
            group.appendChild(heading);

            for (let i = 0; i < clockSeriesList.length; i++) {
                const series = clockSeriesList[i];
                const res    = verificationResult.clockComparisonResults[i];
                if (series !== undefined && res !== undefined) {
                    group.appendChild(
                        renderEVClockComparisonView(
                            series,
                            res,
                            doc,
                            this.options,
                            i === 0 ? verificationResult.stationToMeterOffset : undefined
                        )
                    );
                }
            }
            this.root.appendChild(group);
        }

        // 5. Scheduled signed meter reading requests
        const scheduledList    = session.scheduledReadingRequests ?? [];
        const scheduledResults = verificationResult.scheduledReadingResults ?? [];
        if (scheduledList.length > 0 && scheduledResults.length > 0) {
            this.root.appendChild(
                renderEVScheduledReadingsView(
                    scheduledList,
                    scheduledResults,
                    doc,
                    this.options
                )
            );
        }

    }

}

/**
 * Renders the result of `reconcileDualCTRs(stationCTR, vehicleCTR)`,
 * surfacing omitted vehicle rejections (`DUAL_CTR_OMITTED_REJECTION`) and
 * conflicting station readings (`DUAL_CTR_STATION_READING_CONFLICT`) as
 * high-visibility alerts.
 */
export function renderDualCTRMergeView(
    mergeResult: IDualCTRMergeResult,
    doc:         Document,
    options?:    IDualCTRMergeRenderOptions
): HTMLElement {

    const section = doc.createElement("section");
    section.className = "evDualCTRMergeView";
    section.setAttribute("data-state", mergeResult.status);

    const header = doc.createElement("header");
    header.className = "evSectionHeader";
    const title = doc.createElement("h3");
    title.textContent = resolveEVLabel("evDualCTRTitle", options);
    header.appendChild(title);
    header.appendChild(renderEVStatusBadge(mergeResult.status, doc, options));
    section.appendChild(header);

    const totalOmitted = mergeResult.sessionComparisons.reduce(
        (sum, cmp) => sum + cmp.omittedRejectionIds.length,
        0
    );
    const totalConflicts = mergeResult.sessionComparisons.reduce(
        (sum, cmp) => sum + cmp.conflictingStationReadings.length,
        0
    );
    const totalConfirmConflicts = mergeResult.sessionComparisons.reduce(
        (sum, cmp) => sum + (cmp.confirmationConflicts?.length ?? 0),
        0
    );

    if (totalOmitted > 0) {
        const hasProvenOmitted = mergeResult.sessionComparisons.some(
            cmp => cmp.findings.some(f => f.code === "DUAL_CTR_OMITTED_REJECTION" && f.severity === "error")
        );
        const alert = doc.createElement("p");
        alert.className = "evDualCTROmittedAlert";
        alert.setAttribute("role", "alert");
        alert.setAttribute("data-state", hasProvenOmitted ? "invalid" : "warning");
        const ids = mergeResult.sessionComparisons.flatMap(c => c.omittedRejectionIds);
        alert.textContent = `${hasProvenOmitted ? "❌" : "⚠️"} ${resolveEVLabel("evOmittedRejectionAlert", options)} (${ids.join(", ")})`;
        section.appendChild(alert);
    }

    if (totalConflicts > 0) {
        const alert = doc.createElement("p");
        alert.className = "evDualCTRConflictAlert";
        alert.setAttribute("role", "alert");
        alert.setAttribute("data-state", "invalid");
        alert.textContent = `❌ ${resolveEVLabel("evStationConflictAlert", options)} (${String(totalConflicts)})`;
        section.appendChild(alert);
    }

    if (totalConfirmConflicts > 0) {
        const alert = doc.createElement("p");
        alert.className = "evDualCTRConfirmationConflictAlert";
        alert.setAttribute("role", "alert");
        alert.setAttribute("data-state", "invalid");
        const ids = mergeResult.sessionComparisons.flatMap(c => (c.confirmationConflicts ?? []).map(cf => cf.confirmationId));
        alert.textContent = `❌ ${resolveEVLabel("evConfirmationConflictAlert", options)} (${ids.join(", ")})`;
        section.appendChild(alert);
    }

    if (totalOmitted === 0 && totalConflicts === 0 && totalConfirmConflicts === 0 && mergeResult.status === "valid") {
        const ok = doc.createElement("p");
        ok.className = "evDualCTRConsistent";
        ok.setAttribute("data-state", "valid");
        ok.textContent = `✅ ${resolveEVLabel("evDualCTRConsistent", options)}`;
        section.appendChild(ok);
    }

    for (const cmp of mergeResult.sessionComparisons) {
        if (cmp.findings.length === 0)
            continue;
        const details = doc.createElement("details");
        details.className = "evDualCTRSessionDetails";
        const summary = doc.createElement("summary");
        summary.textContent = `${cmp.sessionId} (${String(cmp.findings.length)})`;
        details.appendChild(summary);
        const ul = doc.createElement("ul");
        for (const f of cmp.findings) {
            const li = doc.createElement("li");
            li.setAttribute("data-severity", f.severity);
            li.textContent = `[${f.code}] ${f.details}`;
            ul.appendChild(li);
        }
        details.appendChild(ul);
        section.appendChild(details);
    }

    if (options?.onOpenMergedCTR !== undefined) {
        const button = doc.createElement("button");
        button.type = "button";
        button.className = "evOpenMergedCTRButton";
        button.setAttribute("data-action", "open-merged-ctr");
        button.textContent = resolveEVLabel("evOpenMergedCTR", options);
        const callback = options.onOpenMergedCTR;
        button.onclick = (): void => {
            callback(mergeResult.mergedCTR);
        };
        section.appendChild(button);
    }

    return section;

}
