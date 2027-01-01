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

interface Software { readonly name: string; readonly version: string; }

/**
 * Says what another implementation or version means for a replay, or `undefined` if both are the
 * same. Another version may reach other findings from the same bytes, so a difference is no evidence
 * of forgery on its own. It is not explained away either: only the version that made the report can
 * settle it.
 */
export function softwareDifference(made: Software, checked: Software, findingsMatch: boolean,
                                   options: VerificationTextOptions): string | undefined {
    if (made.name === checked.name && made.version === checked.version) return undefined;
    const { t } = verificationTexts('softwareDifference', options);
    const versions = t('made', 'The report was made with', 'Der Bericht wurde erstellt mit') + ' ' + made.name + ' ' + made.version + ', ' +
        t('checked', 'the replay ran with', 'nachgerechnet wurde mit') + ' ' + checked.name + ' ' + checked.version + '. ';
    return versions + (findingsMatch
        ? t('sameFindings', 'Both reached the same findings. Only the named software differs.',
            'Beide kommen zu denselben Befunden. Nur die genannte Software unterscheidet sich.')
        : t('otherFindings', 'Another version can reach other findings from the same data, so the difference alone does not show a forgery. Replay the package with the version that made the report to settle it.',
            'Eine andere Version kann aus denselben Daten andere Befunde ableiten. Die Abweichung allein belegt daher keine Fälschung. Klarheit bringt eine Nachrechnung mit der Version, die den Bericht erstellt hat.'));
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
