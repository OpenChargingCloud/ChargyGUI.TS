import { describe, expect, test } from 'vitest';
import { DOMImplementation } from '@oozcitak/dom';
import { HistoricalSessionPanel, type HistoricalSessionCheck } from '../src/historicalSessionPanel.js';

const sampleFingerprint = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function makeBinding(): HistoricalSessionCheck['evidence']['bindings'][number] {
    return {
        evseId: 'DE*POI*E1*1',
        chargingStationId: 'CS-1',
        meterId: 'M-1',
        meterSerialNumber: 'SN-1',
        meterSource: 'evse-meter',
        signatureMethods: ['ECDSA-secp256r1'],
        certificateTrust: 'none',
        key: { id: sampleFingerprint, idScheme: 'sha256-spki', canonicalId: sampleFingerprint, value: '04aa', encodings: [], algorithm: 'ECDSA-secp256r1', sourceFormat: 'spki-der', certificateChain: [], certificateThumbprints: [] },
        evidence: {
            verifiedAt: 1700000000000,
            validUntil: 1800000000000,
            measurementTimes: [1700000000000],
            association: 'historical-attestation',
            historicalStatementDigest: 'hs-1',
            attestationValidUntil: 1800000000000,
            roamingNetworkId: 'RN-1',
            roamingNetworkOperatorId: 'RNO-1',
            commitId: 'commit-1',
            revision: 1,
            treeRoot: 'root-1',
            keyStatementDigest: 'ks-1'
        }
    };
}

function optionalCheckpoint() {
    return { checkpointPolicy: { required: false, requiredWitnesses: 0, satisfied: true } };
}

describe('HistoricalSessionPanel verification states and DOM isolation', () => {

    test.each(['invalid-signature', 'unsupported'] as const)('displays historical %s distinctly', async status => {
        const doc = new DOMImplementation().createHTMLDocument('history') as unknown as Document;
        const root = doc.createElement('section');
        const result: HistoricalSessionCheck = {
            evidence: {
                ...optionalCheckpoint(),
                bindings: [makeBinding()],
                versions: [],
                checkedAt: 1700000000000,
                timeBasis: 'signed-measurement-timestamps',
                independentTime: 'not-proven',
                latestVersion: 'not-proven'
            },
            readings: {
                status: 'failed',
                signaturesValid: false,
                signatureCount: 0,
                measurementCount: 0,
                timeBasis: 'signed-measurement-timestamps',
                checks: [{
                    status,
                    signaturesValid: false,
                    signatureCount: 0,
                    measurementCount: 0,
                    association: 'historical-attestation',
                    historicalAssociation: 'not-proven',
                    readingPhase: 'partial',
                    detail: status,
                    binding: makeBinding()
                }]
            }
        };
        await new HistoricalSessionPanel(root, {
            check: () => Promise.resolve(result),
            save: () => Promise.resolve(),
            showReading: () => undefined
        }, key => key, 'en').check('policy');
        const body = root.getElementsByTagName('div')[0];
        const row = body?.getElementsByTagName('p')[0];
        const state = status === 'invalid-signature' ? 'invalid' : 'warning';
        expect(body?.getAttribute('data-state')).toBe(state);
        expect(row?.getAttribute('data-state')).toBe(state);
        expect(row?.textContent).toBe(status === 'invalid-signature' ? '❌ poiMeterSignatureFailed' : '⏳ documentSignaturesNotVerifiedLabel');
        expect(body?.textContent).toContain('poiHistoryInclusionMissing');
        // Ensures renderSecurityFingerprint uses root.ownerDocument rather than global document
        expect(root.getElementsByTagName('svg')).toHaveLength(1);
    });

    test.each(['identity-conflict', 'record-conflict'] as const)('keeps %s distinct from an unverified signature', async status => {
        const doc = new DOMImplementation().createHTMLDocument('history') as unknown as Document;
        const root = doc.createElement('section');
        const result: HistoricalSessionCheck = {
            evidence: {
                ...optionalCheckpoint(),
                bindings: [],
                versions: [],
                checkedAt: 1700000000000,
                timeBasis: 'signed-measurement-timestamps',
                independentTime: 'not-proven',
                latestVersion: 'not-proven'
            },
            readings: {
                status: 'failed',
                signaturesValid: false,
                signatureCount: 0,
                measurementCount: 0,
                timeBasis: 'signed-measurement-timestamps',
                checks: [{
                    status,
                    signaturesValid: false,
                    signatureCount: 0,
                    measurementCount: 0,
                    association: 'historical-attestation',
                    historicalAssociation: 'not-proven',
                    readingPhase: 'partial',
                    detail: status,
                    binding: makeBinding()
                }]
            }
        };
        await new HistoricalSessionPanel(root, {
            check: () => Promise.resolve(result),
            save: () => Promise.resolve(),
            showReading: () => undefined
        }, key => key, 'en').check('policy');
        const body = root.getElementsByTagName('div')[0];
        const firstRow = body?.getElementsByTagName('p')[0];
        expect(body?.getAttribute('data-state')).toBe('invalid');
        expect(firstRow?.getAttribute('data-state')).toBe('warning');
        expect(firstRow?.textContent).toContain('documentSignaturesNotVerifiedLabel');
        expect(body?.textContent).toContain(status === 'identity-conflict' ? 'poiMeterIdentityConflict' : 'poiMeterRecordConflict');
        expect(body?.textContent).not.toContain('poiMeterSignatureFailed');
    });

    test('renders valid state when signatures, association and checkpoint inclusion succeed', async () => {
        const doc = new DOMImplementation().createHTMLDocument('history') as unknown as Document;
        const root = doc.createElement('section');
        const result: HistoricalSessionCheck = {
            evidence: {
                ...optionalCheckpoint(),
                bindings: [makeBinding()],
                versions: [{ commitId: 'commit-1', checkpointId: 'cp-1', publication: 'witnessed-checkpoint', witnessedBy: ['w1'] }],
                checkedAt: 1700000000000,
                timeBasis: 'signed-measurement-timestamps',
                independentTime: 'not-proven',
                latestVersion: 'not-proven'
            },
            readings: {
                status: 'verified',
                signaturesValid: true,
                signatureCount: 2,
                measurementCount: 2,
                timeBasis: 'signed-measurement-timestamps',
                checks: [{
                    status: 'verified',
                    signaturesValid: true,
                    signatureCount: 2,
                    measurementCount: 2,
                    association: 'historical-attestation',
                    historicalAssociation: 'rno-attested-at-reading-times',
                    readingPhase: 'complete',
                    detail: 'verified',
                    binding: makeBinding()
                }]
            }
        };
        await new HistoricalSessionPanel(root, {
            check: () => Promise.resolve(result),
            save: () => Promise.resolve(),
            showReading: () => undefined
        }, key => key, 'en').check('policy');
        const body = root.getElementsByTagName('div')[0];
        expect(body?.getAttribute('data-state')).toBe('valid');
        expect(body?.textContent).toContain('✅ poiHistorySignaturesValid');
        expect(body?.textContent).toContain('✅ poiHistoryAssociationValid');
        expect(body?.textContent).toContain('✅ poiHistoryInclusionValid');
        expect(body?.textContent).toContain('✅ poiHistoryWitnessed');
        expect(body?.textContent).toContain('poiMeterSource: poiMeterSourceEVSEMeter');
        expect(body?.textContent).toContain('poiMeterCertificateTrust: poiMeterCertificateTrustNone');
    });

});
