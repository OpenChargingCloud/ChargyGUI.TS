import { expect, test } from 'vitest';
import { DOMImplementation } from '@oozcitak/dom';
import { HistoricalSessionPanel, type HistoricalSessionCheck } from '../src/historicalSessionPanel.js';

test.each(['invalid-signature', 'unsupported'] as const)('displays historical %s distinctly', async status => {
    const doc = new DOMImplementation().createHTMLDocument('history') as unknown as Document;
    const root = doc.createElement('section');
    const result: HistoricalSessionCheck = {
        evidence: { bindings: [], versions: [], checkedAt: 0, timeBasis: 'signed-measurement-timestamps',
            independentTime: 'not-proven', latestVersion: 'not-proven' },
        readings: { status: 'failed', signaturesValid: false, signatureCount: 0, measurementCount: 0,
            timeBasis: 'signed-measurement-timestamps', checks: [{
                status, signaturesValid: false, signatureCount: 0, measurementCount: 0, association: 'historical-attestation',
                historicalAssociation: 'not-proven', readingPhase: 'partial', detail: status,
                binding: { evseId: '', chargingStationId: '', meterId: '', meterSerialNumber: '',
                    key: {id:'', idScheme:'', canonicalId:'', value:'', encodings:[], algorithm:''},
                    evidence: {verifiedAt:0,validUntil:1,association:'historical-attestation',roamingNetworkId:'',
                        roamingNetworkOperatorId:'',commitId:'',revision:1,treeRoot:'',keyStatementDigest:''} }
            }] }
    };
    await new HistoricalSessionPanel(root, {check: () => Promise.resolve(result), save: () => Promise.resolve(),
        showReading: () => undefined}, key => key, 'en').check('policy');
    const body = root.getElementsByTagName('div')[0];
    const row = body?.getElementsByTagName('p')[0];
    const state = status === 'invalid-signature' ? 'invalid' : 'warning';
    expect(body?.getAttribute('data-state')).toBe(state);
    expect(row?.getAttribute('data-state')).toBe(state);
    expect(row?.textContent).toBe(status === 'invalid-signature' ? '❌ poiMeterSignatureFailed' : '⏳ documentSignaturesNotVerifiedLabel');
    expect(body?.textContent).toContain('poiHistoryInclusionMissing');
});
