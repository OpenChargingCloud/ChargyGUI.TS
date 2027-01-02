import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VersionObservation } from '@open-charging-cloud/wwcp-poi';
import { POIObservedHistoryStore, observedHistoryDatabase } from '../src/poiObservedHistory.js';
import type { ObservationScope } from '../src/poiObservedHistory.js';
import { renderRejectedEntry } from '../src/rejectedEntryView.js';
import { TrustManagement } from '../src/trustManagement.js';
import { TrustStore } from '../src/trustStore.js';

const scope = (name: string): ObservationScope => ({ id: 'scope-' + name, policyId: 'policy-' + name, roamingNetworkId: 'RN-' + name, operatorId: 'DE*' + name });
const good = scope('GOOD'), broken = scope('BROKEN');
const point = (position: number): VersionObservation => ({ kind: 'station', chain: 'DE*GOOD*S1', epoch: '1', position,
    digest: String(position).repeat(64), original: '{"position":' + String(position) + '}' });
const store = new POIObservedHistoryStore();
const localize = (key: string): string => key;

async function entries(change: (objects: IDBObjectStore) => void = () => undefined): Promise<Record<string, unknown>[]> {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(observedHistoryDatabase);
        open.onerror = (): void => { reject(open.error ?? new Error('open')); };
        open.onsuccess = (): void => {
            const database = open.result, transaction = database.transaction('scopes', 'readwrite'), objects = transaction.objectStore('scopes');
            change(objects);
            const all = objects.getAll();
            transaction.oncomplete = (): void => { database.close(); resolve(all.result as Record<string, unknown>[]); };
            transaction.onabort = (): void => { database.close(); reject(transaction.error ?? new Error('abort')); };
        };
    });
}

beforeEach(async () => {
    for (const item of [good, broken]) {
        const { generation } = await store.begin(item);
        expect((await store.observe(item, generation, [point(2)], 'current', Date.UTC(2027, 0, 2))).accepted).toBe(true);
    }
    // One changed field is enough: the checksum no longer matches.
    const saved = (await entries()).find(item => item['id'] === broken.id);
    await entries(objects => { objects.put({ ...saved, operatorId: 'DE*CHANGED' }); });
});
afterEach(async () => { await entries(objects => { objects.clear(); }); });

it('names a damaged history, keeps the intact ones and still refuses to check against the damaged one', async () => {
    const before = await entries();
    const { records, rejected } = await store.snapshot();
    expect(records.map(item => item.id)).toEqual([good.id]);
    expect((await store.list()).map(item => item.id)).toEqual([good.id]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ id: broken.id, subject: 'RN-BROKEN · DE*CHANGED', savedAt: '2027-01-02T00:00:00.000Z',
        reason: 'Stored version history integrity check failed' });
    // Never an empty history in place of a damaged one: that would silently give up the rollback protection.
    await expect(store.begin(broken)).rejects.toThrow(/integrity check failed/);
    await expect(store.observe(broken, 'any', [point(1)], 'current', Date.now())).rejects.toThrow(/integrity check failed/);
    expect(await entries()).toEqual(before);
});

it('resets by the saved id alone, whatever is left of the entry, and leaves the others as they were', async () => {
    const bare = { id: 'scope-BARE', updatedAt: Number.MAX_VALUE }, schema = { id: 'scope-SCHEMA', state: { version: 2 } };
    await entries(objects => { objects.put(bare); objects.put(schema); });
    const { rejected } = await store.snapshot();
    expect(rejected.map(item => item.id).sort()).toEqual(['scope-BARE', broken.id, 'scope-SCHEMA'].sort());
    const entry = rejected.find(item => item.id === bare.id);
    expect(entry).not.toHaveProperty('savedAt');
    expect(entry).not.toHaveProperty('subject');

    const reset = vi.fn();
    window.addEventListener('chargy-poi-history-reset', reset);
    try { for (const item of rejected) await store.reset(item.id); }
    finally { window.removeEventListener('chargy-poi-history-reset', reset); }
    // Running checks are told to stop.
    expect(reset).toHaveBeenCalledTimes(3);
    expect((await entries()).map(item => item['id'])).toEqual([good.id]);

    // The next check starts a new history with its own scope, not with what the damaged entry claimed.
    const fresh = await store.begin(broken);
    expect(fresh).toMatchObject({ ...broken, state: { points: [] } });

    // The intact history still protects, and its own reset keeps working.
    const { generation } = await store.begin(good);
    expect((await store.observe(good, generation, [point(1)], 'current', Date.now())).accepted).toBe(false);
    await store.reset(good.id);
    expect((await store.begin(good)).generation).not.toBe(generation);
    expect((await store.begin(good)).state.points).toEqual([]);
});

it('shows the damaged history beside the intact one and resets it only after the warning', async () => {
    const root = document.body.appendChild(document.createElement('div'));
    const view = new TrustManagement(root, new TrustStore(), [], localize, () => 'en');
    try {
        view.open();
        [...root.querySelectorAll('button')].find(item => item.textContent === 'poiObservedTitle')?.click();
        await vi.waitFor(() => { expect(root.querySelector(`[data-rejected-id="${broken.id}"]`)).not.toBeNull(); });
        expect(root.querySelector(`[data-observation-id="${good.id}"]`)).not.toBeNull();
        const card = root.querySelector(`[data-rejected-id="${broken.id}"]`);
        expect(card?.textContent).toContain('Invalid version history');
        expect(card?.textContent).toContain('RN-BROKEN · DE*CHANGED');
        expect(card?.textContent).not.toContain('old versions and contradictions');
        card?.querySelector<HTMLButtonElement>('[data-action=delete-rejected]')?.click();
        expect(card?.textContent).toContain('old versions and contradictions');
        // The first click only warns.
        expect((await store.snapshot()).rejected).toHaveLength(1);
        card?.querySelector<HTMLButtonElement>('[data-action=confirm-reset-rejected]')?.click();
        await vi.waitFor(() => { expect(root.querySelector(`[data-observation-id="${good.id}"]`)).not.toBeNull();
            expect(root.querySelector('[data-rejected-id]')).toBeNull(); });
        expect((await store.snapshot()).rejected).toEqual([]);
    } finally {
        view.hide();
        root.remove();
    }
});

it('does not call the list empty when only a damaged history is left', async () => {
    await entries(objects => { objects.delete(good.id); });
    const root = document.body.appendChild(document.createElement('div'));
    const view = new TrustManagement(root, new TrustStore(), [], localize, () => 'de');
    try {
        view.open();
        [...root.querySelectorAll('button')].find(item => item.textContent === 'poiObservedTitle')?.click();
        await vi.waitFor(() => { expect(root.textContent).toContain('Ungültige Versionshistorie'); });
        expect(root.textContent).not.toContain('poiObservedEmpty');
    } finally {
        view.hide();
        root.remove();
    }
});

it('says when a reset failed and lets the user try again', async () => {
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('storage busy')).mockResolvedValue(undefined);
    const card = renderRejectedEntry({ id: 'x', reason: 'damaged' }, document, { kind: 'versionHistory', language: 'de', onDelete });
    card.querySelector<HTMLButtonElement>('[data-action=delete-rejected]')?.click();
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = card.querySelector<HTMLButtonElement>('[data-action=confirm-reset-rejected]');
    confirm?.click();
    expect(confirm?.disabled).toBe(true);
    await vi.waitFor(() => { expect(card.textContent).toContain('Nicht zurückgesetzt: storage busy'); });
    expect(confirm?.disabled).toBe(false);
    confirm?.click();
    await vi.waitFor(() => { expect(onDelete).toHaveBeenCalledTimes(2); });
    expect(card.textContent).not.toContain('storage busy');
});
