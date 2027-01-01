import type { RejectedStoredEntry } from './trustStore.js';
import { verificationTexts, type VerificationTextOptions } from './verificationTexts.js';

export interface RejectedEntryOptions extends VerificationTextOptions {
    readonly kind: 'trustAnchor' | 'stationProof' | 'witnessPolicy';
    /** Runs only on the user's click. The host view reloads afterwards; a failure keeps the entry. */
    readonly onDelete: () => Promise<void>;
}

/**
 * A saved entry this version refuses, with the reason and a way to delete it. Everything it holds is
 * shown as unverified text. Nothing is repaired or removed without the user.
 */
export function renderRejectedEntry(entry: RejectedStoredEntry, doc: Document, options: RejectedEntryOptions): HTMLElement {
    const { t } = verificationTexts('rejectedEntry', options);
    const card = doc.createElement('article');
    card.className = 'trustManagementCard rejectedEntry';
    card.setAttribute('data-state', 'invalid');
    card.setAttribute('data-rejected-id', entry.id);
    const text = (value: string, className: string = ''): HTMLElement => {
        const paragraph = card.appendChild(doc.createElement('p'));
        if (className !== '') paragraph.className = className;
        paragraph.textContent = value;
        return paragraph;
    };
    const title = {
        trustAnchor: t('trustAnchor', 'Invalid trust anchor', 'Ungültiger Vertrauensanker'),
        stationProof: t('stationProof', 'Invalid station proof', 'Ungültiger Stationsnachweis'),
        witnessPolicy: t('witnessPolicy', 'Invalid witness policy', 'Ungültige Zeugen-Richtlinie')
    }[options.kind];
    card.appendChild(doc.createElement('h4')).textContent = title;
    if (entry.savedAt !== undefined) text(t('savedAt', 'Saved', 'Gespeichert') + ': ' +
        new Date(entry.savedAt).toLocaleString(options.language));
    text(t('reason', 'Reason', 'Grund') + ': ' + entry.reason, 'trustManagementError');
    text(t('unused', 'This version does not accept the entry and does not use it. It establishes no trust. Your other entries are not affected.',
        'Diese Version akzeptiert den Eintrag nicht und verwendet ihn nicht. Er begründet kein Vertrauen. Ihre übrigen Einträge sind nicht betroffen.'));
    if (options.kind === 'trustAnchor') text(t('deletesProofs', 'Deleting it also deletes the station proofs saved for it.',
        'Beim Löschen werden auch die dazu gespeicherten Stationsnachweise gelöscht.'));
    if (entry.original !== undefined) {
        const details = card.appendChild(doc.createElement('details'));
        details.appendChild(doc.createElement('summary')).textContent = t('original', 'Saved data', 'Gespeicherte Daten');
        details.appendChild(doc.createElement('pre')).textContent =
            entry.original.length > 2000 ? entry.original.slice(0, 2000) + '…' : entry.original;
    }
    const remove = card.appendChild(doc.createElement('button'));
    remove.type = 'button';
    remove.className = 'trustManagementDelete';
    remove.setAttribute('data-action', 'delete-rejected');
    remove.textContent = t('delete', 'Delete', 'Löschen');
    const failure = text('', 'trustManagementError');
    failure.setAttribute('role', 'alert');
    remove.onclick = (): void => {
        remove.disabled = true;
        failure.textContent = '';
        void options.onDelete().catch((error: unknown) => {
            remove.disabled = false;
            failure.textContent = t('deleteFailed', 'Not deleted', 'Nicht gelöscht') + ': ' +
                (error instanceof Error ? error.message : String(error));
        });
    };
    return card;
}
