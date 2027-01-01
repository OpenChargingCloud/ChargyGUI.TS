/// <reference types="node" />
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DOMImplementation, DOMParser } from '@oozcitak/dom';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { Chargy, IsAChargeTransparencyRecord, SessionVerificationResult,
    type IChargeTransparencyRecord, type IChargingSession, type I18NDictionary } from '@open-charging-cloud/chargy-core';
import { renderSessionNotices, sessionNotices } from '../src/sessionNotices.js';
import { renderSessionVerificationView } from '../src/sessionVerificationView.js';

/** Records signed here and verified by the installed Core, so what is shown is what Core really reports. */

const doc = new DOMImplementation().createHTMLDocument('Notices') as unknown as Document;
const i18n = JSON.parse(readFileSync(new URL('../node_modules/@open-charging-cloud/chargy-core/i18n.json', import.meta.url), 'utf8')) as I18NDictionary;

type Curve = 'P-256' | 'prime192v1';
const pairs = {
    'P-256':      { ...generateKeyPairSync('ec', { namedCurve: 'P-256' }),      SA: 'ECDSA-secp256r1-SHA256' },
    'prime192v1': { ...generateKeyPairSync('ec', { namedCurve: 'prime192v1' }), SA: 'ECDSA-secp192r1-SHA256' }
};

function signed(pg: string, readings: readonly (readonly [time: string, transaction: string, value: number])[],
                curve: Curve = 'P-256'): string {
    const payload = JSON.stringify({
        FV: '1.0', GI: 'Test', GS: 'GATEWAY-1', PG: pg, MV: 'Test', MM: 'Meter', MS: 'METER-1',
        IS: true, IL: 'VERIFIED', IF: [], IT: 'ISO14443', ID: 'USER-1',
        RD: readings.map(([time, TX, RV]) => ({
            TM: `2026-01-01T${time}:00,000+0000 S`, TX, RV, RI: '1-b:1.8.0', RU: 'kWh', EF: '', ST: 'G' }))
    });
    const { privateKey, SA } = pairs[curve];
    return `OCMF|${payload}|${JSON.stringify({ SA, SD: sign('sha256', Buffer.from(payload), privateKey).toString('hex') })}`;
}

async function verify(name: string, type: string, text: string): Promise<IChargeTransparencyRecord> {
    const result = await new Chargy(i18n, ['en']).DetectAndConvertContentFormat([{ name, type, data: new TextEncoder().encode(text) }]);
    if (!IsAChargeTransparencyRecord(result)) throw new Error('Expected a record: ' + JSON.stringify(result));
    return result;
}

const file = async (documents: readonly string[], curve: Curve = 'P-256'): Promise<IChargeTransparencyRecord> => {
    const key = pairs[curve].publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
    return verify('record.xml', 'application/xml', `<values>${documents.map(document =>
        `<value><signedData format="OCMF" encoding="plain">${document}</signedData><publicKey encoding="plain">${key}</publicKey></value>`
    ).join('')}</values>`);
};

const sessions = (record: IChargeTransparencyRecord): readonly IChargingSession[] => record.chargingSessions ?? [];
const only = (record: IChargeTransparencyRecord): IChargingSession => {
    const session = sessions(record)[0];
    if (session === undefined) throw new Error('Expected a session');
    return session;
};
const dimension = (view: HTMLElement, name: string): string | null | undefined =>
    Array.from(view.getElementsByTagName('dd')).find(item => item.getAttribute('data-dimension') === name)?.textContent;
const rows = (view: HTMLElement): Element[] => Array.from(view.getElementsByTagName('li'));

const first = signed('T1', [['10:00', 'B', 10], ['11:00', 'E', 20]]);
const second = signed('T2', [['12:00', 'B', 50], ['13:00', 'E', 55]]);

beforeAll(() => { vi.stubGlobal('DOMParser', DOMParser); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('what Core 0.28 reports about a record', () => {

    test('shows each session of one OCMF file with its own readings and its own result', async () => {
        const broken = second.replace('"RV":55', '"RV":56');
        const shown = sessions(await file([first, broken]));
        expect(shown.map(session => session.measurements?.[0]?.values.map(value => value.value.toString())))
            .toEqual([['10', '20'], ['50', '56']]);
        expect(shown.map(session => session.verificationResult?.status))
            .toEqual([SessionVerificationResult.ValidSignature, SessionVerificationResult.InvalidSignature]);
        const views = shown.map(session => renderSessionVerificationView(session, doc, { language: 'en' }));
        expect(views.map(view => dimension(view, 'signature'))).toEqual(['Valid', 'Invalid']);
        expect(views.map(view => dimension(view, 'validReadings'))).toEqual(['2', '0']);
        // The failure of one session is not repeated at the other.
        expect(views[0]?.getElementsByTagName('li')).toHaveLength(0);
    });

    test.each([['en', 'Whole file: Not all OCMF records could be read'], ['de-DE', 'Gesamte Datei: Nicht alle OCMF-Datensätze']])(
        'says in %s that a part of the file could not be read', async (language, text) => {
            const session = only(await file([first, 'OCMF|{"FV":"1.0"|{}']));
            expect(session.verificationResult?.status).toBe(SessionVerificationResult.ValidSignature);
            expect(sessionNotices(session)).toMatchObject([{ level: 'error', scope: 'record', code: 'OCMF_RECORDS_UNREADABLE' }]);
            const view = renderSessionVerificationView(session, doc, { language });
            expect(view.textContent).toContain(text);
            expect(rows(view)[0]?.getAttribute('data-code')).toBe('OCMF_RECORDS_UNREADABLE');
        });

    test('shows outdated cryptography as a note with its algorithm while the session stays valid', async () => {
        const session = only(await file([signed('T1', [['10:00', 'B', 10], ['11:00', 'E', 20]], 'prime192v1')], 'prime192v1'));
        expect(session.verificationResult?.status).toBe(SessionVerificationResult.ValidSignature);
        const view = renderSessionVerificationView(session, doc, { language: 'de' });
        expect(dimension(view, 'signature')).toBe('Gültig');
        const notices = Array.from(view.getElementsByTagName('ul'));
        expect(notices.map(list => list.getAttribute('data-level'))).toEqual(['warning']);
        expect(view.textContent).toContain('Hinweise');
        expect(view.textContent).not.toContain('Fehler');
        expect(rows(view)[0]?.getAttribute('data-code')).toBe('Verification_OutdatedCryptography');
        expect(rows(view)[0]?.getElementsByTagName('code').item(0)?.textContent).toMatch(/192/u);
    });

    test.each([
        ['the value', (reading: Record<string, unknown>): void => { reading['value'] = '99'; }],
        ['the time', (reading: Record<string, unknown>): void => { reading['timestamp'] = '2035-01-01T00:00:00Z'; }]
    ] as const)('names the reason when %s of an exported record was edited', async (_, edit) => {
        const record = JSON.parse(JSON.stringify(await file([first]))) as
            { chargingSessions: { measurements: { values: Record<string, unknown>[] }[] }[] };
        const reading = record.chargingSessions[0]?.measurements[0]?.values[1];
        if (reading === undefined) throw new Error('Expected a reading');
        edit(reading);
        const session = only(await verify('edited.chargy', 'application/json', JSON.stringify(record)));
        expect(session.verificationResult?.status).not.toBe(SessionVerificationResult.ValidSignature);
        const notice = sessionNotices(session).find(item => item.scope === 'reading');
        expect(notice?.level).toBe('error');
        expect(notice?.code).toBe('InvalidMeasurement');
        expect(notice?.readings).toHaveLength(1);
        expect(renderSessionVerificationView(session, doc, { language: 'en' }).textContent).toContain('differs from the signed data! Readings: ');
    });
});

describe('a reason Core states itself', () => {
    const alfen = readFileSync(new URL('./fixtures/signed-negative-scale.alfen', import.meta.url), 'utf8');

    test('is shown with its identifier, and not a second time by the GUI', async () => {
        const record = JSON.parse(JSON.stringify(await verify('record.alfen', 'text/plain', alfen))) as
            { chargingSessions: { measurements: { unit: string; values: unknown[] }[] }[] };
        const series = record.chargingSessions[0]?.measurements[0];
        if (series === undefined) throw new Error('Expected a series');
        series.unit = series.unit === 'kWh' ? 'Wh' : 'kWh';
        const session = only(await verify('edited.chargy', 'application/json', JSON.stringify(record)));
        const notices = sessionNotices(session).filter(item => item.scope === 'reading');
        expect(notices.map(item => item.code)).toEqual(['Verification_UnitDescriptorMismatch']);
        expect(renderSessionVerificationView(session, doc, { language: 'de' }).textContent).toContain('Einheitencode oder Skalierung');
    });
});

describe('the list of notices', () => {
    const session = (value: unknown): IChargingSession => value as IChargingSession;
    const message = { en: 'English', de: 'Deutsch' };

    test('is absent without notices, for the old and the new form of a result', () => {
        expect(renderSessionNotices(session({ '@id': 'S' }), doc)).toBeUndefined();
        expect(renderSessionNotices(session({ '@id': 'S', verificationResult: { warnings: [] }, measurements: [{ values: [{}] }] }), doc)).toBeUndefined();
    });

    test('names an unfinished transaction as Core does, and every scope once, errors first', () => {
        const readings = Array.from({ length: 7 }, (_, i) => ({ timestamp: 'T' + String(i), result: { errors: [{ level: 'high', message, code: 'E' }] } }));
        const notices = sessionNotices(session({
            ctr: { warnings: [{ level: 'low', message }] },
            verificationResult: { warnings: [{ level: 'medium', message, code: 'Verification_TransactionNotCompleted', details: 'START' }] },
            measurements: [{ verificationResult: { errors: [{ level: 'high', message: {} }] }, values: [...readings, ...readings] }]
        }));
        expect(notices.map(item => [item.level, item.scope, item.code, item.details, item.readings.length])).toEqual([
            ['error', 'series', undefined, undefined, 0], ['error', 'reading', 'E', undefined, 7],
            ['warning', 'record', undefined, undefined, 0],
            ['warning', 'session', 'Verification_TransactionNotCompleted', 'START', 0]
        ]);
    });

    test('limits what it shows, says so, and keeps foreign text as text', () => {
        const warnings = Array.from({ length: 60 }, (_, i) => ({ level: 'low', message: { en: '<img src=x>' + String(i) }, details: '' }));
        const readings = Array.from({ length: 7 }, (_, i) => ({ timestamp: 'T' + String(i), errors: [{ level: 'high', message: {} }] }));
        const view = renderSessionNotices(session({ verificationResult: { warnings }, measurements: [{ values: readings }] }), doc,
            { language: 'en', localize: key => key === 'sessionNotices.warnings' ? 'Hints' : key });
        if (view === undefined) throw new Error('Expected notices');
        expect(view.getElementsByTagName('img')).toHaveLength(0);
        expect(view.textContent).toContain('<img src=x>0');
        expect(view.textContent).toContain('Hints');
        expect(view.textContent).toContain('Further entries not shown: 10');
        expect(view.textContent).toContain('T0, T1, T2, T3, T4 … +2');
        expect(view.textContent).toContain('No description available');
    });
});
