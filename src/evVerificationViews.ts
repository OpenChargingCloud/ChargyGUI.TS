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

import type {
    EVVerificationStatus,
    IClockComparisonSeries,
    IClockComparisonSeriesVerificationResult,
    ICPSessionEventsVerificationResult,
    IEVConfirmation,
    IEVConfirmationVerificationResult,
    IEVFinding,
    IEVMeasurement,
    IEVMeasurementSeriesVerificationResult,
    IEVReconciliationVerificationResult,
    IScheduledReadingRequest,
    IScheduledReadingVerificationResult
} from "@open-charging-cloud/chargy-core";
import {
    resolveEVLabel,
    resolveI18NString,
    type IEVRenderOptions
} from "./evLocalization.js";
import { renderEVBalanceView } from "./evBalanceView.js";


function statusIcon(status: EVVerificationStatus): string {

    switch (status) {
        case "valid":    return "✅";
        case "invalid":  return "❌";
        case "warning":  return "⚠️";
        case "unsigned": return "⚪";
    }

}

function statusLabelKey(status: EVVerificationStatus): string {

    switch (status) {
        case "valid":    return "evStatusValid";
        case "invalid":  return "evStatusInvalid";
        case "warning":  return "evStatusWarning";
        case "unsigned": return "evStatusUnsigned";
    }

}

function appendTextElement<K extends keyof HTMLElementTagNameMap>(
    parent:    HTMLElement,
    tag:       K,
    text:      string,
    className?: string
): HTMLElementTagNameMap[K] {

    const el = parent.ownerDocument.createElement(tag);
    if (className !== undefined && className !== "")
        el.className = className;
    el.textContent = text;
    parent.appendChild(el);
    return el;

}

function appendFindingsList(
    parent:   HTMLElement,
    findings: readonly IEVFinding[],
    options?: IEVRenderOptions
): void {

    if (findings.length === 0)
        return;

    const doc     = parent.ownerDocument;
    const details = doc.createElement("details");
    details.className = "evFindings";
    appendTextElement(details, "summary", `${resolveEVLabel("evFindings", options)} (${String(findings.length)})`);

    const list = doc.createElement("ul");
    for (const finding of findings) {
        const li = doc.createElement("li");
        li.setAttribute("data-severity", finding.severity);
        li.textContent = `[${finding.code}] ${finding.details}`;
        list.appendChild(li);
    }

    details.appendChild(list);
    parent.appendChild(details);

}

/**
 * Renders a compact status badge (`<span>`) with semantic `data-state` attribute.
 */
export function renderEVStatusBadge(
    status:   EVVerificationStatus,
    doc:      Document,
    options?: IEVRenderOptions,
    text?:    string
): HTMLSpanElement {

    const badge = doc.createElement("span");
    badge.className = "evStatusBadge";
    badge.setAttribute("data-state", status);
    const label = text ?? resolveEVLabel(statusLabelKey(status), options);
    badge.textContent = `${statusIcon(status)} ${label}`;
    return badge;

}

/**
 * Renders a single metrological EV measurement series (`evMeasurements[i]`)
 * together with its `ChargyCore` verification result.
 */
export function renderEVMeasurementSeriesView(
    series:   IEVMeasurement,
    result:   IEVMeasurementSeriesVerificationResult,
    doc:      Document,
    options?: IEVRenderOptions
): HTMLElement {

    const section = doc.createElement("section");
    section.className = "evMeasurementSeries";
    section.setAttribute("data-state", result.status);
    section.setAttribute("data-direction", series.direction);
    section.setAttribute("data-measuring-point", series.measuringPoint);

    const header = doc.createElement("header");
    header.className = "evSectionHeader";
    appendTextElement(header, "h5", `${series.name} (${series.measuringPoint} · ${series.direction})`);
    header.appendChild(renderEVStatusBadge(result.status, doc, options));
    section.appendChild(header);

    // Honest calibration / legal-metrology notice
    const calNotice = appendTextElement(
        section,
        "p",
        resolveEVLabel(result.calibrated === true ? "evCalibratedNotice" : "evNonCalibratedNotice", options),
        "evCalibrationNotice"
    );
    calNotice.setAttribute("data-calibrated", result.calibrated === true ? "true" : "false");

    if (!series.independentOfEVSE) {
        const indWarning = appendTextElement(
            section,
            "p",
            `⚠️ ${resolveEVLabel("evNotIndependentWarning", options)}`,
            "evIndependenceWarning"
        );
        indWarning.setAttribute("role", "alert");
        indWarning.setAttribute("data-state", "warning");
    }

    const meta = doc.createElement("p");
    meta.className = "evSeriesMeta";
    const metaParts: string[] = [
        `Meter: ${series.energyMeterId}`,
        `OBIS: ${series.obis}`
    ];
    if (result.delta !== undefined)
        metaParts.push(`${resolveEVLabel("evDelta", options)}: ${result.delta}`);
    if (result.chainValid !== undefined)
        metaParts.push(resolveEVLabel(result.chainValid ? "evChainValid" : "evChainBroken", options));
    meta.textContent = metaParts.join(" · ");
    section.appendChild(meta);

    // Readings table (pure Metrological Text values + uptime)
    const table = doc.createElement("table");
    table.className = "evReadingsTable";
    const thead = doc.createElement("thead");
    const headRow = doc.createElement("tr");
    for (const key of [ "evTimestamp", "evValue", "evUptime", "evTrigger", "evSignatures" ])
        appendTextElement(headRow, "th", resolveEVLabel(key, options));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = doc.createElement("tbody");
    for (let i = 0; i < series.values.length; i++) {
        const entry = series.values[i];
        const vr    = result.valueResults[i];
        if (entry === undefined)
            continue;

        const tr = doc.createElement("tr");
        if (vr !== undefined)
            tr.setAttribute("data-state", vr.status);

        appendTextElement(tr, "td", entry.timestamp, "evTimestampCell");
        appendTextElement(tr, "td", entry.value, "evValueCell");
        appendTextElement(tr, "td", entry.uptime ?? "—", "evUptimeCell");
        appendTextElement(tr, "td", entry.trigger ?? (entry.paginationId !== undefined ? String(entry.paginationId) : "—"), "evTriggerCell");

        const sigCell = doc.createElement("td");
        sigCell.className = "evSignatureCell";
        if (vr !== undefined) {
            sigCell.appendChild(renderEVStatusBadge(vr.status, doc, options));
            if (vr.countersignatureVerification !== undefined) {
                const csText = vr.countersignatureVerification.status === "allValid"
                    ? resolveEVLabel("evCountersignedLabel", options)
                    : resolveEVLabel("evCountersignInvalidLabel", options);
                appendTextElement(sigCell, "span", ` · ${csText}`, "evCountersignBadge");
            }
        }
        tr.appendChild(sigCell);
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    section.appendChild(table);

    const allFindings: IEVFinding[] = [
        ...result.findings,
        ...result.valueResults.flatMap(v => v.findings)
    ];
    appendFindingsList(section, allFindings, options);

    return section;

}

/**
 * Renders a clock-offset time series (`clockComparisons[i]`) including drift,
 * optional `stationToMeterOffset`, and mid-session clock-step alerts.
 */
export function renderEVClockComparisonView(
    series:               IClockComparisonSeries,
    result:               IClockComparisonSeriesVerificationResult,
    doc:                  Document,
    options?:             IEVRenderOptions,
    stationToMeterOffset?: string
): HTMLElement {

    const section = doc.createElement("section");
    section.className = "evClockComparisonSeries";
    section.setAttribute("data-state", result.status);
    section.setAttribute("data-peer-role", series.peerRole);

    const header = doc.createElement("header");
    header.className = "evSectionHeader";
    appendTextElement(header, "h5", `${series.name} (${series.peerRole})`);
    header.appendChild(renderEVStatusBadge(result.status, doc, options));
    section.appendChild(header);

    const summary = doc.createElement("dl");
    summary.className = "evClockSummary";
    const addMetric = (labelKey: string, val: string | undefined): void => {
        if (val === undefined)
            return;
        appendTextElement(summary, "dt", resolveEVLabel(labelKey, options));
        appendTextElement(summary, "dd", val);
    };
    addMetric("evInitialOffset", result.initialOffset);
    addMetric("evFinalOffset", result.finalOffset);
    addMetric("evObservedDrift", result.observedDrift);
    addMetric("evDriftRate", result.driftRate);
    addMetric("evStationToMeterOffset", stationToMeterOffset);
    section.appendChild(summary);

    for (const step of result.clockStepsDetected) {
        const alert = appendTextElement(
            section,
            "p",
            `⚠️ ${resolveEVLabel("evClockStepAlert", options)}: ${step.fromTimestamp} → ${step.toTimestamp} (Δoffset ${step.offsetDelta}, uptime discrepancy ${step.uptimeDiscrepancy})`,
            "evClockStepAlert"
        );
        alert.setAttribute("role", "alert");
        alert.setAttribute("data-state", "warning");
    }

    const table = doc.createElement("table");
    table.className = "evClockTable";
    const thead = doc.createElement("thead");
    const headRow = doc.createElement("tr");
    for (const key of [ "evTimestamp", "evPhase", "evOffset", "evRoundTripDelay", "evSignatures" ])
        appendTextElement(headRow, "th", resolveEVLabel(key, options));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = doc.createElement("tbody");
    for (let i = 0; i < series.values.length; i++) {
        const sample = series.values[i];
        const vr     = result.valueResults[i];
        if (sample === undefined)
            continue;

        const tr = doc.createElement("tr");
        if (vr !== undefined)
            tr.setAttribute("data-state", vr.status);

        appendTextElement(tr, "td", sample.timestamp);
        appendTextElement(tr, "td", sample.phase);
        appendTextElement(tr, "td", sample.offset);
        appendTextElement(tr, "td", sample.roundTripDelay ?? vr?.computedRoundTripDelay ?? "—");

        const sigCell = doc.createElement("td");
        if (vr !== undefined)
            sigCell.appendChild(renderEVStatusBadge(vr.status, doc, options));
        tr.appendChild(sigCell);
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    section.appendChild(table);

    const allFindings: IEVFinding[] = [
        ...result.findings,
        ...result.valueResults.flatMap(v => v.findings)
    ];
    appendFindingsList(section, allFindings, options);

    return section;

}

/**
 * Renders digitally signed EV confirmations (`evConfirmations[]`), clearly
 * distinguishing `accepted`, `rejected` (with `errorCode` + localized
 * `I18NString` `description`), and receipt-only `acknowledged`, as well as
 * separate station countersignature status.
 */
export function renderEVConfirmationsView(
    confirmations: readonly IEVConfirmation[],
    results:       readonly IEVConfirmationVerificationResult[],
    doc:           Document,
    options?:      IEVRenderOptions
): HTMLElement {

    const section = doc.createElement("section");
    section.className = "evConfirmationsSection";
    appendTextElement(section, "h4", resolveEVLabel("evConfirmationsTitle", options));

    const language = options?.language ?? "en";

    for (let i = 0; i < confirmations.length; i++) {
        const conf = confirmations[i];
        const res  = results[i];
        if (conf === undefined)
            continue;

        const article = doc.createElement("article");
        article.className = "evConfirmationCard";
        article.setAttribute("data-decision", conf.decision);
        if (res !== undefined)
            article.setAttribute("data-state", res.status);
        if (conf.decision === "rejected")
            article.setAttribute("role", "alert");

        const header = doc.createElement("header");
        header.className = "evSectionHeader";
        const decisionKey = conf.decision === "accepted"
            ? "evDecisionAccepted"
            : conf.decision === "rejected"
                ? "evDecisionRejected"
                : "evDecisionAcknowledged";
        const decisionIcon = conf.decision === "accepted"
            ? "✅"
            : conf.decision === "rejected"
                ? "❌"
                : "ℹ️";
        const seqPrefix = conf.sequenceNumber !== undefined ? `#${String(conf.sequenceNumber)} · ` : "";
        appendTextElement(header, "h5", `${decisionIcon} ${seqPrefix}${resolveEVLabel(decisionKey, options)}`);
        if (res !== undefined)
            header.appendChild(renderEVStatusBadge(res.status, doc, options));
        article.appendChild(header);

        if (conf.errorCode !== undefined && conf.errorCode !== "") {
            appendTextElement(
                article,
                "p",
                `${resolveEVLabel("evErrorCode", options)}: ${conf.errorCode}`,
                "evConfirmationErrorCode"
            );
        }

        const localizedDesc = resolveI18NString(conf.description, language);
        if (localizedDesc !== undefined)
            appendTextElement(article, "p", localizedDesc, "evConfirmationDescription");

        if (conf.actionTaken !== undefined) {
            appendTextElement(
                article,
                "p",
                `${resolveEVLabel("evActionTaken", options)}: ${conf.actionTaken}${conf.evTerminationCode !== undefined ? ` (${conf.evTerminationCode})` : ""}`,
                "evConfirmationAction"
            );
        }

        const refs = doc.createElement("dl");
        refs.className = "evConfirmationRefs";
        appendTextElement(refs, "dt", resolveEVLabel("evStationReading", options));
        appendTextElement(refs, "dd", `${conf.stationReadingRef.reading} @ ${conf.stationReadingRef.timestamp}`);
        if (conf.evReadingRef !== undefined) {
            appendTextElement(refs, "dt", resolveEVLabel("evVehicleReading", options));
            appendTextElement(refs, "dd", `${conf.evReadingRef.reading} @ ${conf.evReadingRef.timestamp}`);
        }
        article.appendChild(refs);

        // Separate station countersignature status
        if (res !== undefined) {
            const cs = res.countersignatureVerification;
            const csKey = cs === undefined
                ? "evNotCountersignedLabel"
                : cs.status === "allValid"
                    ? "evCountersignedLabel"
                    : "evCountersignInvalidLabel";
            const csP = appendTextElement(article, "p", resolveEVLabel(csKey, options), "evCountersignStatus");
            csP.setAttribute("data-countersigned", cs?.status === "allValid" ? "true" : "false");

            appendFindingsList(article, res.findings, options);
        }

        section.appendChild(article);
    }

    return section;

}

/**
 * Renders `scheduledReadingRequests[]` and their clock-aligned fulfillment results.
 */
export function renderEVScheduledReadingsView(
    requests: readonly IScheduledReadingRequest[],
    results:  readonly IScheduledReadingVerificationResult[],
    doc:      Document,
    options?: IEVRenderOptions
): HTMLElement {

    const section = doc.createElement("section");
    section.className = "evScheduledReadingsSection";
    appendTextElement(section, "h4", resolveEVLabel("evScheduledReadingsTitle", options));

    const table = doc.createElement("table");
    table.className = "evScheduledReadingsTable";
    const thead = doc.createElement("thead");
    const headRow = doc.createElement("tr");
    for (const key of [ "evReason", "evTargetTime", "evMaxDeviation", "evStationFulfillment", "evVehicleFulfillment" ])
        appendTextElement(headRow, "th", resolveEVLabel(key, options));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = doc.createElement("tbody");
    for (let i = 0; i < requests.length; i++) {
        const req = requests[i];
        const res = results[i];
        if (req === undefined)
            continue;

        const tr = doc.createElement("tr");
        if (res !== undefined)
            tr.setAttribute("data-state", res.status);

        appendTextElement(tr, "td", `${req.reason} (${req.issuerRole} → ${req.targetRole})`);
        appendTextElement(tr, "td", req.targetTimestamp);
        appendTextElement(tr, "td", req.maxTimeDeviation);

        const stationText = res === undefined
            ? "—"
            : res.stationFulfilled
                ? `✅ ${resolveEVLabel("evFulfilled", options)}${res.stationObservedDeviation !== undefined ? ` (${res.stationObservedDeviation})` : ""}`
                : `❌ ${resolveEVLabel("evMissed", options)}`;
        const evText = res === undefined
            ? "—"
            : res.evFulfilled
                ? `✅ ${resolveEVLabel("evFulfilled", options)}${res.evObservedDeviation !== undefined ? ` (${res.evObservedDeviation})` : ""}`
                : `❌ ${resolveEVLabel("evMissed", options)}`;

        appendTextElement(tr, "td", stationText);
        appendTextElement(tr, "td", evText);
        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    section.appendChild(table);

    appendFindingsList(section, results.flatMap(r => r.findings), options);
    return section;

}

/**
 * Renders per-direction V2G energy reconciliation (charge, discharge, auxiliary)
 * and optional Control Pilot (`CP_STATE_CHANGED`) milestone comparisons.
 */
export function renderEVReconciliationView(
    reconciliation: IEVReconciliationVerificationResult | undefined,
    cpEvents:       ICPSessionEventsVerificationResult  | undefined,
    doc:            Document,
    options?:       IEVRenderOptions
): HTMLElement {

    const container = doc.createElement("div");
    container.className = "evReconciliationAndCP";

    if (reconciliation !== undefined) {
        const section = doc.createElement("section");
        section.className = "evReconciliationSection";
        section.setAttribute("data-state", reconciliation.status);

        const header = doc.createElement("header");
        header.className = "evSectionHeader";
        appendTextElement(header, "h4", resolveEVLabel("evReconciliationTitle", options));
        header.appendChild(renderEVStatusBadge(reconciliation.status, doc, options));
        section.appendChild(header);

        const renderDir = (dirKey: string, dir: typeof reconciliation.charge): void => {
            if (dir === undefined)
                return;
            const card = doc.createElement("div");
            card.className = "evReconciliationDirection";
            card.setAttribute("data-direction", dir.direction);
            appendTextElement(card, "h5", resolveEVLabel(dirKey, options));

            const dl = doc.createElement("dl");
            if (dir.stationEnergy !== undefined) {
                appendTextElement(dl, "dt", resolveEVLabel("evStationEnergy", options));
                appendTextElement(dl, "dd", dir.stationEnergy);
            }
            if (dir.evEnergy !== undefined) {
                appendTextElement(dl, "dt", resolveEVLabel("evVehicleEnergy", options));
                appendTextElement(dl, "dd", dir.evEnergy);
            }
            const field = (key: string, value: string | undefined): void => {
                if (value === undefined) return;
                appendTextElement(dl, "dt", resolveEVLabel(key, options));
                appendTextElement(dl, "dd", value).setAttribute("data-field", key);
            };
            const verdict = (value: string): string => resolveEVLabel("evBalance_" + value, options);
            field("evAuxiliaryEnergy", dir.evAuxiliaryEnergy);
            field("evRawDifference", dir.difference);
            field("evDeclaredResidual", dir.declaredResidual);
            field("evResidual", dir.residual);
            field("evUncertaintyBound", dir.uncertaintyBound);
            if (dir.declaredVerdict) field("evDeclaredVerdict", verdict(dir.declaredVerdict));
            if (dir.verdict) field("evBalanceVerdict", verdict(dir.verdict));
            card.appendChild(dl);
            if (dir.findings.some(f => f.code === "RECONCILIATION_STATION_UNCERTAINTY_UNSIGNED"))
                appendTextElement(card, "p", resolveEVLabel("evUnsignedUncertainty", options));
            if (dir.findings.some(f => f.code === "RECONCILIATION_UNRESOLVED"))
                appendTextElement(card, "p", resolveEVLabel("evUnresolvedBalance", options));
            appendFindingsList(card, dir.findings, options);
            const balance = dir.metrology;
            if (balance) card.appendChild(renderEVBalanceView(balance, doc, options));
            section.appendChild(card);
        };

        renderDir("evDirectionCharge", reconciliation.charge);
        renderDir("evDirectionDischarge", reconciliation.discharge);

        if (reconciliation.auxiliaryEnergy !== undefined) {
            appendTextElement(
                section,
                "p",
                `${resolveEVLabel("evAuxiliaryEnergy", options)}: ${reconciliation.auxiliaryEnergy}`,
                "evAuxiliarySummary"
            );
        }

        appendFindingsList(section, reconciliation.findings, options);
        container.appendChild(section);
    }

    if (cpEvents !== undefined && cpEvents.events.length > 0) {
        const cpSection = doc.createElement("section");
        cpSection.className = "evControlPilotSection";
        cpSection.setAttribute("data-state", cpEvents.status);

        const header = doc.createElement("header");
        header.className = "evSectionHeader";
        appendTextElement(header, "h4", resolveEVLabel("evControlPilotTitle", options));
        header.appendChild(renderEVStatusBadge(cpEvents.status, doc, options));
        cpSection.appendChild(header);

        if (cpEvents.milestoneComparisons.length > 0) {
            const table = doc.createElement("table");
            table.className = "evCPMilestonesTable";
            const thead = doc.createElement("thead");
            const headRow = doc.createElement("tr");
            for (const key of [ "evMilestone", "evStationFulfillment", "evVehicleFulfillment", "evDifference" ])
                appendTextElement(headRow, "th", resolveEVLabel(key, options));
            thead.appendChild(headRow);
            table.appendChild(thead);

            const tbody = doc.createElement("tbody");
            for (const cmp of cpEvents.milestoneComparisons) {
                const tr = doc.createElement("tr");
                appendTextElement(tr, "td", cmp.milestone);
                appendTextElement(tr, "td", cmp.stationTimestamp ?? "—");
                appendTextElement(tr, "td", cmp.evTimestamp ?? "—");
                appendTextElement(tr, "td", cmp.difference ?? "—");
                tbody.appendChild(tr);
            }
            table.appendChild(tbody);
            cpSection.appendChild(table);
        }

        appendFindingsList(cpSection, cpEvents.findings, options);
        container.appendChild(cpSection);
    }

    return container;

}
