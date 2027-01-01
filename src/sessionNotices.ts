import { ErrorLevel, VerificationResult, type IChargingSession, type IError, type IWarning } from '@open-charging-cloud/chargy-core';
import { resolveI18NString } from './evLocalization.js';
import { verificationTexts, type VerificationTextOptions } from './verificationTexts.js';

type I18NText = IError['message'];

/** What the verifier reported in words, next to its results. It never replaces or changes a result. */
export interface SessionNotice {
    readonly level: 'error' | 'warning';
    /** `record` concerns the whole file, for example OCMF documents that could not be read. */
    readonly scope: 'record' | 'session' | 'series' | 'reading';
    readonly message: I18NText;
    /** Core's stable identifier, such as `Verification_OutdatedCryptography`. */
    readonly code?: string;
    /** Technical detail as Core states it, such as the signature algorithm. Not localized. */
    readonly details?: string;
    /** Timestamps of the readings this notice was given for. Empty for the other scopes. */
    readonly readings: readonly string[];
}

/**
 * For OCMF, EDL40 and PCDF Core 0.28.0 states this status without an error. It means that the signature
 * holds while what the record shows is not what was signed, and a reader needs to be told that.
 */
const differsFromSigned: IError = {
    level: ErrorLevel.high, code: 'InvalidMeasurement',
    message: { en: 'The displayed value, time, unit or meter differs from the signed data!',
        de: 'Der angezeigte Wert, Zeitpunkt, Zähler oder die Einheit weicht von den signierten Daten ab!' }
};

/**
 * Every error and warning of a verified session and of its record. Equal notices of several
 * readings are returned once, with the timestamps of all of them. Errors come first.
 */
export function sessionNotices(session: IChargingSession): readonly SessionNotice[] {
    const found = new Map<string, SessionNotice & { readings: string[] }>();
    function add(level: SessionNotice['level'], scope: SessionNotice['scope'],
                 entries: readonly (IError | IWarning)[] | undefined, reading?: string): void {
        for (const { message, code, details } of entries ?? []) {
            const key = JSON.stringify([level, scope, code, details, message]);
            let notice = found.get(key);
            if (notice === undefined) {
                notice = { level, scope, message, readings: [],
                    ...(code !== undefined ? { code } : {}), ...(details !== undefined ? { details } : {}) };
                found.set(key, notice);
            }
            if (reading !== undefined && !notice.readings.includes(reading)) notice.readings.push(reading);
        }
    }
    function both(scope: SessionNotice['scope'],
                  source: { errors?: IError[] | undefined; warnings?: IWarning[] | undefined } | undefined, reading?: string): void {
        add('error', scope, source?.errors, reading);
        add('warning', scope, source?.warnings, reading);
    }
    // The record is attached by Core once it was verified; a session on its own has none.
    both('record', session.ctr);
    both('session', session.verificationResult);
    for (const series of session.measurements ?? []) {
        both('series', series.verificationResult);
        for (const value of series.values) {
            both('reading', value, value.timestamp);
            both('reading', value.result, value.timestamp);
            if (value.result?.status === VerificationResult.InvalidMeasurement && !value.errors?.length && !value.result.errors?.length)
                add('error', 'reading', [differsFromSigned], value.timestamp);
        }
    }
    const notices = [...found.values()];
    return [...notices.filter(notice => notice.level === 'error'), ...notices.filter(notice => notice.level === 'warning')];
}

const shownNotices = 50;
const shownReadings = 5;

/**
 * Renders the notices of a session, or returns `undefined` when there are none. A warning is marked
 * as a notice and not as a failure: the session may well be valid, and its result is shown elsewhere.
 */
export function renderSessionNotices(session: IChargingSession, doc: Document,
                                     options: VerificationTextOptions = {}): HTMLElement | undefined {
    const notices = sessionNotices(session);
    if (notices.length === 0) return undefined;
    const { t } = verificationTexts('sessionNotices', options);
    const root = doc.createElement('section');
    root.className = 'sessionNotices';
    for (const [level, title] of [
        ['error', t('errors', 'Errors', 'Fehler')],
        ['warning', t('warnings', 'Notes', 'Hinweise')]
    ] as const) {
        const entries = notices.filter(notice => notice.level === level);
        if (entries.length === 0) continue;
        root.appendChild(doc.createElement('h5')).textContent = title;
        const list = root.appendChild(doc.createElement('ul'));
        list.setAttribute('data-level', level);
        for (const notice of entries.slice(0, shownNotices)) {
            const row = list.appendChild(doc.createElement('li'));
            row.setAttribute('data-scope', notice.scope);
            if (notice.code !== undefined) row.setAttribute('data-code', notice.code);
            const scope = notice.scope === 'record' ? t('record', 'Whole file', 'Gesamte Datei') + ': ' : '';
            row.textContent = scope + (resolveI18NString(notice.message, options.language) ?? notice.code ??
                t('unknown', 'No description available', 'Keine Beschreibung verfügbar'));
            if (notice.details !== undefined && notice.details !== '')
                row.appendChild(doc.createElement('code')).textContent = ' ' + notice.details;
            if (notice.readings.length > 0) {
                const more = notice.readings.length - shownReadings;
                row.appendChild(doc.createElement('small')).textContent = ' ' + t('readings', 'Readings', 'Messwerte') + ': ' +
                    notice.readings.slice(0, shownReadings).join(', ') + (more > 0 ? ' … +' + String(more) : '');
            }
        }
        if (entries.length > shownNotices) root.appendChild(doc.createElement('p')).textContent =
            t('more', 'Further entries not shown', 'Weitere Einträge nicht angezeigt') + ': ' + String(entries.length - shownNotices);
    }
    return root;
}
