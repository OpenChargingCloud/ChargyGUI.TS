import { hash, toHex } from '@open-charging-cloud/wwcp-poi';

export const sessionEvidenceDatabaseName = 'ChargySessionEvidence';
export interface StoredSessionEvidence {
    readonly id: string;
    readonly anchorPolicyId: string;
    readonly evseId: string;
    readonly sessionId: string;
    readonly document: string;
    /** Audit information only. Import/reopen never applies it as current trust. */
    readonly policySnapshot: string;
    readonly savedAt: string;
}
export type SessionEvidenceSummary = Pick<StoredSessionEvidence, 'id' | 'evseId' | 'savedAt'>;
export type SessionEvidenceCursor = Pick<SessionEvidenceSummary, 'savedAt' | 'id'>;
export interface SessionEvidencePage {
    readonly entries: readonly SessionEvidenceSummary[];
    readonly next?: SessionEvidenceCursor;
}

// A v1 record may already be damaged. Keep its primary key available for inspection and deletion.
function summary(id: string, value: unknown): SessionEvidenceSummary {
    const record = value as Partial<StoredSessionEvidence> | null;
    return {
        id,
        evseId: typeof record?.evseId === 'string' ? record.evseId : '',
        savedAt: typeof record?.savedAt === 'string' && Number.isFinite(Date.parse(record.savedAt)) ? record.savedAt : ''
    };
}
export function sessionEvidenceId(record: Omit<StoredSessionEvidence, 'id' | 'savedAt'>): string {
    return toHex(hash('sha256', new TextEncoder().encode(JSON.stringify({ anchorPolicyId: record.anchorPolicyId,
        evseId: record.evseId, sessionId: record.sessionId, document: record.document, policySnapshot: record.policySnapshot }))));
}
export function readStoredSessionEvidence(value: unknown): StoredSessionEvidence {
    if (value === null || typeof value !== 'object') throw new Error('Invalid archived evidence');
    const raw = value as Record<string, unknown>;
    for (const key of ['id', 'anchorPolicyId', 'evseId', 'sessionId', 'document', 'policySnapshot', 'savedAt'])
        if (typeof raw[key] !== 'string') throw new Error('Invalid archived evidence field');
    const record = raw as unknown as StoredSessionEvidence;
    if (!Number.isFinite(Date.parse(record.savedAt)) || new TextEncoder().encode(record.document).length > 16 * 1024 * 1024 ||
        new TextEncoder().encode(record.policySnapshot).length > 2 * 1024 * 1024 || sessionEvidenceId(record) !== record.id)
        throw new Error('Archived evidence content does not match its identity');
    return record;
}

/** Original session exports and immutable evidence, independent of the disposable station-proof cache. No green flags. */
export class SessionEvidenceStore {
    private connection: Promise<IDBDatabase> | null = null;
    private async open(): Promise<IDBDatabase> {
        this.connection ??= new Promise<IDBDatabase>((resolve,reject) => {
            let blocked = false;
            const request = indexedDB.open(sessionEvidenceDatabaseName,2);
            request.onupgradeneeded = (event): void => {
                const db = request.result;
                if (!db.objectStoreNames.contains('sessions'))
                    db.createObjectStore('sessions', { keyPath: 'id' });
                const metadata = db.objectStoreNames.contains('summaries')
                    ? request.transaction?.objectStore('summaries')
                    : db.createObjectStore('summaries', { keyPath: 'id' });
                if (metadata !== undefined && !metadata.indexNames.contains('byTime'))
                    metadata.createIndex('byTime', ['savedAt', 'id']);
                if (event.oldVersion === 0)
                    return;
                if (!request.transaction || metadata === undefined)
                    throw new Error('Missing archive upgrade transaction');
                const tx = request.transaction;
                const cursor = tx.objectStore('sessions').openCursor();
                cursor.onerror = (): void => { tx.abort(); };
                cursor.onsuccess = (): void => {
                    const item = cursor.result;
                    if (!item) return;
                    if (typeof item.primaryKey === 'string')
                        metadata.put(summary(item.primaryKey, item.value));
                    item.continue();
                };
            };
            request.onerror = (): void => { reject(request.error ?? new Error('Evidence storage unavailable')); };
            request.onblocked = (): void => { blocked = true; reject(new Error('Evidence storage blocked')); };
            request.onsuccess = (): void => {
                const db = request.result;
                if (blocked) { db.close(); return; }
                db.onversionchange = (): void => { db.close(); this.connection = null; };
                db.onclose = (): void => { this.connection = null; };
                resolve(db);
            };
        }).catch((error: unknown) => { this.connection = null; throw error; });
        return this.connection;
    }
    private async run<T>(stores: string[], mode: IDBTransactionMode, action: (tx: IDBTransaction) => () => T, signal?: AbortSignal): Promise<T> {
        const db = await this.open(); signal?.throwIfAborted();
        return new Promise<T>((resolve,reject) => {
            const tx = db.transaction(stores,mode);
            const abort = (): void => { try { tx.abort(); } catch { /* Already finished. */ } };
            signal?.addEventListener('abort',abort,{once:true});
            let result: () => T;
            try { result = action(tx); }
            catch (error) { signal?.removeEventListener('abort',abort); tx.abort(); reject(error instanceof Error ? error : new Error('Evidence operation failed')); return; }
            const done = (): void => { signal?.removeEventListener('abort',abort); };
            tx.oncomplete = (): void => { done(); resolve(result()); };
            tx.onabort = (): void => { done(); reject(tx.error ?? new Error('Evidence operation aborted')); };
            tx.onerror = (): void => { done(); reject(tx.error ?? new Error('Evidence operation failed')); };
        });
    }
    public async save(input: Omit<StoredSessionEvidence,'id'|'savedAt'>, signal?: AbortSignal): Promise<string> {
        const id = sessionEvidenceId(input);
        const record = readStoredSessionEvidence({ ...input,id,savedAt:new Date().toISOString() });
        return this.run(['sessions','summaries'], 'readwrite', tx => {
            tx.objectStore('sessions').put(record);
            tx.objectStore('summaries').put(summary(id, record));
            return () => id;
        }, signal);
    }
    /** Verifies the original on every access, including open, export and policy snapshot display. */
    public async get(id: string): Promise<StoredSessionEvidence> {
        const value = await this.run(['sessions'], 'readonly', tx => {
            const request: IDBRequest<unknown> = tx.objectStore('sessions').get(id);
            return () => request.result;
        });
        const record = readStoredSessionEvidence(value);
        if (record.id !== id) throw new Error('Archived evidence identity changed');
        return record;
    }

    public async listPage(before?: SessionEvidenceCursor, limit = 25): Promise<SessionEvidencePage> {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
            throw new RangeError('Archive page size must be between 1 and 100');
        return this.run(['summaries'], 'readonly', tx => {
            const entries: SessionEvidenceSummary[] = [];
            const range = before && IDBKeyRange.upperBound([before.savedAt, before.id], true);
            const request = tx.objectStore('summaries').index('byTime').openCursor(range, 'prev');
            let next: SessionEvidenceCursor | undefined;
            request.onsuccess = (): void => {
                const cursor = request.result;
                if (!cursor) return;
                const last = entries.at(-1);
                if (last && entries.length === limit) {
                    next = { savedAt: last.savedAt, id: last.id };
                    return;
                }
                entries.push(summary(typeof cursor.primaryKey === 'string' ? cursor.primaryKey : '', cursor.value));
                cursor.continue();
            };
            return () => next ? {entries, next} : {entries};
        });
    }

    /** Compatibility API for callers explicitly requesting every verified original. */
    public async list(): Promise<readonly StoredSessionEvidence[]> {
        const values = await this.run(['sessions'], 'readonly', tx => {
            const request: IDBRequest<unknown[]> = tx.objectStore('sessions').getAll();
            return () => request.result;
        });
        return values.map(readStoredSessionEvidence).sort((a,b) => b.savedAt.localeCompare(a.savedAt));
    }
    public async delete(id: string): Promise<void> {
        await this.run(['sessions','summaries'], 'readwrite', tx => {
            tx.objectStore('sessions').delete(id);
            tx.objectStore('summaries').delete(id);
            return () => undefined;
        });
    }
}
