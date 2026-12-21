import type { ReviewDecisionLog, ReviewReport, VerificationReview } from './verificationEvidence.js';

type Session = ReviewReport['sessions'][number];
type Series = Session['measurements'][number];
type KeyDocument = NonNullable<Session['dimensions']['keyEvidence']>['documents'][number];
type Decision = ReviewDecisionLog['decisions'][number];

/** References into one report. A session verdict is never a verdict about one reading. */
export interface MeasurementTrace {
    readonly reportSha256: string;
    readonly pointer: string;
    readonly meterId: Series['meterId'];
    readonly obis: Series['obis'];
    readonly direction: Series['direction'];
    readonly reading: Series['readings'][number];
    readonly keyAssociation: 'matched' | 'missing' | 'ambiguous' | 'inconsistent';
    readonly keyDocument: KeyDocument | null;
    readonly keyPointer: string | null;
    /** Verified proof checks referring to the commits cited by this document's sources. */
    readonly proofPointers: readonly string[];
    readonly sessionDimensions: Session['dimensions'];
    readonly balance: NonNullable<Session['energyBalances']>['charge'];
    readonly balancePointer: string | null;
    readonly dccBalance: NonNullable<Session['dccVerification']>['balances']['charge'];
    readonly dccBalancePointer: string | null;
    readonly decisions: readonly Decision[];
}

/** Follow Core's report pointers and OCMF digest within this session only. No verification or arithmetic here. */
export function measurementTraces(review: VerificationReview, sessionIndex: number): readonly MeasurementTrace[] {
    const session = review.report.sessions[sessionIndex];
    if (!session) throw new RangeError('Unknown verification session');
    const base = '/sessions/' + String(sessionIndex);
    const dimensions = session.dimensions;
    const evidence = dimensions.keyEvidence;
    const documents = new Map<string, { check: KeyDocument; pointer: string } | null>();
    evidence?.documents.forEach((check, index) => {
        const pointer = base + '/dimensions/keyEvidence/documents/' + String(index);
        documents.set(check.documentSha256, documents.has(check.documentSha256) ? null : { check, pointer });
    });
    const decisions = new Map<string, Decision[]>();
    const proofs = new Map<string, string[]>();
    dimensions.proofChecks?.forEach((proof, index) => {
        if (proof.status !== 'verified') return;
        const path = base + '/dimensions/proofChecks/' + String(index);
        for (const commit of proof.commitIds) {
            const paths = proofs.get(commit) ?? [];
            paths.push(path);
            proofs.set(commit, paths);
        }
    });
    for (const decision of review.decisionLog.decisions) {
        for (const path of decision.evidence) {
            if (!path.startsWith(base + '/')) continue;
            const group = decisions.get(path) ?? [];
            group.push(decision);
            decisions.set(path, group);
        }
    }
    const result: MeasurementTrace[] = [];
    session.measurements.forEach((series, index) => {
        const path = base + '/measurements/' + String(index);
        const { meterId, direction, obis } = series;
        const candidate = direction && session.energyBalances?.[direction];
        const balance = candidate && meterId && candidate.stationMeterId === meterId ? candidate : null;
        const balancePointer = balance && direction ? base + '/energyBalances/' + direction : null;
        const dccCandidate = direction && session.dccVerification?.balances[direction];
        const dccBalance = dccCandidate && meterId && dccCandidate.stationMeterId === meterId ? dccCandidate : null;
        const dccBalancePointer = dccBalance && direction ? base + '/dccVerification/balances/' + direction : null;
        series.readings.forEach((reading, number) => {
            const pointer = path + '/readings/' + String(number);
            const match = reading.ocmf ? documents.get(reading.ocmf.documentSha256) : undefined;
            const consistent = match && reading.timestamp && match.check.measurementTimes.includes(Date.parse(reading.timestamp))
                && evidence?.meterSerialNumber === meterId && evidence.evseId === session.evseId;
            const keyPointer = consistent ? match.pointer : null;
            const proofPointers = consistent
                ? [...new Set(match.check.sources.flatMap(source => proofs.get(source.commitId) ?? []))]
                : [];
            const links = [pointer, keyPointer, ...proofPointers, base + '/dimensions/signature', base + '/dimensions/keyTrust',
                path + '/direction', base + '/dimensions/totalEnergyPlausibility', balancePointer, dccBalancePointer];
            result.push({
                reportSha256: review.decisionLog.reportSha256, pointer, meterId, obis, direction, reading,
                keyAssociation: match === undefined ? 'missing' : match === null ? 'ambiguous' : consistent ? 'matched' : 'inconsistent',
                keyDocument: consistent ? match.check : null, keyPointer, proofPointers,
                sessionDimensions: dimensions, balance, balancePointer, dccBalance, dccBalancePointer,
                decisions: [...new Set(links.flatMap(link => link ? decisions.get(link) ?? [] : []))]
            });
        });
    });
    return result;
}
