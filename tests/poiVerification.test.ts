import { describe, expect, test } from 'vitest';
import { DOMImplementation } from '@oozcitak/dom';
import type { SessionPriceVerification } from '@open-charging-cloud/wwcp-poi';
import { assertHistoricalTime, canPinPrice, POIIncompleteError, snapshotCheckpoints, verificationFailure } from '../src/poiVerification.js';
import { renderCheckpointPolicy, renderPOIFailure } from '../src/poiVerificationView.js';

function body(): HTMLElement {
    const doc = new DOMImplementation().createHTMLDocument('POI') as unknown as Document;
    return doc.createElement('section');
}

describe('historical authorization and checkpoint decisions', () => {
    test('authorization includes the start but excludes the deadline and backwards time', () => {
        for (const instant of [100, 60099]) expect(() => { assertHistoricalTime(100, 60100, instant); }).not.toThrow();
        for (const instant of [99, 60100, 60101, NaN])
            expect(() => { assertHistoricalTime(100, 60100, instant); }).toThrow(POIIncompleteError);
    });

    test('policy is isolated and invalid thresholds are refused', () => {
        const input = { requiredWitnesses: 1 };
        const frozen = snapshotCheckpoints(input);
        input.requiredWitnesses = 0;
        expect(frozen.requiredWitnesses).toBe(1);
        for (const value of [-1, 0.5, Infinity, NaN])
            expect(() => snapshotCheckpoints({ requiredWitnesses: value })).toThrow();
    });

    test.each(['missing', 'incomplete', 'invalid', 'valid'] as const)('pinning with %s publication', publication => {
        const price = {
            signatures: 'valid', applicability: 'bound', agreement: 'valid', publication,
            selected: {}, publicationBeforeStart: 'not-proven', customerConsent: 'not-proven', chainGaps: false
        } as SessionPriceVerification;
        for (const required of [true, false]) {
            const satisfied = publication === 'valid' || (!required && publication === 'missing');
            const report = { ...price, checkpointPolicy: { required, requiredWitnesses: required ? 1 : 0, satisfied } };
            expect(canPinPrice(report)).toBe(required ? publication === 'valid' : publication !== 'invalid');
            expect(canPinPrice({ ...report, chainGaps: true })).toBe(false);
            expect(canPinPrice({ ...report, publicationBeforeStart: 'invalid' })).toBe(false);
            expect(canPinPrice({ ...report, customerConsent: 'invalid' })).toBe(false);
            expect(canPinPrice({ ...report, signatures: 'missing' })).toBe(false);
        }
    });

    test('count distinct checkpoint witnesses separately from receipt organizations', () => {
        const root = body();
        renderCheckpointPolicy(root, { required: true, requiredWitnesses: 2, satisfied: false }, ['a', 'a'], 'de');
        expect(root.textContent).toContain('Checkpoint-Zeugen 1');
        expect(root.textContent).toContain('erforderlich 2');
        expect(root.firstElementChild?.getAttribute('data-state')).toBe('invalid');
    });

    test.each(['de-DE', 'en'])('keeps diagnostic codes visible and treats error messages as text (%s)', language => {
        const root = body();
        renderPOIFailure(root, { ok: false, reasonCode: 'INVALID_JSON', error: '<img src=x>' }, undefined, undefined, language);
        expect(root.getAttribute('data-state')).toBe('invalid');
        expect(root.textContent).toContain(language === 'en' ? 'Verification failed' : 'Prüfung fehlgeschlagen');
        expect(root.getElementsByTagName('summary').item(0)?.textContent).toContain('INVALID_JSON');
        expect(root.getElementsByTagName('img').length).toBe(0);
        expect(root.textContent).toContain('<img src=x>');
        expect(verificationFailure({ code: 'DECODE', message: 'bad input' }).detail).toContain('DECODE');
        expect(verificationFailure({ name: 'AbortError' }).incomplete).toBe(true);
        const status = { status: 'InvalidSessionFormat', message: { de: 'Formatfehler', en: 'Bad format' } };
        expect(verificationFailure(status, language).detail).toBe('InvalidSessionFormat · ' +
            (language === 'en' ? 'Bad format' : 'Formatfehler'));
    });

    test('incomplete verification remains distinct from an invalid proof', () => {
        const root = body();
        const error = new POIIncompleteError('VERIFICATION_TIMEOUT', 'limit exceeded');
        renderPOIFailure(root, error, 'poiPriceFailed', key => key, 'en');
        expect(root.getAttribute('data-state')).toBe('warning');
        expect(root.textContent).toContain('Verification incomplete');
        expect(root.textContent).toContain('VERIFICATION_TIMEOUT');
        expect(verificationFailure(new Error('bad proof')).incomplete).toBe(false);
    });
});
