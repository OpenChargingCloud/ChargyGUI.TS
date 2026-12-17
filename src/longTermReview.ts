import * as core from '@open-charging-cloud/chargy-core';
import * as poi from '@open-charging-cloud/wwcp-poi';
import { checkedArchiveCopy } from './verificationEvidence.js';
export { renderLongTermReview, renderCheckpointHistory, renderLongTermFailure, renderArchiveCoverage } from './longTermView.js';

/** v4 for a package without a manifest signature, such as one a web application created. */
export type LongTermReviewOptions = core.LongTermVerificationOptionsV3 | core.LongTermVerificationOptionsV4;
export type LongTermAssessment = core.ILongTermVerificationReportV3 | core.ILongTermVerificationReportV4;
export type CheckpointHistoryArgs = Parameters<typeof poi.verifyCheckpointEvidenceChain>;
export type CheckpointHistory = poi.VerifiedEvidenceChain;
export type TrustedArchiveArgs = Parameters<typeof poi.verifyTrustedArchiveSegment>;
export type ArchiveInspectionArgs = Parameters<typeof poi.verifyArchiveSegment>;
export type ArchiveBatchCoverage = poi.ArchiveVerificationCoverage;
export type ArchiveCoverage = poi.VerifiedArchiveSegment;
export type TrustedArchiveCoverage = poi.TrustedArchiveSegment;

export function supportsLongTermReview(): boolean {
    return typeof core.verifyLongTermEvidence === 'function' &&
        typeof core.extractOriginalEvidencePackage === 'function';
}

export function supportsCheckpointHistory(): boolean {
    return typeof poi.verifyCheckpointEvidenceChain === 'function';
}

export function supportsArchiveCoverage(): boolean {
    return typeof poi.verifyTrustedArchiveSegment === 'function' && typeof poi.verifyArchiveSegment === 'function';
}

/** Diagnostic integrity check only. Authority requires reviewTrustedArchive. */
export function inspectArchiveCoverage(...args: ArchiveInspectionArgs): ArchiveCoverage {
    return poi.verifyArchiveSegment(...args);
}

/** Never retry a failed authority check using the integrity-only path. */
export function reviewTrustedArchive(...args: TrustedArchiveArgs): TrustedArchiveCoverage {
    return poi.verifyTrustedArchiveSegment(...args);
}

// JavaScript callers can supply options for one of Core's older overloads.
function requireTimeEvidence(report: core.ILongTermVerificationReport | core.ILongTermVerificationReportV2 |
                                     LongTermAssessment): LongTermAssessment {
    const context = report['@context'];
    if (context !== core.longTermReportContextV3 && context !== core.longTermReportContextV4)
        throw new Error('Expected a v3 or v4 assessment with history and time quorum');
    return report;
}

/** An unsigned package yields v4 and needs Core's own overload; the trust decides which one applies. */
function assessArchive(bytes: Uint8Array, options: LongTermReviewOptions):
    Promise<core.ILongTermVerificationReportV3 | core.ILongTermVerificationReportV4> {
    return options.trust.allowUnsigned === true && options.trust.trustedManifestSigner === undefined
        ? core.verifyLongTermEvidence(bytes, options as core.LongTermVerificationOptionsV4)
        : core.verifyLongTermEvidence(bytes, options);
}

/** Keep the verified VEPL and the embedded VEP distinct. Neither is saved or exported automatically. */
export async function reviewLongTermArchive(input: Uint8Array, options: LongTermReviewOptions): Promise<{
    assessment: LongTermAssessment;
    originalPackage: () => Uint8Array<ArrayBuffer>;
}> {
    const bytes = checkedArchiveCopy(input);
    const assessment = requireTimeEvidence(await assessArchive(bytes, options));
    return { assessment, originalPackage: () => checkedArchiveCopy(core.extractOriginalEvidencePackage(bytes)) };
}

/** The host supplies independent local observations and a policy. Propagate typed POI errors unchanged. */
export function reviewCheckpointHistory(...args: CheckpointHistoryArgs): CheckpointHistory {
    return poi.verifyCheckpointEvidenceChain(...args);
}

