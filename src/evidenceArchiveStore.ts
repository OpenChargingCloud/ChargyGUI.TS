import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { checkedArchiveCopy } from './verificationEvidence.js';

export const evidenceArchiveDatabaseName = 'ChargyVerificationArchives';
export type ArchiveKind = 'vep' | 'vepl';

function archiveId(kind: string, data: Uint8Array): string {
    if (kind !== 'vep' && kind !== 'vepl') throw new Error('Unsupported evidence archive kind');
    return kind + ':' + bytesToHex(sha256(data));
}

/** Separate from the text session store. A digest identifies bytes, never a trust decision. */
export class EvidenceArchiveStore {
    private async run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(evidenceArchiveDatabaseName, 1);
            request.onupgradeneeded = (): void => { request.result.createObjectStore('archives'); };
            request.onsuccess = (): void => { resolve(request.result); };
            request.onerror = (): void => { reject(request.error ?? new Error('Cannot open evidence archive database')); };
        });
        try {
            return await new Promise<T>((resolve, reject) => {
                const tx = db.transaction('archives', mode);
                tx.onabort = (): void => { reject(tx.error ?? new Error('Evidence archive transaction aborted')); };
                const request = operation(tx.objectStore('archives'));
                tx.oncomplete = (): void => { resolve(request.result); };
            });
        } finally { db.close(); }
    }

    /** Save opaque original bytes only. Revalidate imported evidence with current trust after loading. */
    public async save(kind: ArchiveKind, input: Uint8Array): Promise<string> {
        const data = checkedArchiveCopy(input);
        const id = archiveId(kind, data);
        await this.run('readwrite', store => store.put(data, id));
        return id;
    }

    public async list(): Promise<string[]> {
        const keys = await this.run('readonly', store => store.getAllKeys());
        return keys.filter((id): id is string => typeof id === 'string' && /^vepl?:[0-9a-f]{64}$/u.test(id));
    }

    public async load(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
        const data: unknown = await this.run('readonly', store => store.get(id));
        if (data === undefined) return undefined;
        if (!(data instanceof Uint8Array)) throw new Error('Invalid stored evidence archive');
        const copy = checkedArchiveCopy(data);
        if (archiveId(id.startsWith('vepl:') ? 'vepl' : 'vep', copy) !== id)
            throw new Error('Stored evidence archive digest mismatch');
        return copy;
    }

    public async remove(id: string): Promise<void> {
        await this.run('readwrite', store => store.delete(id));
    }
}
