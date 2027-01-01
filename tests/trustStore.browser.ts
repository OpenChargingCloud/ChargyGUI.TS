import { expect, it, vi } from 'vitest';
import { TrustAnchor, parseJSONObject, prettyJSON } from '@open-charging-cloud/wwcp-poi';
import { TrustStore, trustAnchorStorageId, trustDatabaseName } from '../src/trustStore.js';
import { POIWitnessTrustStore, witnessTrustDatabase } from '../src/poiWitnessTrust.js';
import { StationProofPanel } from '../src/stationProofPanel.js';
import { SessionPOIPanel } from '../src/sessionPOIPanel.js';
import { TrustManagement } from '../src/trustManagement.js';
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

interface StoredBy090 {
    readonly anchors: readonly { readonly id: string; readonly qrCode: string; readonly trustedKeys?: readonly unknown[] }[];
    readonly proofs: readonly { readonly id: string; readonly anchorPolicyId: string; readonly evseId: string; readonly text: string }[];
    readonly witness: readonly { readonly id: string; readonly text: string }[];
}

async function databaseEntries(name: string, store: string, write: readonly unknown[] = []): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onerror = (): void => { reject(open.error ?? new Error('open')); };
        open.onsuccess = (): void => {
            const database = open.result, transaction = database.transaction(store, 'readwrite');
            for (const entry of write) transaction.objectStore(store).put(entry);
            const all = transaction.objectStore(store).getAll();
            transaction.oncomplete = (): void => { database.close(); resolve(all.result as unknown[]); };
            transaction.onabort = (): void => { database.close(); reject(transaction.error ?? new Error('abort')); };
        };
    });
}

const localize = (key: string): string => key;

/** What the published 0.9.0 wrote, read by this version with WWCP/POI 0.10, which refuses some of it. */
it('keeps the usable entries 0.9.0 saved, names the refused ones and deletes them only on request', async () => {
    const saved = await (await fetch(new URL('./fixtures/stored-by-gui-0.9.0.json', import.meta.url))).json() as StoredBy090;
    const store = new TrustStore();
    await store.deletedBundledKeyIds();
    await databaseEntries(trustDatabaseName, 'trustAnchors', saved.anchors);
    await databaseEntries(trustDatabaseName, 'poiStationProofs', saved.proofs);

    const good = saved.anchors.find(item => {
        try { TrustAnchor.parse(item.qrCode); return true; } catch { return false; }
    });
    if (good === undefined) throw new Error('Expected one usable anchor');
    const refused = saved.anchors.filter(item => item !== good).map(item => item.id).sort();
    expect(refused).toHaveLength(3);

    const snapshot = await store.listTrustSnapshot();
    expect(snapshot.records.map(item => item.id)).toEqual([good.id]);
    expect(snapshot.rejected.map(item => item.id).sort()).toEqual(refused);
    expect(snapshot.rejected.map(item => item.reason).join()).toMatch(/must not name user information/);
    expect((await store.listAnchors()).map(item => item.id)).toEqual([good.id]);
    // A refused anchor whose key the user once trusted authorizes nothing, whoever asks for it.
    const trusted = saved.anchors.find(item => (item.trustedKeys?.length ?? 0) > 0);
    if (trusted === undefined) throw new Error('Expected a refused anchor with a trusted key');
    expect(refused).toContain(trusted.id);
    await expect(store.trustSnapshot(trusted.id)).rejects.toThrow(/must not name user information/);
    const service = new POITrustService(store, [], () => Date.now(), new MemoryPOIObservedHistory(), new MemoryWitnessPolicy());
    await expect(service.resolve(trusted.id)).rejects.toThrow();
    // Reading changed nothing.
    expect(await databaseEntries(trustDatabaseName, 'trustAnchors')).toEqual(expect.arrayContaining([...saved.anchors]));

    const proofs = await store.stationProofSnapshot(good.id);
    expect(proofs.records.map(item => item.text)).toEqual(['{"proof":"good"}']);
    expect(proofs.rejected).toHaveLength(1);
    expect(await store.listStationProofs(good.id)).toEqual(proofs.records);
    expect((await store.stationProofSnapshot(good.id, 1)).records).toEqual([]);

    const root = document.body.appendChild(document.createElement('div'));
    const view = new TrustManagement(root, store, [], localize, () => 'de');
    const entry = (label: string): HTMLButtonElement => {
        const button = [...root.querySelectorAll('button')].find(item => item.textContent === label);
        if (button === undefined) throw new Error('Missing button ' + label);
        return button;
    };
    try {
        for (const page of ['trustRoamingNetworksTitle', 'trustAnchorsTitle']) {
            view.open();
            entry(page).click();
            await vi.waitFor(() => { expect(root.querySelectorAll('[data-rejected-id]')).toHaveLength(3); });
            expect(root.textContent).not.toContain('trustStorageError');
            expect(root.textContent).toContain('RN-GOOD');
            expect(root.textContent).toContain('Er begründet kein Vertrauen');
        }
        root.querySelector<HTMLButtonElement>(`[data-rejected-id="${trusted.id}"] [data-action=delete-rejected]`)?.click();
        await vi.waitFor(() => { expect(root.querySelectorAll('[data-rejected-id]')).toHaveLength(2); });
        // Its proofs went with it, those of the others stayed.
        expect((await databaseEntries(trustDatabaseName, 'poiStationProofs')).map(item => (item as { id: string }).id).sort())
            .toEqual(saved.proofs.filter(item => item.anchorPolicyId === good.id).map(item => item.id).sort());

        const host = root.appendChild(document.createElement('div'));
        const panel = new StationProofPanel(host, store, service, good.id, localize, 'en');
        await panel.mount();
        await vi.waitFor(() => { expect(host.querySelectorAll('.poiSavedProof')).toHaveLength(1); });
        expect(host.querySelectorAll('[data-rejected-id]')).toHaveLength(1);
        host.querySelector<HTMLButtonElement>('[data-action=delete-rejected]')?.click();
        await vi.waitFor(() => { expect(host.querySelectorAll('[data-rejected-id]')).toHaveLength(0); });
        expect(host.querySelectorAll('.poiSavedProof')).toHaveLength(1);
        panel.dispose();

        const session = root.appendChild(document.createElement('div'));
        const sessionPanel = new SessionPOIPanel(session, store, [], 'DE*GEF*E1*1', undefined, localize, 'en', {}, () => undefined);
        await sessionPanel.mount();
        await vi.waitFor(() => { expect(session.querySelector('[data-rejected-anchors="2"]')).not.toBeNull(); });
        expect([...session.querySelectorAll('option')].map(item => item.value)).toEqual(['', good.id]);
        sessionPanel.dispose();

        // Deleting a network needs no readable neighbour, and removes only what was selected.
        expect(await store.deleteRoamingNetwork([good.id, 'unknown'])).toBe(1);
        expect((await store.listTrustSnapshot()).rejected).toHaveLength(2);
    } finally {
        view.hide();
        root.remove();
        for (const item of saved.anchors) await store.deleteAnchor(item.id);
    }
});

it('shows a witness policy this version refuses and returns to the bundled one on request', async () => {
    const saved = await (await fetch(new URL('./fixtures/stored-by-gui-0.9.0.json', import.meta.url))).json() as StoredBy090;
    const store = new POIWitnessTrustStore();
    await store.snapshot();
    await databaseEntries(witnessTrustDatabase, 'configuration', saved.witness);
    // Verification stays closed: a refused policy is an error and never an empty one.
    await expect(store.snapshot()).rejects.toThrow();
    expect(await store.storedText()).toBe(saved.witness[0]?.text);
    const root = document.body.appendChild(document.createElement('div'));
    const view = new TrustManagement(root, new TrustStore(), [], localize, () => 'en');
    try {
        view.open();
        [...root.querySelectorAll('button')].find(item => item.textContent === 'poiWitnessTitle')?.click();
        await vi.waitFor(() => { expect(root.querySelector('[data-rejected-id=current]')?.textContent).toContain('Invalid witness policy'); });
        root.querySelector<HTMLButtonElement>('[data-action=delete-rejected]')?.click();
        await vi.waitFor(() => { expect(root.querySelector('.poiWitnessManagement')?.textContent).toContain('poiWitnessEmpty'); });
        expect((await store.snapshot()).policy.witnesses).toEqual([]);
        expect(await store.storedText()).toBeUndefined();
    } finally {
        view.hide();
        root.remove();
        await store.discard();
    }
});
