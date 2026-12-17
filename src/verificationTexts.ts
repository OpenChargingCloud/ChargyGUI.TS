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
