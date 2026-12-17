import * as core from '@open-charging-cloud/chargy-core';
import { reviewLongTermArchive, type LongTermAssessment, type LongTermReviewOptions } from './longTermReview.js';
import {
    checkedArchiveCopy, supportsVerificationEndorsements,
    type ReviewApplication, type ReviewEndorsement, type ReviewEndorsementClaim, type ReviewEndorsementKey,
    type ReviewReport, type VerificationReview
} from './verificationEvidence.js';

/**
 * Package 8, GUI side of the verification service flow of decision D1. The web application cannot
 * hold a key that identifies the operator of the page, so it signs nothing: a service replays the
 * package with its own implementation and signs an endorsement with the role `service`.
 *
 * Everything that is specific to one deployment comes from the host: the operator's name, the
 * purpose wording, the transport, the pinned service key and the configured time services. This
 * module decides nothing about the wire format - `ServiceTransport` is a host adapter.
 */

/** What leaves the device. The whole package, original records included, not only digests. */
export interface IVerificationSubmission {
    /**
     * What is sent: the `.vep` bytes, or the `.vepl` chain once signatures or timestamps surround them.
     * A service that is handed a chain has to append its endorsement to it; it must not drop entries.
     */
    readonly evidence: Uint8Array<ArrayBuffer>;
    /** True when the submission is a chain, so earlier signatures travel with it. */
    readonly isChain: boolean;
    /** Endorsements already in the submission. The answer may not have fewer. */
    readonly endorsements: number;
    readonly packageSha512: string;
    readonly bytes: number;
    /** The original inputs inside the package, as the report names them. */
    readonly inputs: readonly { readonly name: string; readonly mediaType: string | null; readonly bytes: number; readonly sha256: string }[];
    readonly sessions: number;
    /** Claimed by the application, never verified here. The service compares it with published releases. */
    readonly application: ReviewApplication | null;
    readonly manifestSignature: 'verified' | 'unsigned';
}

/**
 * The outcome a host transport reports back. The GUI defines no HTTP mapping: the service's request
 * and response format and its error codes are not specified yet, so the host adapter translates them
 * into these two cases. Since 0.24.0 a refusal is signed as well, so both a confirmation and a
 * refusal come back as the same thing - the archive. Whether the answer confirms or refuses is read
 * from the signed endorsement, never from the transport.
 */
export type ServiceResponse =
    /** The service replayed the package and returned the chain with its endorsement and its own report. */
    | { readonly outcome: 'answered'; readonly evidence: Uint8Array; readonly reason?: string }
    /** The package never reached the service, or the service answered with an error. */
    | { readonly outcome: 'failed'; readonly reason?: string };

export type ServiceTransport = (submission: IVerificationSubmission) => Promise<ServiceResponse>;

/** Configured by the host for one deployment. Nothing here may be read out of a service response. */
export interface IVerificationServiceConfig {
    /** Who operates the service and therefore signs, e.g. "GraphDefined GmbH". */
    readonly operator: string;
    /** Why the package is sent, in the host's own wording. */
    readonly purpose: string;
    /** Public key of the service, obtained through a separate channel and pinned in the release. */
    readonly serviceKey: ReviewEndorsementKey;
    /** Where that key came from, e.g. "built into this release, published at ...". A host claim. */
    readonly keySource?: string;
    /** Host adapter for the request. The GUI never opens a connection itself. */
    readonly send: ServiceTransport;
    /** Shown in the notice, e.g. the service endpoint. */
    readonly endpoint?: string;
    /** How long the service keeps the package. D6: for now there is no automatic deletion. */
    readonly retention?: string;
    /**
     * The time services the host has configured, for checking the timestamp that comes with the
     * response. Without them the timestamp stays unchecked here.
     */
    readonly timeServices?: () => LongTermReviewOptions | Promise<LongTermReviewOptions>;
}

/** The service's answer, checked against the pinned key. A missing or unchecked part is never a pass. */
export interface IVerificationServiceResult {
    /**
     * `endorsed` only for a signed statement whose findings match. A signed refusal is `refused`,
     * and anything that could not be adopted or carries no service endorsement is `failed`.
     */
    readonly outcome: 'endorsed' | 'refused' | 'failed';
    /** The same run with the returned chain, or null when there is nothing to adopt. */
    readonly review: VerificationReview | null;
    /** `missing` when the response carries no endorsement for the role `service`. */
    readonly signature: core.EndorsementSignature | 'missing';
    /** Thumbprint of the key the host pinned. Show it next to the signature. */
    readonly fingerprint: string;
    /** Key identifier in the returned endorsement. Unauthenticated until `signature` is `verified`. */
    readonly signedBy: string | null;
    readonly claim: ReviewEndorsementClaim | null;
    /** The service's own replayed report from the chain, bound by the signed digest, or null. */
    readonly report: ReviewReport | null;
    /** Whether the returned chain wraps exactly the bytes that were sent. */
    readonly samePackage: boolean;
    /** Where the service's own report differs from the packaged one, recomputed here from the chain. */
    readonly differences: readonly string[];
    readonly truncated: boolean;
    /** The service's or the transport's own words, shown as text. */
    readonly reason: string | null;
    /** Result of the host's configured time services over the returned chain, or null. */
    readonly time: LongTermAssessment | null;
    /** Why the time check could not run or did not complete. */
    readonly timeError: string | null;
}

export function supportsVerificationService(): boolean {
    return supportsVerificationEndorsements() && typeof core.longTermKeyId === 'function';
}

/** Human-comparable form of a key thumbprint. No fingerprint format is specified yet; this groups the hex. */
export function fingerprintGroups(fingerprint: string, group = 8): string {
    return (fingerprint.match(new RegExp('.{1,' + String(group) + '}', 'gu')) ?? []).join(' ');
}

/** Everything the notice has to name, taken from the package itself rather than from the host. */
export function verificationSubmission(review: VerificationReview): IVerificationSubmission {
    const evidence = review.exportFile(review.hasChain ? 'vepl' : 'vep').data;
    return {
        evidence, isChain: review.hasChain, endorsements: review.chain?.endorsements ?? 0,
        packageSha512: review.packageSha512, bytes: evidence.byteLength,
        inputs: review.report.inputs.map(input => ({
            name: input.name, mediaType: input.mediaType ?? null, bytes: input.bytes, sha256: input.sha256
        })),
        sessions: review.report.sessions.length,
        application: review.application,
        manifestSignature: review.manifestSignature ?? 'unsigned'
    };
}

/** Digests of the chain entries, in order. Empty for a bare package, null for a chain in time rounds. */
function chainDigests(review: VerificationReview): readonly string[] | null {
    if (!review.hasChain) return [];
    try { return review.timeRequest('SHA-512').previousDigests; } catch { return null; }
}

/** Every endorsement in the chain as its position and signing key. Readable through time rounds too. */
function chainEndorsements(review: VerificationReview): readonly string[] {
    if (!review.hasChain) return [];
    return review.endorsements({ endorsers: [] }).endorsements
        .map(entry => String(entry.position) + ':' + entry.keyId);
}

/**
 * A service may append to what it received, never drop from it. Every endorsement that was sent has
 * to sit at the same position afterwards, signed by the same key; a dropped timestamp before it
 * shifts those positions. Serial entries are compared by digest as well, which a time round hides.
 */
function keepsEntries(sent: VerificationReview, returned: VerificationReview): boolean {
    const signatures = chainEndorsements(returned);
    if (!chainEndorsements(sent).every((entry, index) => signatures[index] === entry)) return false;
    const before = chainDigests(sent), after = chainDigests(returned);
    if (before === null || after === null) return true;
    return before.every((digest, index) => after[index] === digest);
}

function emptyResult(outcome: IVerificationServiceResult['outcome'], fingerprint: string,
                     reason: string | null): IVerificationServiceResult {
    return { outcome, review: null, signature: 'missing', fingerprint, signedBy: null, claim: null, report: null,
        samePackage: false, differences: [], truncated: false, reason, time: null, timeError: null };
}

/**
 * A refusal is signed too, so the answer itself says whether it confirms: only matching findings are
 * a confirmation. An endorsement without a replay states that the service did not replay at all.
 */
function outcomeOf(endorsement: ReviewEndorsement | undefined): IVerificationServiceResult['outcome'] {
    if (!endorsement) return 'failed';
    return endorsement.claim.replay?.findingsMatch === true ? 'endorsed' : 'refused';
}

/**
 * Check a chain the service returned against the pinned key, without ever taking a key from it.
 * Call this directly when a chain arrives through another route, e.g. drag and drop.
 */
export async function assessServiceEndorsement(review: VerificationReview, returned: Uint8Array,
                                               config: IVerificationServiceConfig): Promise<IVerificationServiceResult> {
    const fingerprint = core.longTermKeyId(config.serviceKey);
    const base = emptyResult('failed', fingerprint, null);
    let adopted: VerificationReview;
    try {
        // Rejects a chain around any other bytes, so a service cannot substitute a package of its own.
        adopted = review.withChain(checkedArchiveCopy(returned));
    } catch (error) {
        return { ...base, reason: error instanceof Error ? error.message : String(error) };
    }
    // A service must not answer with a chain that has lost entries that were sent with the package.
    // Every entry contributes one digest to the next time request, in order, so the chain that was
    // sent has to be a prefix of the chain that came back.
    if (!keepsEntries(review, adopted))
        return { ...base, reason: 'The returned chain dropped signatures that were sent with the package' };
    const assessment = adopted.endorsements({ endorsers: [{ role: 'service', key: config.serviceKey }] });
    // The last `service` endorsement is the answer to this request; earlier ones belong to earlier rounds.
    const endorsement = assessment.endorsements.filter(entry => entry.claim.role === 'service').at(-1);
    const stored = endorsement?.report ?? null;
    // Recomputed locally from the report the signature binds, never taken from the service's word.
    const { differences, truncated } = stored
        ? review.differencesFrom(stored) : { differences: [], truncated: false };
    const result: IVerificationServiceResult = {
        ...base, outcome: outcomeOf(endorsement), review: adopted, samePackage: true,
        signature: endorsement?.signature ?? 'missing',
        signedBy: endorsement?.keyId ?? null,
        claim: endorsement?.claim ?? null, report: stored,
        differences: [...differences], truncated, reason: null, time: null, timeError: null
    };
    const services = config.timeServices;
    if (!services) return result;
    try {
        const { assessment: time } = await reviewLongTermArchive(returned, await services());
        return { ...result, time };
    } catch (error) {
        return { ...result, timeError: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Send the package for verification and signature, after the host has shown the notice and the user
 * has confirmed the request. Without sending there is simply no service signature; this is not a
 * consent dialog and there is no partial upload that would do instead.
 */
export async function submitForEndorsement(review: VerificationReview,
                                           config: IVerificationServiceConfig): Promise<IVerificationServiceResult> {
    const response = await config.send(verificationSubmission(review));
    if (response.outcome === 'failed')
        return emptyResult('failed', core.longTermKeyId(config.serviceKey), response.reason ?? null);
    const result = await assessServiceEndorsement(review, response.evidence, config);
    return response.reason === undefined ? result : { ...result, reason: response.reason };
}
