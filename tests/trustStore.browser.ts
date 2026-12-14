import { expect, it, vi } from 'vitest';
import { TrustAnchor, parseJSONObject, prettyJSON } from '@open-charging-cloud/wwcp-poi';
import { TrustStore, trustAnchorStorageId } from '../src/trustStore.js';
import { keyStatementURL } from '../src/trustAnchorData.js';
import { POITrustService } from '../src/poiTrustContext.js';
import { MemoryPOIObservedHistory } from '../src/poiObservedHistory.js';
import { MemoryWitnessPolicy } from '../src/poiWitnessTrust.js';

const a = 'a'.repeat(64), b = 'b'.repeat(64), other = 'c'.repeat(64);
const anchor = TrustAnchor.fromJSON({
    '@context': 'https://open.charging.cloud/contexts/wwcp/roamingNetwork/trustAnchor/v2',
    '@id': 'RN-LOCAL', name: { en: 'Local' }, urls: ['https://poi.example/RNs/RN-LOCAL'],
    keys: [[a], [b]], minConsensus: 1
});
const id = trustAnchorStorageId(anchor);
const first = new TrustStore(), second = new TrustStore();

it('serializes competing imports and manual trust updates across IndexedDB connections', async () => {
    await first.deleteAnchor(id);
    await expect(first.importAnchor(anchor, 'cancelled', undefined, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(await first.hasAnchor(anchor)).toBe(false);
    const imports = await Promise.all([first, second].map(store => store.importAnchor(anchor, anchor.toQRCode())));
    expect(imports.sort()).toEqual(['exists', 'imported']);
    await Promise.all([first.setKeyTrust(id, a, true), second.setKeyTrust(id, b, true)]);
    await expect(second.setKeyTrust(id, other, true)).rejects.toThrow(/not part/);
    expect((await first.getAnchor(anchor))?.trustedKeys?.map(k => k.id).sort()).toEqual([a, b]);
    await first.setKeyTrust(id, a, false);
    expect((await second.getAnchor(anchor))?.trustedKeys?.map(k => k.id)).toEqual([b]);
    await second.deleteAnchor(id);
    expect(await first.hasAnchor(anchor)).toBe(false);
});

it('commits only one reviewed transition and rolls back stale or rejected key changes', async () => {
    await first.importAnchor(anchor, anchor.toQRCode());
    const snapshot = await first.trustSnapshot(id);
    const record = snapshot.record;
    if (!record) throw new Error('Missing test anchor');
    const append = (store: TrustStore, text: string, validate = (): void => {
        expect(snapshot.deleted.has(other)).toBe(false);
    }): Promise<void> => store.appendTrustTransition(record, snapshot.deleted, text, new Date().toISOString(), validate);
    await expect(append(first, 'rejected', () => { throw new Error('invalid rotation'); })).rejects.toThrow('invalid rotation');
    await second.deleteBundledKey(other);
    await expect(append(first, 'stale')).rejects.toThrow(/trust changed/);
    await second.restoreBundledKey(other);
    expect(await first.getAnchor(anchor)).toEqual(record);
    const results = await Promise.allSettled([append(first, 'one'), append(second, 'two')]);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await second.getAnchor(anchor))?.transitions?.map(t => t.text))
        .toEqual([results[0].status === 'fulfilled' ? 'one' : 'two']);
    await first.deleteAnchor(id);
    await expect(append(second, 'removed')).rejects.toThrow();
    expect(await first.getAnchor(anchor)).toBeUndefined();
});

it('revalidates a signed rotation in the write transaction and after reopening', async () => {
    const url = new URL('./fixtures/transition.json', import.meta.url);
    const { anchor: qr, operator, policy, now, targetAnchor } = parseJSONObject(await (await fetch(url)).text());
    if (typeof qr !== 'string' || typeof targetAnchor !== 'string' || typeof now !== 'string' || !operator || !policy)
        throw new Error('Invalid transition vector');
    const source = TrustAnchor.parse(qr);
    const policyId = trustAnchorStorageId(source);
    const text = prettyJSON(policy);
    const service = new POITrustService(first, [], () => Date.parse(now), new MemoryPOIObservedHistory(), new MemoryWitnessPolicy());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    try {
        await first.importAnchor(source, qr, { text: prettyJSON(operator), origin: 'embedded',
            downloadedAt: now, sourceURL: keyStatementURL(source.urls[0] ?? '') });
        for (const key of source.keys) await first.setKeyTrust(policyId, key, true);
        const preview = await service.previewTrustTransition(policyId, text);
        expect(preview.consistency.accepted).toBe(true);
        const append = (candidate: string): Promise<void> =>
            second.appendTrustTransition(preview.record, preview.deleted, candidate, preview.acceptedAt,
                (record, deleted) => { service.validateTransitionAppend(record, deleted, candidate, preview.acceptedAt); });
        await expect(append(prettyJSON({ ...parseJSONObject(text), signatures: [] }))).rejects.toThrow();
        await append(text);
        await expect(append(text)).rejects.toThrow(/trust changed/);
        const reopened = new POITrustService(new TrustStore(), [], () => Date.parse(now));
        expect((await reopened.resolveHistorical(policyId)).effectivePolicyId).toBe(trustAnchorStorageId(TrustAnchor.parse(targetAnchor)));
    } finally {
        vi.useRealTimers();
        await first.deleteAnchor(policyId);
    }
}, 15000);
