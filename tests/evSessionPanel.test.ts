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

import { describe, expect, test } from "vitest";
import { DOMImplementation } from "@oozcitak/dom";
import {
    EVSessionPanel,
    reconcileDualCTRs,
    renderDualCTRMergeView,
    renderEVSessionSummaryBadge,
    resolveI18NString,
    verifySessionEVData,
    type IChargeTransparencyRecord,
    type IChargingSession
} from "../src/index.js";

function createTestDocument(): Document {
    const impl = new DOMImplementation();
    return impl.createHTMLDocument("ChargyGUI EV Test") as unknown as Document;
}

describe("ChargyGUI CTR-EV verification views and session panel (M3)", () => {

    test("renders full metrological EV session panel with measurements, clock steps, localized rejection, reconciliation, and CP events", () => {

        const doc  = createTestDocument();
        const root = doc.createElement("div");

        const session: IChargingSession = {
            "@id":             "urn:session:gui-ev-1",
            electricVehicleId: "urn:ev:gui-1",
            clockComparisons: [
                {
                    "@id":       "urn:clock-cmp:gui:sc",
                    name:        "CLOCK_OFFSET_STATION_CONTROLLER",
                    method:      "four-timestamp-exchange",
                    evClock:     { clockId: "urn:clock:ev:gui" },
                    peerRole:    "stationController",
                    peerClockId: "urn:clock:sc:gui",
                    values: [
                        {
                            timestamp:        "2026-12-01T21:45:00.000Z",
                            offset:           "(120 ±25) ms",
                            phase:            "sessionStart",
                            evSystemUptime:   "1000 s",
                            peerSystemUptime: "5000 s",
                            roundTripDelay:   "40 ms"
                        },
                        {
                            timestamp:        "2026-12-01T22:00:00.000Z",
                            offset:           "(3120 ±25) ms",
                            phase:            "periodic",
                            evSystemUptime:   "1900 s",
                            peerSystemUptime: "5900 s",
                            roundTripDelay:   "42 ms"
                        }
                    ]
                }
            ],
            measurements: [
                {
                    energyMeterId: "urn:meter:st-1",
                    name:          "ENERGY_TOTAL",
                    obis:          "1-0:1.8.0*255",
                    unit:          "kWh",
                    scale:         0,
                    alreadyScaled: true,
                    values: [
                        { timestamp: "2026-12-01T21:45:00.000Z", value: "1200.000" as unknown as never, paginationId: "T1" },
                        { timestamp: "2026-12-01T22:00:00.000Z", value: "1235.000" as unknown as never, paginationId: "T2" }
                    ]
                }
            ],
            evMeasurements: [
                {
                    energyMeterId:     "urn:ev-meter:gui:inlet",
                    electricVehicleId: "urn:ev:gui-1",
                    measuringPoint:    "inlet",
                    direction:         "charge",
                    signConvention:    "iso15118-20",
                    independentOfEVSE: false,
                    name:              "EV_ENERGY_CHARGED",
                    obis:              "1-0:1.8.0*255",
                    valueType:         "counter",
                    values: [
                        { timestamp: "2026-12-01T21:45:00.000Z", value: "(48210.000 ±0.190) kWh, k=2", uptime: "918204 s", paginationId: "EV1", trigger: "B" },
                        { timestamp: "2026-12-01T22:00:00.000Z", value: "(48244.812 ±0.193) kWh, k=2", uptime: "919102 s", paginationId: "EV2", trigger: "T", scheduledRequestId: "urn:req:1" }
                    ]
                },
                {
                    energyMeterId:     "urn:ev-meter:gui:aux",
                    electricVehicleId: "urn:ev:gui-1",
                    measuringPoint:    "auxiliary",
                    direction:         "auxiliary",
                    independentOfEVSE: true,
                    name:              "EV_ENERGY_AUXILIARY",
                    obis:              "1-0:1.8.0*255",
                    valueType:         "counter",
                    values: [
                        { timestamp: "2026-12-01T21:45:00.000Z", value: "0 Wh",      paginationId: "AUX1" },
                        { timestamp: "2026-12-01T22:00:00.000Z", value: "0.450 kWh", paginationId: "AUX2" }
                    ]
                }
            ],
            evConfirmations: [
                {
                    "@id":             "urn:ev-confirm:gui:1",
                    sequenceNumber:    1,
                    timestamp:         "2026-12-01T22:00:00.500Z",
                    electricVehicleId: "urn:ev:gui-1",
                    decision:          "rejected",
                    errorCode:         "METERING_DEVIATION_EXCEEDED",
                    description: {
                        en: "Station reading exceeds EV measurement.",
                        de: "Stationszähler überschreitet Fahrzeugmessung."
                    },
                    actionTaken: "warningDisplayed",
                    stationReadingRef: {
                        energyMeterId:  "urn:meter:st-1",
                        paginationId:   "T2",
                        timestamp:      "2026-12-01T22:00:00.000Z",
                        reading:        "1235.000 kWh",
                        rawPayloadHash: "sha256:abc"
                    },
                    evReadingRef: {
                        energyMeterId: "urn:ev-meter:gui:inlet",
                        paginationId:  "EV2",
                        timestamp:     "2026-12-01T22:00:00.000Z",
                        reading:       "48244.812 kWh"
                    }
                },
                {
                    "@id":             "urn:ev-confirm:gui:2",
                    sequenceNumber:    2,
                    timestamp:         "2026-12-01T22:00:01.000Z",
                    electricVehicleId: "urn:ev:gui-1",
                    decision:          "acknowledged",
                    stationReadingRef: {
                        energyMeterId:  "urn:meter:st-1",
                        paginationId:   "T2",
                        timestamp:      "2026-12-01T22:00:00.000Z",
                        reading:        "1235.000 kWh",
                        rawPayloadHash: "sha256:abc"
                    }
                }
            ],
            scheduledReadingRequests: [
                {
                    "@id":            "urn:req:1",
                    issuedAt:         "2026-12-01T21:45:05.000Z",
                    issuerRole:       "chargingStation",
                    targetRole:       "electricVehicle",
                    reason:           "TariffChange",
                    triggerCode:      "T",
                    targetTimestamp:  "2026-12-01T22:00:00.000Z",
                    clockReference:   "utc",
                    maxTimeDeviation: "1000 ms"
                }
            ],
            legallyRelevantLogMessages: [
                {
                    timestamp: "2026-12-01T21:44:50.000Z",
                    code:      "CP_STATE_CHANGED",
                    data:      { issuerRole: "chargingStation", previousState: "A", currentState: "B", milestone: "plugIn" }
                },
                {
                    timestamp: "2026-12-01T21:44:50.100Z",
                    code:      "CP_STATE_CHANGED",
                    data:      { issuerRole: "electricVehicle", previousState: "A", currentState: "B", milestone: "plugIn" }
                }
            ]
        };

        const ctr: IChargeTransparencyRecord = {
            "@id":      "urn:ctr:gui-ev-1",
            "@context": "https://open.charging.cloud/contexts/CTR+json",
            certainty:  1,
            electricVehicles: [
                {
                    "@id": "urn:ev:gui-1",
                    energyMeters: [
                        { "@id": "urn:ev-meter:gui:inlet", measuringPoint: "inlet",     calibrated: false },
                        { "@id": "urn:ev-meter:gui:aux",   measuringPoint: "auxiliary", calibrated: false }
                    ]
                }
            ],
            chargingSessions: [ session ]
        };

        const result = verifySessionEVData(session, ctr);
        expect(result).toBeDefined();

        const panel = new EVSessionPanel(root, { language: "de-DE" });
        panel.render(session, result);

        const text = root.textContent;
        expect(text).toContain("Fahrzeug-Prüfung (CTR-EV)");
        expect(text).toContain("(48210.000 ±0.190) kWh, k=2");
        expect(text).toContain("918204 s");
        expect(text).toContain("Ungeeichter Fahrzeugsensor");
        expect(text).toContain("independentOfEVSE = false");
        expect(text).toContain("Uhrensprung während des Ladevorgangs erkannt");
        expect(text).toContain("METERING_DEVIATION_EXCEEDED");
        expect(text).toContain("Stationszähler überschreitet Fahrzeugmessung.");
        expect(text).toContain("Nur Empfangsbestätigung");
        expect(text).toContain("TariffChange");
        expect(text).toContain("plugIn");

        // Summary badge exposes rejected count
        if (result !== undefined) {
            const badge = renderEVSessionSummaryBadge(result, doc, { language: "de" });
            expect(badge.getAttribute("data-rejected-count")).toBe("1");
            expect(badge.textContent).toContain("1 Vom Fahrzeug abgelehnt");
        }

        // Station-only session (undefined result) keeps panel empty
        panel.render({ "@id": "urn:session:plain" }, undefined);
        expect(root.childNodes.length).toBe(0);

    });

    test("renders Dual-Custody CTR omitted rejection alert, triggers callback, and escapes untrusted XSS strings", () => {

        const doc = createTestDocument();

        const stationCTR: IChargeTransparencyRecord = {
            "@id":      "urn:ctr:station-only",
            "@context": "https://open.charging.cloud/contexts/CTR+json",
            certainty:  1,
            chargingSessions: [
                { "@id": "urn:session:dual-gui", EVSEId: "DE*GEF*E1*1" }
            ]
        };
        const vehicleCTR: IChargeTransparencyRecord = {
            "@id":      "urn:ctr:vehicle-copy",
            "@context": "https://open.charging.cloud/contexts/CTR+json",
            certainty:  1,
            chargingSessions: [
                {
                    "@id":  "urn:session:dual-gui",
                    EVSEId: "DE*GEF*E1*1",
                    evConfirmations: [
                        {
                            "@id":       "urn:ev-confirm:omitted:<script>alert(1)</script>",
                            timestamp:   "2026-12-01T22:15:00Z",
                            decision:    "rejected",
                            errorCode:   "METERING_DEVIATION_EXCEEDED",
                            description: { en: "<img src=x onerror=alert(1)>" },
                            stationReadingRef: {
                                energyMeterId:  "urn:meter:1",
                                timestamp:      "2026-12-01T22:15:00Z",
                                reading:        "100.000 kWh",
                                rawPayloadHash: "sha256:123"
                            }
                        }
                    ]
                }
            ]
        };

        const mergeResult = reconcileDualCTRs(stationCTR, vehicleCTR);
        let openedMerged: unknown = undefined;

        const view = renderDualCTRMergeView(mergeResult, doc, {
            language:        "en",
            onOpenMergedCTR: (merged): void => { openedMerged = merged; }
        });

        // Unsigned vehicle rejection is classified as unproven (warning) by ChargyCore 0.20+
        expect(view.getAttribute("data-state")).toBe("warning");
        expect(view.textContent).toContain("Omitted vehicle rejection detected in station CTR!");
        expect(view.textContent).toContain("DUAL_CTR_OMITTED_REJECTION_UNPROVEN");
        expect(view.textContent).toContain("urn:ev-confirm:omitted:<script>alert(1)</script>");
        // Ensure zero <script> or <img> elements were ever injected into DOM
        expect(view.getElementsByTagName("script").length).toBe(0);
        expect(view.getElementsByTagName("img").length).toBe(0);

        // Authorized/proven omitted rejection renders as invalid
        const provenResult = {
            ...mergeResult,
            status: "invalid" as const,
            sessionComparisons: mergeResult.sessionComparisons.map(cmp => ({
                ...cmp,
                status:   "invalid" as const,
                findings: [{ code: "DUAL_CTR_OMITTED_REJECTION", severity: "error" as const, details: "Proven omitted rejection" }]
            }))
        };
        const provenView = renderDualCTRMergeView(provenResult, doc, { language: "en" });
        expect(provenView.getAttribute("data-state")).toBe("invalid");
        expect(provenView.textContent).toContain("❌ Omitted vehicle rejection detected in station CTR!");

        const btn = view.getElementsByTagName("button")[0];
        expect(btn).toBeDefined();
        if (btn?.onclick !== null && btn?.onclick !== undefined)
            (btn.onclick as () => void)();
        expect(openedMerged).toBeDefined();

        expect(resolveI18NString({ en: "English", de: "Deutsch" }, "de-AT")).toBe("Deutsch");
        expect(resolveI18NString({ en: "English" }, "fr")).toBe("English");
        expect(resolveI18NString(undefined, "en")).toBeUndefined();
        expect(resolveI18NString("Plain text", "de")).toBe("Plain text");
        expect(resolveI18NString({ "de-de": "Genau" }, "de-DE")).toBe("Genau");
        expect(resolveI18NString({ fr: "Bonjour" }, "de")).toBe("Bonjour");
        expect(resolveI18NString({ en: "" }, "en")).toBeUndefined();

        // Consistent dual-CTR merge renders green consistency notice (DE fallback)
        const consistentView = renderDualCTRMergeView(
            { ...mergeResult, status: "valid", sessionComparisons: [] },
            doc,
            { language: "de", localize: key => (key === "evDualCTRTitle" ? "Custom Title" : key) }
        );
        expect(consistentView.getAttribute("data-state")).toBe("valid");
        expect(consistentView.textContent).toContain("Custom Title");
        expect(consistentView.textContent).toContain("Stations-CTR und Fahrzeug-CTR sind konsistent.");

        // Station reading conflict & confirmation conflict alerts
        const conflictView = renderDualCTRMergeView(
            {
                ...mergeResult,
                status: "invalid",
                sessionComparisons: [{
                    sessionId:                  "urn:session:dual-gui",
                    matchedInBoth:              true,
                    status:                     "invalid",
                    omittedConfirmationIds:     [],
                    omittedRejectionIds:        [],
                    conflictingStationReadings: [{ readingId: "r-1" } as never],
                    confirmationConflicts:      [{ confirmationId: "urn:ev-confirm:dup", station: [], vehicle: [] }],
                    findings:                   [
                        { code: "DUAL_CTR_STATION_READING_CONFLICT", severity: "error", details: "reading mismatch" },
                        { code: "DUAL_CTR_CONFIRMATION_CONFLICT", severity: "error", details: "confirmation mismatch" }
                    ]
                }]
            },
            doc,
            { language: "en" }
        );
        expect(conflictView.getAttribute("data-state")).toBe("invalid");
        expect(conflictView.textContent).toContain("Station meter reading conflict detected");
        expect(conflictView.textContent).toContain("Conflicting or duplicated vehicle confirmation detected");
        expect(conflictView.textContent).toContain("urn:ev-confirm:dup");

    });

});
