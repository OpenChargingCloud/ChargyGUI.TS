import * as core from '@open-charging-cloud/chargy-core';

const maxInputs = 1000;
const maxInputBytes = 50 * 1024 * 1024;
// Core limits the decompressed contents. Allow room for the archive directory and signatures.
export const maxEvidenceArchiveBytes = 64 * 1024 * 1024;

export type ReviewReport = core.IVerificationReport;
export type ReviewDecisionLog = core.IVerificationDecisionLog;
export type ReviewReplay = core.IEvidenceReproduction;
export type ReviewOptions = core.IEvidencePackageOptions;
export type ReviewTrust = core.IEvidencePackageTrust;
export type ReviewReplayOptions = core.EvidenceReplayOptions;
export type ReviewApplication = core.IApplicationIdentity;
export type ReviewEndorsementInput = core.IEvidenceEndorsementInput;
export type ReviewEndorsementKey = Parameters<typeof core.createEvidenceEndorsement>[2];
export type ReviewEndorsementTrust = core.IEndorsementTrust;
export type ReviewEndorsements = core.IEndorsementsAssessment;
export type ReviewTimeRequest = core.IEvidenceTimeRequest;
export type ReviewTimeHash = core.EvidenceHash;
export type ReviewEndorsementRole = core.EndorsementRole;
export type ReviewEndorsementClaim = core.IEvidenceEndorsement;
export type ReviewEndorsementReplay = core.IEndorsementReplay;

/** Claims the host wants to sign. Role and texts are the host's, the statement is not. */
export interface ReviewEndorsementDraft {
    readonly role: ReviewEndorsementRole;
    readonly authority?: string;
    readonly reference?: string;
    readonly claimedAt?: number;
    /** Only for a replayed statement. */
    readonly application?: core.IApplicationIdentityInput;
}

/**
 * Exactly what a signature would cover, assembled before any key is used.
 * Every field is reproduced from Core's own values for this review; `tests/verificationEndorsements.test.ts`
 * compares a preview with the signed claim field by field.
 */
export interface ReviewEndorsementPreview {
    readonly packageSha512: string;
    readonly role: ReviewEndorsementRole;
    readonly statement: core.EndorsementStatement;
    readonly replay: ReviewEndorsementReplay | null;
    readonly authority: string | null;
    readonly reference: string | null;
    readonly claimedAt: number | null;
}

/** Entries of the long-term chain around the package. Structural only, nothing here is authenticated. */
export interface ReviewChain {
    /** Serial timestamps in the chain, or null if the archive has parallel time rounds. */
    readonly timestamps: number | null;
    readonly endorsements: number;
    readonly timeRounds: boolean;
}

export function supportsVerificationEvidence(): boolean {
    return typeof core.createVerificationEvidencePackage === 'function' &&
        typeof core.decodeVerificationEvidencePackage === 'function' &&
        typeof core.reproduceEvidencePackage === 'function' &&
        typeof core.parseVerificationReport === 'function' &&
        typeof core.decodeVerificationReportMcbor === 'function' &&
        typeof core.serializeVerificationReport === 'function' &&
        typeof core.encodeVerificationReportToMcbor === 'function' &&
        typeof core.createVerificationDecisionLog === 'function' &&
        typeof core.serializeVerificationDecisionLog === 'function' &&
        typeof core.verifyVerificationDecisionLog === 'function';
}

/** Core 0.24.0 and later: application identity, endorsements and timestamps around the package. */
export function supportsVerificationEndorsements(): boolean {
    return typeof core.createEvidenceEndorsement === 'function' &&
        typeof core.appendEvidenceEndorsement === 'function' &&
        typeof core.verifyEvidenceEndorsements === 'function' &&
        typeof core.createEvidenceTimeRequest === 'function' &&
        typeof core.appendEvidenceTimestamp === 'function' &&
        typeof core.extractOriginalEvidencePackage === 'function';
}
export function checkedArchiveCopy(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > maxEvidenceArchiveBytes)
        throw new RangeError('Invalid evidence archive size');
    return Uint8Array.from(bytes);
}

/** Take a snapshot before parsing, expanding archives or merging sessions. Never serialize a parsed CTR as an input. */
export function captureVerificationInputs(files: readonly core.ChargyInterfaces.IFileInfo[]): core.ChargyInterfaces.IFileInfo[] {
    if (!files.length || files.length > maxInputs) throw new RangeError('Invalid evidence input count');
    let total = 0;
    return files.map(({ name, type, data, error }) => {
        if (error !== undefined || data === undefined) throw new Error('Evidence requires all original input bytes');
        total += data.byteLength;
        if (total > maxInputBytes) throw new RangeError('Evidence inputs exceed 50 MiB');
        const base = name.split(/[\\/]/u).at(-1);
        if (!base) throw new Error('Missing evidence input filename');
        return { name: base, type, data: data instanceof ArrayBuffer ? new Uint8Array(data.slice(0)) : Uint8Array.from(data) };
    });
}

export type ReviewFormat = 'report' | 'mcbor' | 'decisions' | 'vep' | 'vepl';
export interface ReviewExport {
    readonly name: string;
    readonly mediaType: string;
    readonly data: Uint8Array<ArrayBuffer>;
}

interface ReviewArchive {
    /** The original VEP. */
    readonly bytes: Uint8Array;
    /** The VEP itself or its long-term chain with endorsements and timestamps. */
    readonly evidence: Uint8Array;
    readonly opened: core.IOpenedEvidencePackage;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** What a replay recorded about the package. Core copies the last two fields into a `replayed` endorsement. */
interface ReplayFacts {
    /** Which package was replayed, so a replay of other bytes is refused as Core refuses it. */
    readonly packageSha512: string;
    readonly policySha256: string;
    readonly manifestSignature: 'verified' | 'unsigned';
}

/** Keyed by the replay object itself, like Core, so a copied result carries no facts either. */
const replayFacts = new WeakMap<object, ReplayFacts>();

function chainOf(evidence: Uint8Array, original: Uint8Array): ReviewChain {
    if (evidence === original) return { timestamps: 0, endorsements: 0, timeRounds: false };
    const endorsements = core.verifyEvidenceEndorsements(evidence, { endorsers: [] }).endorsements;
    try {
        // Every chain entry contributes one digest to the next request.
        const entries = core.createEvidenceTimeRequest(evidence).previousDigests.length;
        return { timestamps: entries - endorsements.length, endorsements: endorsements.length, timeRounds: false };
    } catch {
        return { timestamps: null, endorsements: endorsements.length, timeRounds: true };
    }
}

/**
 * All exports in a review refer to one run. Archive trust is always chosen by the caller.
 * Endorsements and timestamps never change the run. They return a new review.
 */
export class VerificationReview {
    readonly #archive: ReviewArchive | undefined;
    public readonly report: ReviewReport;
    public readonly decisionLog: ReviewDecisionLog;
    public readonly manifestSignature?: core.IOpenedEvidencePackage['manifestSignature'];
    public readonly reportSignature?: core.IOpenedEvidencePackage['reportSignature'];
    public readonly archivePolicySha256?: string;
    /** Claims of the producing application from manifest v2. Null for manifest v1 or a standalone report. */
    public readonly application: ReviewApplication | null = null;
    /** Structure of the surrounding chain. Null for a standalone report. */
    public readonly chain: ReviewChain | null = null;

    private constructor(report: ReviewReport, log: ReviewDecisionLog, archive?: ReviewArchive) {
        this.report = report;
        this.decisionLog = log;
        if (archive) {
            this.#archive = archive;
            this.manifestSignature = archive.opened.manifestSignature;
            this.reportSignature = archive.opened.reportSignature;
            this.archivePolicySha256 = archive.opened.manifest.policySha256;
            this.application = archive.opened.application;
            this.chain = chainOf(archive.evidence, archive.bytes);
        }
    }

    /** The default local producer creates an unsigned package. Signed output needs matching verification keys. */
    public static async create(files: readonly core.ChargyInterfaces.IFileInfo[], options: ReviewOptions = {},
                               trust: ReviewTrust = { allowUnsigned: true }): Promise<VerificationReview> {
        const bytes = await core.createVerificationEvidencePackage(captureVerificationInputs(files), options);
        return VerificationReview.openPackage(bytes, trust);
    }

    /**
     * Open a VEP or its long-term chain. Never allow unsigned imported packages implicitly.
     * The chain is checked structurally. Check its time evidence with `reviewLongTermArchive`.
     */
    public static openPackage(input: Uint8Array, trust: ReviewTrust = {}): VerificationReview {
        const evidence = checkedArchiveCopy(input);
        const bytes = supportsVerificationEndorsements() ? checkedArchiveCopy(core.extractOriginalEvidencePackage(evidence)) : evidence;
        const opened = core.decodeVerificationEvidencePackage(bytes, trust);
        return new VerificationReview(opened.report, opened.decisionLog,
            { bytes, evidence: sameBytes(bytes, evidence) ? bytes : evidence, opened });
    }

    /** A standalone report has no authenticated package or original inputs. */
    public static openReport(input: string | Uint8Array, decisionJSON?: string): VerificationReview {
        const report = typeof input === 'string' ? core.parseVerificationReport(input)
            : core.decodeVerificationReportMcbor(checkedArchiveCopy(input));
        if (decisionJSON !== undefined && !core.verifyVerificationDecisionLog(decisionJSON, report))
            throw new Error('Decision log differs from the selected report');
        return new VerificationReview(report, core.createVerificationDecisionLog(report));
    }

    public get hasPackage(): boolean { return this.#archive !== undefined; }

    /** True once endorsements or timestamps surround the package. */
    public get hasChain(): boolean { return this.#archive !== undefined && this.#archive.evidence !== this.#archive.bytes; }

    /** SHA-512 of the unchanged package, as Core computes it. Every endorsement binds this digest. */
    public get packageSha512(): string {
        return core.verifyEvidenceEndorsements(this.#package().bytes, { endorsers: [] }).packageSha512;
    }

    #package(): ReviewArchive {
        if (!this.#archive) throw new Error('A standalone report has no original package');
        return this.#archive;
    }

    #with(evidence: Uint8Array): VerificationReview {
        const archive = this.#package();
        return new VerificationReview(this.report, this.decisionLog, { ...archive, evidence: checkedArchiveCopy(evidence) });
    }

    /**
     * Sign a statement about the unchanged package. For `replayed`, pass the object
     * returned by `replay` of this review; Core rejects copies and other packages.
     */
    public withEndorsement(input: ReviewEndorsementInput, key: ReviewEndorsementKey): VerificationReview {
        const { evidence } = this.#package();
        return this.#with(core.appendEvidenceEndorsement(evidence, core.createEvidenceEndorsement(evidence, input, key)));
    }

    /**
     * Adopt a chain a remote service returned, for example a `service` endorsement with its timestamp.
     * The run never changes: a chain around any other bytes is rejected instead of replacing the package.
     */
    public withChain(evidence: Uint8Array): VerificationReview {
        const archive = this.#package();
        const chain = checkedArchiveCopy(evidence);
        if (!sameBytes(core.extractOriginalEvidencePackage(chain), archive.bytes))
            throw new Error('The returned chain wraps a different evidence package');
        return this.#with(chain);
    }

    /** Only digests leave the device. The host asks for consent before contacting a time authority. */
    public timeRequest(hash: ReviewTimeHash = 'SHA-512'): ReviewTimeRequest {
        return core.createEvidenceTimeRequest(this.#package().evidence, hash);
    }

    /** Structural check only. `reviewLongTermArchive` authenticates the authority and its time. */
    public withTimestamp(token: Uint8Array): VerificationReview {
        return this.#with(core.appendEvidenceTimestamp(this.#package().evidence, Uint8Array.from(token)));
    }

    /** Each signature against locally selected keys per role. Never takes keys from the archive. */
    public endorsements(trust: ReviewEndorsementTrust): ReviewEndorsements {
        return core.verifyEvidenceEndorsements(this.#package().evidence, trust);
    }

    public exportFile(format: ReviewFormat): ReviewExport {
        switch (format) {
            case 'vep':
                return { name: 'verification.vep', mediaType: 'application/zip', data: checkedArchiveCopy(this.#package().bytes) };
            case 'vepl':
                if (!this.hasChain) throw new Error('The package has no endorsements or timestamps');
                return { name: 'verification.vepl', mediaType: 'application/zip', data: checkedArchiveCopy(this.#package().evidence) };
            case 'mcbor':
                return { name: 'verification.mcbor', mediaType: 'application/vnd.openchargingcloud.chargy-verification-report+cbor',
                    data: Uint8Array.from(core.encodeVerificationReportToMcbor(this.report)) };
            case 'report':
                return { name: 'verification.json', mediaType: 'application/json',
                    data: new TextEncoder().encode(core.serializeVerificationReport(this.report)) };
            case 'decisions':
                return { name: 'decisions.json', mediaType: 'application/json',
                    data: new TextEncoder().encode(core.serializeVerificationDecisionLog(this.decisionLog)) };
        }
    }

    /** Never promote the archive's policy digest or the result of an earlier replay to local trust. */
    public async replay(options: ReviewReplayOptions): Promise<ReviewReplay> {
        if (!this.#archive) throw new Error('Offline replay requires a VEP');
        const bytes = checkedArchiveCopy(this.#archive.bytes);
        const replay = await core.reproduceEvidencePackage(bytes, options);
        // The two fields Core adds to a `replayed` endorsement from the replay options, not from the result.
        replayFacts.set(replay, {
            packageSha512: this.packageSha512,
            policySha256: options.approvedPolicySha256 ?? core.evidencePolicySha256(options.verification ?? {}),
            manifestSignature: core.decodeVerificationEvidencePackage(bytes, options.trust).manifestSignature
        });
        return replay;
    }

    /**
     * What a signature would cover, before any key is used. Pass the replay of this review that the
     * signature refers to, or null to state explicitly that no replay took place.
     */
    public async endorsementPreview(draft: ReviewEndorsementDraft, replay: ReviewReplay | null): Promise<ReviewEndorsementPreview> {
        const common = {
            packageSha512: this.packageSha512, role: draft.role,
            authority: draft.authority ?? null, reference: draft.reference ?? null, claimedAt: draft.claimedAt ?? null
        };
        if (!replay) return { ...common, statement: 'acknowledged', replay: null };
        const facts = replayFacts.get(replay);
        if (!facts || facts.packageSha512 !== common.packageSha512)
            throw new Error('Replay this exact evidence package in this review first');
        return { ...common, statement: 'replayed', replay: {
            reproduced: replay.reproduced, reportMatches: replay.reportMatches,
            policyMatches: replay.policyMatches, findingsMatch: replay.findingsMatch,
            originalReportSha256: await core.sha256(core.canonicalJSONBytes(replay.originalReport)),
            actualReportSha256: await core.sha256(core.canonicalJSONBytes(replay.actualReport)),
            policySha256: facts.policySha256, manifestSignature: facts.manifestSignature,
            implementation: core.verificationSoftware,
            application: draft.application
                ? core.normalizeApplicationIdentity(draft.application, core.verificationSoftware.version) : null
        } };
    }
}
