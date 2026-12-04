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

import type { I18NString } from "@open-charging-cloud/chargy-core";

export interface IEVRenderOptions {
    /** Optional host localization callback; falls back to built-in EN/DE EV labels when a key is unknown. */
    readonly localize?: (key: string) => string;
    /** BCP 47 language tag (e.g. `"de"`, `"de-DE"`, `"en"`). Defaults to `"en"`. */
    readonly language?: string;
}

const defaultLabelsEn: Readonly<Record<string, string>> = {
    evPanelTitle:                 "Electric Vehicle Verification (CTR-EV)",
    evSummaryStatus:              "EV Verification",
    evMeasurementsTitle:          "Vehicle Measurements",
    evConfirmationsTitle:         "Vehicle Confirmations",
    evClockComparisonsTitle:      "Clock Comparison Time Series",
    evScheduledReadingsTitle:     "Scheduled Signed Meter Readings",
    evReconciliationTitle:        "Station vs. Vehicle Energy Reconciliation",
    evControlPilotTitle:          "Control Pilot Events (CP_STATE_CHANGED)",
    evDualCTRTitle:               "Dual-Custody CTR Reconciliation (Station vs. Vehicle)",
    evNonCalibratedNotice:        "Unverified vehicle sensor (corroborating evidence only — does not replace the legally verified station meter).",
    evCalibratedNotice:           "Calibrated reference vehicle meter.",
    evNotIndependentWarning:      "Not independent of charging station (independentOfEVSE = false): at least one input was borrowed from the EVSE.",
    evDecisionAccepted:           "Accepted by vehicle",
    evDecisionRejected:           "Rejected by vehicle",
    evDecisionAcknowledged:       "Receipt acknowledged only (not a measurement agreement)",
    evCountersignedLabel:         "Countersigned by charging station",
    evNotCountersignedLabel:      "Vehicle statement only (not countersigned by station)",
    evCountersignInvalidLabel:    "Station countersignature invalid",
    evChainValid:                 "Hash chain valid",
    evChainBroken:                "Hash chain broken",
    evClockStepAlert:             "Mid-session clock step detected",
    evStationToMeterOffset:       "Derived station controller to energy meter offset",
    evInitialOffset:              "Initial offset",
    evFinalOffset:                "Final offset",
    evObservedDrift:              "Observed drift",
    evDriftRate:                  "Drift rate",
    evDirectionCharge:            "Charging (1.8.0)",
    evDirectionDischarge:         "Discharging / V2G (2.8.0)",
    evAuxiliaryEnergy:            "Vehicle auxiliary loads",
    evStationEnergy:              "Station meter energy",
    evVehicleEnergy:              "Vehicle measured energy",
    evResidual:                   "Residual difference",
    evTimestamp:                  "Timestamp",
    evValue:                      "Value",
    evUptime:                     "Uptime",
    evTrigger:                    "Trigger",
    evPhase:                      "Phase",
    evOffset:                     "Offset",
    evRoundTripDelay:             "RTT",
    evSignatures:                 "Signatures",
    evStationReading:             "Station reading",
    evVehicleReading:             "Vehicle reading",
    evErrorCode:                  "Error code",
    evActionTaken:                "Action taken",
    evReason:                     "Reason",
    evTargetTime:                 "Target time",
    evMaxDeviation:               "Max deviation",
    evStationFulfillment:         "Station",
    evVehicleFulfillment:         "Vehicle",
    evFulfilled:                  "Fulfilled",
    evMissed:                     "Missed",
    evMilestone:                  "Milestone",
    evDifference:                 "Difference",
    evDelta:                      "Series delta",
    evOmittedRejectionAlert:      "Omitted vehicle rejection detected in station CTR!",
    evStationConflictAlert:       "Station meter reading conflict detected between station CTR and vehicle CTR!",
    evConfirmationConflictAlert:  "Conflicting or duplicated vehicle confirmation detected between station CTR and vehicle CTR!",
    evDualCTRConsistent:          "Station CTR and vehicle CTR are consistent.",
    evOpenMergedCTR:              "Inspect merged CTR",
    evFindings:                   "Verification findings",
    evStatusValid:                "Valid",
    evStatusWarning:              "Warning",
    evStatusInvalid:              "Invalid",
    evStatusUnsigned:             "Unsigned"
};

const defaultLabelsDe: Readonly<Record<string, string>> = {
    evPanelTitle:                 "Fahrzeug-Prüfung (CTR-EV)",
    evSummaryStatus:              "EV-Prüfung",
    evMeasurementsTitle:          "Fahrzeug-Messreihen",
    evConfirmationsTitle:         "Signierte Fahrzeug-Bestätigungen",
    evClockComparisonsTitle:      "Uhrenvergleichs-Zeitreihen",
    evScheduledReadingsTitle:     "Geplante signierte Zählerstände",
    evReconciliationTitle:        "Energieabgleich Ladestation vs. Fahrzeug",
    evControlPilotTitle:          "Control-Pilot-Ereignisse (CP_STATE_CHANGED)",
    evDualCTRTitle:               "Dual-Custody CTR-Abgleich (Ladestation vs. Fahrzeug)",
    evNonCalibratedNotice:        "Ungeeichter Fahrzeugsensor (nur ergänzender Plausibilitätsnachweis — ersetzt nicht den geeichten Stationszähler).",
    evCalibratedNotice:           "Geeichter Referenzzähler im Fahrzeug.",
    evNotIndependentWarning:      "Nicht unabhängig von der Ladestation (independentOfEVSE = false): mindestens eine Messgröße stammt von der EVSE.",
    evDecisionAccepted:           "Vom Fahrzeug bestätigt",
    evDecisionRejected:           "Vom Fahrzeug abgelehnt",
    evDecisionAcknowledged:       "Nur Empfangsbestätigung (keine Zustimmung zum Messwert)",
    evCountersignedLabel:         "Von der Ladestation gegensigniert",
    evNotCountersignedLabel:      "Nur Fahrzeugaussage (nicht von der Ladestation gegensigniert)",
    evCountersignInvalidLabel:    "Gegensignatur der Ladestation ungültig",
    evChainValid:                 "Hash-Kette intakt",
    evChainBroken:                "Hash-Kette unterbrochen",
    evClockStepAlert:             "Uhrensprung während des Ladevorgangs erkannt",
    evStationToMeterOffset:       "Abgeleiteter Versatz Stationscontroller zu Stromzähler",
    evInitialOffset:              "Start-Abweichung",
    evFinalOffset:                "End-Abweichung",
    evObservedDrift:              "Beobachtete Drift",
    evDriftRate:                  "Driftrate",
    evDirectionCharge:            "Laden (1.8.0)",
    evDirectionDischarge:         "Entladen / V2G (2.8.0)",
    evAuxiliaryEnergy:            "Nebenverbraucher im Fahrzeug",
    evStationEnergy:              "Stationszähler-Energie",
    evVehicleEnergy:              "Fahrzeug-Energie",
    evResidual:                   "Restdifferenz",
    evTimestamp:                  "Zeitstempel",
    evValue:                      "Messwert",
    evUptime:                     "Laufzeit",
    evTrigger:                    "Auslöser",
    evPhase:                      "Phase",
    evOffset:                     "Abweichung",
    evRoundTripDelay:             "RTT",
    evSignatures:                 "Signaturen",
    evStationReading:             "Stationswert",
    evVehicleReading:             "Fahrzeugwert",
    evErrorCode:                  "Fehlercode",
    evActionTaken:                "Aktion",
    evReason:                     "Grund",
    evTargetTime:                 "Zielzeitpunkt",
    evMaxDeviation:               "Max. Abweichung",
    evStationFulfillment:         "Ladestation",
    evVehicleFulfillment:         "Fahrzeug",
    evFulfilled:                  "Erfüllt",
    evMissed:                     "Verpasst",
    evMilestone:                  "Meilenstein",
    evDifference:                 "Differenz",
    evDelta:                      "Reihen-Delta",
    evOmittedRejectionAlert:      "Unterschlagene Fahrzeug-Ablehnung im Stations-CTR erkannt!",
    evStationConflictAlert:       "Konflikt bei Stations-Zählerwerten zwischen Stations-CTR und Fahrzeug-CTR erkannt!",
    evConfirmationConflictAlert:  "Widersprüchliche oder doppelte Fahrzeug-Bestätigung zwischen Stations-CTR und Fahrzeug-CTR erkannt!",
    evDualCTRConsistent:          "Stations-CTR und Fahrzeug-CTR sind konsistent.",
    evOpenMergedCTR:              "Zusammengeführten CTR prüfen",
    evFindings:                   "Prüfhinweise",
    evStatusValid:                "Gültig",
    evStatusWarning:              "Warnung",
    evStatusInvalid:              "Ungültig",
    evStatusUnsigned:             "Unsigniert"
};

/**
 * Resolves a localized UI label using the host's `localize` callback first,
 * falling back to built-in German/English CTR-EV labels when the host has not
 * yet defined the key.
 */
export function resolveEVLabel(key: string, options?: IEVRenderOptions): string {

    const language = (options?.language ?? "en").toLowerCase();
    const fallbackTable = language.startsWith("de") ? defaultLabelsDe : defaultLabelsEn;

    if (options?.localize !== undefined) {
        const localized = options.localize(key);
        if (localized !== "" && localized !== key)
            return localized;
    }

    return fallbackTable[key] ?? defaultLabelsEn[key] ?? key;

}

/**
 * Extracts the best matching human-readable text from a CTR-EV `I18NString`
 * (e.g. `evConfirmations[].description`) for the active UI language.
 */
export function resolveI18NString(
    text:     I18NString | string | undefined,
    language: string = "en"
): string | undefined {

    if (text === undefined)
        return undefined;

    if (typeof text === "string")
        return text;

    const normalized = language.toLowerCase();
    const baseLang   = normalized.split("-")[0] ?? normalized;
    const record     = text as Record<string, string | undefined>;

    if (typeof record[normalized] === "string" && record[normalized] !== "")
        return record[normalized];

    if (typeof record[baseLang] === "string" && record[baseLang] !== "")
        return record[baseLang];

    if (typeof record["en"] === "string" && record["en"] !== "")
        return record["en"];

    for (const value of Object.values(record)) {
        if (typeof value === "string" && value !== "")
            return value;
    }

    return undefined;

}
