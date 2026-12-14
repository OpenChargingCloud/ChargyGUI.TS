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

export type ReviewFormat = 'report' | 'mcbor' | 'decisions' | 'vep';
export interface ReviewExport {
    readonly name: string;
    readonly mediaType: string;
    readonly data: Uint8Array<ArrayBuffer>;
}

/** All exports in a review refer to one run. Archive trust is always chosen by the caller. */
export class VerificationReview {
    readonly #archive: Uint8Array | undefined;
    public readonly report: ReviewReport;
    public readonly decisionLog: ReviewDecisionLog;
    public readonly manifestSignature?: core.IOpenedEvidencePackage['manifestSignature'];
    public readonly reportSignature?: core.IOpenedEvidencePackage['reportSignature'];
    public readonly archivePolicySha256?: string;

    private constructor(report: ReviewReport, log: ReviewDecisionLog, archive?: { bytes: Uint8Array; opened: core.IOpenedEvidencePackage }) {
        this.report = report;
        this.decisionLog = log;
        if (archive) {
            this.#archive = archive.bytes;
            this.manifestSignature = archive.opened.manifestSignature;
            this.reportSignature = archive.opened.reportSignature;
            this.archivePolicySha256 = archive.opened.manifest.policySha256;
        }
    }

    /** The default local producer creates an unsigned package. Signed output needs matching verification keys. */
    public static async create(files: readonly core.ChargyInterfaces.IFileInfo[], options: ReviewOptions = {},
                               trust: ReviewTrust = { allowUnsigned: true }): Promise<VerificationReview> {
        const bytes = await core.createVerificationEvidencePackage(captureVerificationInputs(files), options);
        return VerificationReview.openPackage(bytes, trust);
    }

    /** Never allow unsigned imported packages implicitly. */
    public static openPackage(input: Uint8Array, trust: ReviewTrust = {}): VerificationReview {
        const bytes = checkedArchiveCopy(input);
        const opened = core.decodeVerificationEvidencePackage(bytes, trust);
        return new VerificationReview(opened.report, opened.decisionLog, { bytes, opened });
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

    public exportFile(format: ReviewFormat): ReviewExport {
        switch (format) {
            case 'vep':
                if (!this.#archive) throw new Error('A standalone report has no original package');
                return { name: 'verification.vep', mediaType: 'application/zip', data: checkedArchiveCopy(this.#archive) };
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
        return core.reproduceEvidencePackage(checkedArchiveCopy(this.#archive), options);
    }
}
