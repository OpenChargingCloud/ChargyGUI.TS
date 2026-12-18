import type { IEVRenderOptions } from './evLocalization.js';

export type VerificationTextOptions = Pick<IEVRenderOptions, 'language' | 'localize'>;

/**
 * Built-in English and German wording for the verification report views, overridable by the host.
 * Keys are namespaced per view so a host dictionary cannot shadow another view's label.
 */
export interface VerificationTexts {
    /** `t(key, english, german)`. The host's `localize` wins whenever it answers with something else. */
    readonly t: (key: string, en: string, german: string) => string;
    readonly german: boolean;
}

export function verificationTexts(namespace: string, options: VerificationTextOptions): VerificationTexts {
    const german = options.language?.toLowerCase().startsWith('de') === true;
    return {
        german,
        t: (key, en, de): string => {
            const id = namespace + '.' + key;
            const translated = options.localize?.(id);
            return translated !== undefined && translated !== id ? translated : german ? de : en;
        }
    };
}

/**
 * Writes a digest the way an endorsement does: the algorithm belongs to the value, not to the
 * label, so a reader never has to find out elsewhere what was hashed with what, and a new
 * algorithm needs no new wording. Core already prefixes the digests it mints; the older fields
 * of a report and a manifest carry bare hex, and this puts them in the same form.
 */
export function namedDigest(algorithm: 'SHA-256' | 'SHA-384' | 'SHA-512', value: string): string {
    return value.includes(':') ? value : algorithm + ':' + value;
}
