import { describe, expect, test } from 'vitest';
import { DOMImplementation } from '@oozcitak/dom';
import type { SessionPriceVerification } from '@open-charging-cloud/wwcp-poi';
import type { IBoundOCMFResult } from '@open-charging-cloud/chargy-core';
import { SessionPricePanel, type SessionPriceCheck } from '../src/sessionPricePanel.js';

// The price of an expired offer: signatures verify, but no price applies at
// the charging start, and WWCP/POI 0.8 rates the agreement invalid.
function expiredOffer(agreement: SessionPriceVerification['agreement']): SessionPriceCheck {
    return {
        price: {
            checkpointPolicy: { required: false, requiredWitnesses: 0, satisfied: true },
            reasonCodes: [],
            station: {} as SessionPriceVerification['station'],
            signatures: 'valid',
            applicability: 'missing',
            agreement,
            publication: 'missing',
            publicationBeforeStart: 'not-proven',
            customerConsent: 'not-proven',
            latestOrSoleOffer: 'not-proven',
            chainGaps: false,
            checkedAt: 1700000000000,
            checkpointIds: [],
            witnessedBy: [],
            diagnostics: []
        },
        start: {
            status: 'verified',
            signaturesValid: true,
            signatureCount: 1,
            measurementCount: 1,
            association: 'historical-attestation',
            historicalAssociation: 'rno-attested-at-reading-times',
            readingPhase: 'start-only',
            binding: {} as IBoundOCMFResult['binding'],
            detail: 'start'
        },
        rates: { status: 'unsupported', detail: 'rates' },
        document: { origin: 'embedded', sourceURL: 'embedded', receivedAt: '2026-06-01T10:00:00Z', text: '{}' }
    };
}

// @oozcitak/dom has no `dataset`; the panel writes its states through it.
function testDocument(): Document {
    const doc = new DOMImplementation().createHTMLDocument('prices') as unknown as Document;
    const createElement = doc.createElement.bind(doc);
    const attribute = (property: string): string => 'data-' + property.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    Object.defineProperty(doc, 'createElement', {
        configurable: true,
        value: (tag: string): HTMLElement => {
            const element = createElement(tag);
            Object.defineProperty(element, 'dataset', {
                configurable: true,
                value: new Proxy<Record<string, string | undefined>>({}, {
                    get: (_target, property: string) => element.getAttribute(attribute(property)) ?? undefined,
                    set: (_target, property: string, value: string) => { element.setAttribute(attribute(property), value); return true; }
                })
            });
            return element;
        }
    });
    return doc;
}

async function render(checked: SessionPriceCheck): Promise<HTMLElement | undefined> {
    const doc = testDocument();
    const root = doc.createElement('section');
    await new SessionPricePanel(root, {
        hasEvidence: true,
        check: () => Promise.resolve(checked),
        load: () => Promise.resolve(checked)
    }, key => key, 'en').open('policy');
    return root.getElementsByTagName('div')[0];
}

function rows(body: HTMLElement | undefined): string[] {
    return Array.from(body?.getElementsByTagName('p') ?? []).map(row => row.textContent);
}

describe('SessionPricePanel agreement', () => {

    test('shows why an invalid agreement makes the price invalid', async () => {
        const body = await render(expiredOffer('invalid'));
        expect(body?.getAttribute('data-state')).toBe('invalid');
        expect(rows(body)).toContain('❌ poiPriceAgreementInvalid');
    });

    test.each(['valid', 'missing'] as const)('adds no agreement line for a %s agreement', async agreement => {
        const body = await render(expiredOffer(agreement));
        expect(body?.getAttribute('data-state')).toBe('warning');
        expect(rows(body).filter(row => row.includes('poiPriceAgreement'))).toEqual([]);
    });

});
