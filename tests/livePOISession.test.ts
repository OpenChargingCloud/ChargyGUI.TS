import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Chargy, IsAChargeTransparencyRecord, readLiveSessionDocument } from '@open-charging-cloud/chargy-core';
import { checkLivePOISession, prepareLivePOIState, restoreObservedLive, type LivePOIState } from '../src/livePOISession.js';
import { readSessionPOIEvidence, exportSessionPOIEvidence } from '../src/sessionPOIData.js';
import { MemoryPOIObservedHistory } from '../src/poiObservedHistory.js';
import { MemoryWitnessPolicy } from '../src/poiWitnessTrust.js';
import { POITrustService } from '../src/poiTrustContext.js';
import { trustAnchorStorageId } from '../src/trustStore.js';

const original = (name: string): string => readFileSync('tests/fixtures/POILive/' + name + '.json', 'utf8');
const waiting = original('00-waiting'), start = original('01-start');
const intermediate = original('02-intermediate'), completed = original('03-completed');
const next = (text: string, previous?: LivePOIState): LivePOIState =>
    prepareLivePOIState(text, readSessionPOIEvidence(text), previous);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-01T00:16:21Z'));
});
afterEach(() => { vi.useRealTimers(); });

function fixture() {
    const initial = next(waiting);
    const bootstrap = initial.evidence[0]?.bootstrap;
    if (!bootstrap) throw new Error('Missing fixture bootstrap');
    const { anchor, document } = bootstrap;
    const id = trustAnchorStorageId(anchor);
    initial.policyId = id;
    const importedAt = new Date().toISOString();
    const record = { id, importedAt, qrCode: anchor.toQRCode(), sourceText: waiting, downloadedData: document,
        trustedKeys: anchor.keys.map(key => ({ id: key, acceptedAt: importedAt })) };
    const service = new POITrustService({ trustSnapshot: () => Promise.resolve({ record, deleted: new Set<string>() }) },
        [], Date.now, new MemoryPOIObservedHistory(), new MemoryWitnessPolicy());
    async function check(state: LivePOIState, signal = new AbortController().signal,
                         readings = readLiveSessionDocument(state.originals.at(-1) ?? '').readings) {
        const core = new Chargy({}, ['en']);
        const parsed = readings.length ? await core.DetectAndConvertContentFormat([
            { name: 'live.ocmf', data: new TextEncoder().encode(readings.join('\n')) }
        ]) : undefined;
        const session = IsAChargeTransparencyRecord(parsed) ? parsed.chargingSessions?.[0] : undefined;
        return checkLivePOISession(core, service, state, session, signal);
    }
    return { initial, service, check, id };
}

it('authenticates all four envelopes, restores the fixed price and checks the signed readings again', async () => {
    const { initial, check, id } = fixture();
    expect((await check(initial)).stage).toBe('waiting');
    const first = next(start, initial);
    expect((await check(first)).stage).toBe('start');
    expect(first.pricePinned).toBe(true);
    const middle = next(intermediate, first);
    expect((await check(middle)).stage).toBe('charging');
    const evidence = middle.evidence[0];
    if (!evidence) throw new Error('Missing price');
    const saved = exportSessionPOIEvidence(evidence);
    delete saved['liveDocuments'];
    const restored = restoreObservedLive(middle.originals, JSON.stringify(saved), id);
    expect(restored.pricePinned).toBe(false);
    expect(restored.evidence[0]?.liveDocuments).toEqual(middle.originals);
    expect((await check(restored)).stage).toBe('charging');
    expect(restored.pricePinned).toBe(true);
    const last = next(completed, restored);
    expect(await check(last)).toMatchObject({ stage: 'complete', readingCount: 3, cpo: { documents: 4 } });
    expect(last.evidence[0]?.priceEvidence).toBe(first.evidence[0]?.priceEvidence);
    delete saved['priceEvidence'];
    expect(() => restoreObservedLive(middle.originals, JSON.stringify(saved), id)).toThrow(/fixed price/);
}, 20000);

it('rejects gaps, competing evidence, swapped journals and a reset between restore and update', async () => {
    const { initial, check, id } = fixture();
    const first = next(start, initial);
    const entry = first.evidence[0];
    const different = readLiveSessionDocument(intermediate).readings.slice(1);
    expect(different).toHaveLength(first.readingCount);
    await expect(check(first, undefined, different)).rejects.toThrow(/differ from the live envelope/);
    if (!entry) throw new Error('Missing evidence');
    const saved = JSON.stringify(exportSessionPOIEvidence(entry));
    expect(() => restoreObservedLive([waiting], saved, id)).toThrow(/history/);
    expect(() => next(completed, first)).toThrow();
    expect(() => prepareLivePOIState(intermediate, [entry, entry], first)).toThrow(/competing/);
    expect(() => prepareLivePOIState(intermediate, [{ ...entry, evseId: 'DE*OTHER' }], first)).toThrow(/competing/);
    const restored = restoreObservedLive(first.originals, saved, id);
    restored.expectedHistoryGeneration = 'reset';
    await expect(check(next(intermediate, restored))).rejects.toThrow(/reset/);
    first.pricePinned = true;
    const changed = prepareLivePOIState(intermediate, [{ ...entry, priceEvidence: '{"changed":true}' }], first);
    expect(changed.priceChanged).toBe(true);
    expect(changed.evidence[0]?.priceEvidence).toBe(entry.priceEvidence);
    expect(first.originals).toEqual([waiting, start]);
});

it('does not pin a price or advance the live head on cancellation, and allows a retry', async () => {
    const { initial, service, check, id } = fixture();
    const first = next(start, initial);
    await expect(check(first, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    const abort = new AbortController();
    const verify = service.verifyLiveDocumentKeys.bind(service);
    const spy = vi.spyOn(service, 'verifyLiveDocumentKeys').mockImplementationOnce(async (...args) => {
        const result = await verify(...args);
        abort.abort();
        return result;
    });
    await expect(check(first, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(first.pricePinned).toBe(false);
    expect((await service.beginObservations(id)).observed.points.some(point => point.kind === 'live')).toBe(false);
    expect((await check(first)).stage).toBe('start');
}, 15000);
