import * as poi from '@open-charging-cloud/wwcp-poi';
import type { HistoricalMeterPolicy, SessionPriceVerification } from '@open-charging-cloud/wwcp-poi';

/** Local checkpoint trust is independent of the organizations witnessing pre-start price publication. */
export type CheckpointPolicy = Pick<HistoricalMeterPolicy, 'requirePublication' | 'requiredWitnesses' | 'witnesses'>;
export type CheckpointDecision = poi.CheckpointPolicyResult;
export interface POIVerificationOptions extends Pick<poi.VerifyMeterKeyRequest, 'keyAlgorithm'> {
    readonly meterCheckpoints?: CheckpointPolicy;
    readonly priceCheckpoints?: CheckpointPolicy;
    readonly limits?: poi.VerificationLimits;
    /** Receives diagnostics even on refusal. Never treated as evidence. */
    readonly onTrace?: (operation: 'meter' | 'price.verify' | 'price.assess', trace: ReturnType<poi.VerificationTrace['toJSON']>) => void;
}

export function assertMeterProfile(bindings: readonly { readonly key: { readonly algorithm: string } }[],
                                   required: string | undefined): void {
    if (required !== undefined && (!bindings.length || bindings.some(binding => binding.key.algorithm !== required)))
        throw new Error('Meter key does not match the locally required algorithm');
}

export function snapshotCheckpoints(policy: CheckpointPolicy = {}): CheckpointPolicy {
    const { requirePublication = false, requiredWitnesses = 0, witnesses = [] } = policy;
    if (typeof requirePublication !== 'boolean' || !Number.isSafeInteger(requiredWitnesses) || requiredWitnesses < 0)
        throw new Error('Invalid local checkpoint policy');
    return Object.freeze({ requirePublication, requiredWitnesses,
        witnesses: Object.freeze(witnesses.map(({ witness, key }) => Object.freeze({ witness, key }))) });
}

export class POIIncompleteError extends Error {
    public readonly incomplete = true;
    public constructor(public readonly reasonCode: string, message: string) { super(message); }
}

export function assertHistoricalTime(start: number, until: number, now: number): void {
    if (!(Number.isFinite(now) && now >= start && now < until))
        throw new POIIncompleteError('AUTHORIZATION_DEADLINE', 'Historical authorization expired or the clock moved backwards');
}

export function verificationFailure(error: unknown, language = 'en'): { incomplete: boolean; detail: string; code: string } {
    // Both thrown POIErrors and the verifier's serializable check() failures cross this boundary.
    const data = error !== null && typeof error === 'object' ? error : {};
    const code = 'reasonCode' in data && typeof data.reasonCode === 'string' ? data.reasonCode :
        'code' in data && typeof data.code === 'string' ? data.code :
        'status' in data && typeof data.status === 'string' ? data.status : '';
    const incomplete = code === 'AUTHORIZATION_DEADLINE' || ('name' in data && data.name === 'AbortError') ||
        ('incomplete' in data && data.incomplete === true);
    const raw = 'message' in data ? data.message : 'error' in data ? data.error : error;
    const message = raw && typeof raw === 'object'
        ? localizedMessage(raw, language)
        : typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
    return { incomplete, code, detail: (code ? code + ' · ' : '') + message };
}

function localizedMessage(raw: object, language: string): string {
    const entries = Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    for (const tag of [language, language.split('-')[0], 'en']) {
        const match = entries.find(([key]) => key === tag);
        if (match) return match[1];
    }
    return entries[0]?.[1] ?? '';
}

export function runPOICheck<T extends object>(options: POIVerificationOptions, signal: AbortSignal | undefined,
    operation: 'meter' | 'price.verify' | 'price.assess', action: (trace?: poi.VerificationTrace) => T & (T extends PromiseLike<unknown> ? never : unknown)): T {
    signal?.throwIfAborted();
    const budget = new poi.VerificationBudget({ ...(signal ? { signal } : {}), ...(options.limits ? { limits: options.limits } : {}) });
    const trace = options.onTrace ? new poi.VerificationTrace() : undefined;
    try {
        return budget.run<T>(() => action(trace));
    } catch (error) {
        // Delegate the interruption classification to the installed verifier.
        const checked = poi.check(() => { throw error; });
        if (!checked.ok && checked.incomplete)
            throw new POIIncompleteError(checked.reasonCode, checked.error);
        throw error;
    } finally {
        if (trace) options.onTrace?.(operation, trace.toJSON());
    }
}

export function canPinPrice(price: SessionPriceVerification): boolean {
    const checkpoint = price.checkpointPolicy;
    return price.signatures === 'valid' && price.applicability === 'bound' && price.selected !== undefined &&
        price.publication !== 'invalid' && price.publicationBeforeStart !== 'invalid' &&
        price.agreement !== 'invalid' && price.customerConsent !== 'invalid' && !price.chainGaps &&
        (!checkpoint.required || checkpoint.satisfied);
}
