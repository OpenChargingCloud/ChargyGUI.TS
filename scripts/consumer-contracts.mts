// Compile against the extracted package, with both supported TypeScript compilers.
import * as gui from '@open-charging-cloud/chargy-gui';
import type * as poi from '@open-charging-cloud/chargy-gui/wwcp-poi';

type Contracts = [
    gui.SessionDimensions, gui.EVMetrologicalBalance, gui.ReportDCCVerification,
    gui.ReviewOptions, gui.ReviewTrust, gui.ReviewReplayOptions,
    gui.ReviewReport, gui.ReviewDecisionLog, gui.ReviewReplay,
    gui.LongTermReviewOptions, gui.LongTermAssessment,
    gui.CheckpointHistoryArgs, gui.CheckpointHistory,
    gui.ArchiveInspectionArgs, gui.ArchiveCoverage, gui.ArchiveBatchCoverage,
    gui.TrustedArchiveArgs, gui.TrustedArchiveCoverage, gui.CheckpointDecision,
    NonNullable<gui.POIVerificationOptions['limits']>,
    Parameters<NonNullable<gui.POIVerificationOptions['onTrace']>>[1]
];

type Upstream = [
    gui.ISessionVerificationDimensions, gui.IMetrologicalBalance, gui.IVerificationReportDCC,
    gui.IEvidencePackageOptions, gui.IEvidencePackageTrust, gui.EvidenceReplayOptions,
    gui.IVerificationReport, gui.IVerificationDecisionLog, gui.IEvidenceReproduction,
    // The long-term review takes and returns both Core report generations (v3 with,
    // v4 also without a manifest signature).
    gui.LongTermVerificationOptionsV3 | gui.LongTermVerificationOptionsV4,
    gui.ILongTermVerificationReportV3 | gui.ILongTermVerificationReportV4,
    Parameters<typeof poi.verifyCheckpointEvidenceChain>, poi.VerifiedEvidenceChain,
    Parameters<typeof poi.verifyArchiveSegment>, poi.VerifiedArchiveSegment, poi.ArchiveVerificationCoverage,
    Parameters<typeof poi.verifyTrustedArchiveSegment>, poi.TrustedArchiveSegment, poi.CheckpointPolicyResult,
    poi.VerificationLimits, ReturnType<poi.VerificationTrace['toJSON']>
];

// Both directions matter. A partial report can accept the full report while hiding fields.
export const acceptsUpstream = (values: Upstream): Contracts => values;
export const preservesUpstream = (values: Contracts): Upstream => values;

// Host applications can pass real sessions and reports straight to the GUI.
export const renderSession = (session: gui.IChargingSession | gui.IVerificationReportSession, doc: Document) =>
    gui.renderSessionVerificationView(session, doc);
export const renderBalance = (report: gui.IVerificationReport, doc: Document) =>
    gui.renderReportEnergyBalances(report, 0, doc);
export const renderDCC = (dcc: gui.DCCVerificationInput, doc: Document) =>
    gui.renderDCCVerificationView(dcc, doc);
export const renderReportDCC = (report: gui.IVerificationReport, doc: Document) =>
    gui.renderReportDCCVerification(report, 0, doc);
export const renderMeter = (binding: poi.VerifiedMeterKeyBinding | poi.HistoricalMeterKeyBinding): gui.MeterKeyProvenance => binding;
export const verifiedReport = (review: gui.VerificationReview): gui.IVerificationReport => review.report;
export const traceReadings = (review: gui.VerificationReview): readonly gui.MeasurementTrace[] => gui.measurementTraces(review, 0);
