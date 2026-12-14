import * as core from '@open-charging-cloud/chargy-core';
import * as poi from '@open-charging-cloud/wwcp-poi';
import { checkedArchiveCopy } from './verificationEvidence.js';
export { renderLongTermReview, renderCheckpointHistory, renderLongTermFailure, renderArchiveCoverage } from './longTermView.js';

export type LongTermReviewOptions = core.LongTermVerificationOptionsV3;
export type LongTermAssessment = core.ILongTermVerificationReportV3;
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
function requireV3(report: core.ILongTermVerificationReport | core.ILongTermVerificationReportV2 | LongTermAssessment): LongTermAssessment {
    if (report['@context'] !== core.longTermReportContextV3)
        throw new Error('Expected a v3 assessment with history and time quorum');
    return report;
}

/** Keep the verified VEPL and the embedded VEP distinct. Neither is saved or exported automatically. */
export async function reviewLongTermArchive(input: Uint8Array, options: LongTermReviewOptions): Promise<{
    assessment: LongTermAssessment;
    originalPackage: () => Uint8Array<ArrayBuffer>;
}> {
    const bytes = checkedArchiveCopy(input);
    const assessment = requireV3(await core.verifyLongTermEvidence(bytes, options));
    return { assessment, originalPackage: () => checkedArchiveCopy(core.extractOriginalEvidencePackage(bytes)) };
}

/** The host supplies independent local observations and a policy. Propagate typed POI errors unchanged. */
export function reviewCheckpointHistory(...args: CheckpointHistoryArgs): CheckpointHistory {
    return poi.verifyCheckpointEvidenceChain(...args);
}

