import type { RejectedStoredEntry } from './trustStore.js';
import { verificationTexts, type VerificationTextOptions } from './verificationTexts.js';

export interface RejectedEntryOptions extends VerificationTextOptions {
    readonly kind: 'trustAnchor' | 'stationProof' | 'witnessPolicy' | 'versionHistory';
    /** Runs only on the user's click, for a version history only after a second one that follows a warning. The host view reloads afterwards; a failure keeps the entry. */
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
        witnessPolicy: t('witnessPolicy', 'Invalid witness policy', 'Ungültige Zeugen-Richtlinie'),
        versionHistory: t('versionHistory', 'Invalid version history', 'Ungültige Versionshistorie')
    }[options.kind];
    const history = options.kind === 'versionHistory';
    card.appendChild(doc.createElement('h4')).textContent = title;
    if (entry.subject !== undefined) text(entry.subject);
    if (entry.savedAt !== undefined) text(t('savedAt', 'Saved', 'Gespeichert') + ': ' +
        new Date(entry.savedAt).toLocaleString(options.language));
    text(t('reason', 'Reason', 'Grund') + ': ' + entry.reason, 'trustManagementError');
    text(history
        ? t('historyUnused', 'The entry cannot be read and is not used. Checks that need it fail until you reset it. Your other entries are not affected.',
            'Der Eintrag ist nicht lesbar und wird nicht verwendet. Prüfungen, die ihn brauchen, schlagen fehl, bis Sie ihn zurücksetzen. Ihre übrigen Einträge sind nicht betroffen.')
        : t('unused', 'This version does not accept the entry and does not use it. It establishes no trust. Your other entries are not affected.',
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
    remove.textContent = history ? t('reset', 'Reset …', 'Zurücksetzen …') : t('delete', 'Delete', 'Löschen');
    const failure = text('', 'trustManagementError');
    failure.setAttribute('role', 'alert');
    const run = (button: HTMLButtonElement): void => {
        button.disabled = true;
        failure.textContent = '';
        void options.onDelete().catch((error: unknown) => {
            button.disabled = false;
            failure.textContent = (history ? t('resetFailed', 'Not reset', 'Nicht zurückgesetzt') : t('deleteFailed', 'Not deleted', 'Nicht gelöscht')) + ': ' +
                (error instanceof Error ? error.message : String(error));
        });
    };
    remove.onclick = (): void => {
        if (!history) { run(remove); return; }
        // Giving up the history gives up protection, so the consequence comes before the decision.
        remove.disabled = true;
        text(t('resetWarning', 'Without this history, old versions and contradictions seen before can go unnoticed again. Reset it only if you trust the data source. Trusted keys and archives remain. Running checks are cancelled.',
            'Ohne diese Historie können alte Versionen und früher beobachtete Widersprüche wieder unbemerkt bleiben. Setzen Sie sie nur zurück, wenn Sie der Datenquelle vertrauen. Schlüsselvertrauen und Archive bleiben erhalten. Laufende Prüfungen werden abgebrochen.'))
            .setAttribute('role', 'alert');
        const confirm = card.appendChild(doc.createElement('button'));
        confirm.type = 'button';
        confirm.className = 'trustManagementDelete';
        confirm.setAttribute('data-action', 'confirm-reset-rejected');
        confirm.textContent = t('resetConfirm', 'Reset now', 'Jetzt zurücksetzen');
        confirm.onclick = (): void => { run(confirm); };
    };
    return card;
}
