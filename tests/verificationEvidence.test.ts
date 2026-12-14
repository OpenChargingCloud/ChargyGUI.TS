import { describe, expect, test } from 'vitest';
import { captureVerificationInputs, checkedArchiveCopy, supportsVerificationEvidence, VerificationReview } from '../src/verificationEvidence.js';
import { reportValueAt } from '../src/verificationReviewView.js';
import { EvidenceArchiveStore } from '../src/evidenceArchiveStore.js';

describe('Verification evidence', () => {
    test('captures only the selected bytes, before expansion and without exposing paths', () => {
        const input = new Uint8Array([0, 1, 2, 255]);
        const files = captureVerificationInputs([
            { name: 'C:\\private\\session.zip', type: 'application/zip', data: input.subarray(1, 3) },
            { name: '/tmp/session.zip', data: input.buffer }
        ]);
        input.fill(3);
        expect(files).toEqual([
            { name: 'session.zip', type: 'application/zip', data: new Uint8Array([1, 2]) },
            { name: 'session.zip', data: new Uint8Array([0, 1, 2, 255]) }
        ]);
    });

    test('rejects incomplete input sets before verification', () => {
        expect(() => captureVerificationInputs([])).toThrow(/count/);
        expect(() => captureVerificationInputs([{ name: 'missing' }])).toThrow(/original/);
        expect(() => captureVerificationInputs([{ name: 'dir/', data: new Uint8Array([1]) }])).toThrow(/filename/);
        expect(() => captureVerificationInputs(Array.from({ length: 1001 }, () => ({ name: 'x' })))).toThrow(/count/);
    });

    test('keeps archive bytes independent and rejects empty archives before persistence', async () => {
        const original = new Uint8Array([42]);
        const copy = checkedArchiveCopy(original);
        original.fill(0);
        expect(copy[0]).toBe(42);
        for (const kind of ['vep', 'vepl'] as const)
            await expect(new EvidenceArchiveStore().save(kind, new Uint8Array())).rejects.toThrow(/size/);
    });

    test('requires report support and rejects an empty report', () => {
        expect(supportsVerificationEvidence()).toBe(true);
        expect(() => VerificationReview.openReport('{}')).toThrow();
    });

    test('resolves escaped JSON Pointer tokens without inherited properties or array aliases', () => {
        const report = { 'a/b': { '~key': [null, 'value'] } };
        expect(reportValueAt(report, '')).toBe(report);
        expect(reportValueAt(report, '/a~1b/~0key/0')).toBeNull();
        expect(reportValueAt(report, '/a~1b/~0key/1')).toBe('value');
        for (const path of ['#/', '/~2', '/__proto__', '/constructor', '/a~1b/~0key/01', '/a~1b/~0key/length'])
            expect(() => reportValueAt(report, path)).toThrow();
    });
});
