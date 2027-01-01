import type { ArchiveBatchCoverage, ArchiveCoverage, CheckpointHistory, LongTermAssessment,
    TrustedArchiveCoverage } from './longTermReview.js';
import type { IEVRenderOptions } from './evLocalization.js';
import { verificationFailure } from './poiVerification.js';

type Labels = Pick<IEVRenderOptions, 'language' | 'localize'>;
const messages: Record<string, readonly [string, string]> = {
    preserved: ['Protection continuous', 'Schutz durchgängig'],
    renewalRequired: ['Renewal required', 'Erneuerung erforderlich'],
    broken: ['Protection interrupted', 'Schutz unterbrochen'],
    supported: ['Supported by evidence', 'Durch Belege bestätigt'],
    unproven: ['Unproven', 'Nicht nachgewiesen'],
    rejected: ['Rejected', 'Abgelehnt'],
    authorized: ['Authorized', 'Berechtigt'],
    eligible: ['Eligible', 'Anrechenbar'],
    valid: ['Valid', 'Gültig'],
    revoked: ['Revoked', 'Widerrufen'],
    notYetValid: ['Not yet valid', 'Noch nicht gültig'],
    expired: ['Expired', 'Abgelaufen'],
    stale: ['Outdated evidence', 'Veralteter Nachweis'],
    acceptable: ['Permitted', 'Zulässig'],
    forbidden: ['Forbidden', 'Unzulässig'],
    deprecated: ['Deprecated', 'Abgekündigt'],
    unknown: ['Unknown', 'Unbekannt'],
    meter: ['Meter', 'Zähler'],
    stationSession: ['Station session', 'Stationssitzung'],
    chargingStation: ['Charging station', 'Ladestation'],
    electricVehicle: ['Electric vehicle', 'Elektrofahrzeug'],
    stationCountersignature: ['Station countersignature', 'Gegensignatur der Ladestation'],
    unknownPublicKey: ['Unknown public key', 'Unbekannter öffentlicher Schlüssel'],
    unsupportedAlgorithm: ['Unsupported algorithm', 'Nicht unterstützter Algorithmus'],
    chronologyConflict: ['Chronology conflict', 'Zeitlicher Widerspruch'],
    validSignature: ['Valid signature', 'Gültige Signatur'],
    invalidSignature: ['Invalid signature', 'Ungültige Signatur'],
    'missing-binding': ['No matching role binding at the event time', 'Keine passende Rollenbindung zum Ereigniszeitpunkt'],
    'role-rejected': ['Signer not authorized for this role', 'Signierer für diese Rolle nicht berechtigt'],
    'role-unproven': ['Role not proven', 'Rolle nicht nachgewiesen'],
    'primary-rejected': ['Primary signature rejected', 'Primärsignatur abgelehnt'],
    'primary-unproven': ['Primary signature unproven', 'Primärsignatur nicht nachgewiesen'],
    'signature-failed': ['Signature check failed', 'Signaturprüfung fehlgeschlagen'],
    'invalid-history': ['Key or algorithm rejected by historical policy', 'Schlüssel oder Algorithmus nach historischer Richtlinie abgelehnt'],
    'incomplete-history': ['Incomplete key or algorithm history', 'Schlüssel- oder Algorithmenhistorie unvollständig'],
    'missing-time': ['Missing event time', 'Ereigniszeit fehlt'],
    'missing-proof': ['Missing time evidence', 'Zeitbeleg fehlt'],
    QUORUM_MET: ['Time quorum met', 'Zeitquorum erfüllt'],
    INSUFFICIENT_HOLDERS: ['Too few independent time authorities', 'Zu wenige unabhängige Zeitstellen'],
    TIME_CONFLICT: ['Time intervals do not overlap', 'Zeitintervalle überschneiden sich nicht'],
    EXCESSIVE_UNCERTAINTY: ['Time uncertainty exceeds the limit', 'Zeitunsicherheit überschreitet den Grenzwert'],
    FUTURE_TIME: ['Time evidence extends beyond evaluation', 'Zeitbeleg reicht über den Prüfzeitpunkt hinaus'],
    // Core 0.25.0 tells a round whose uncertainty merely reaches past the evaluation time from a
    // stamp that really lies after it: the first is unproven and says so, the second stays broken.
    // A round reads this way for about as long as its uncertainty lasts, so the wording is a wait
    // rather than a verdict - and nothing here has to explain a fresh answer away any more.
    NOT_YET_SETTLED: ['Not settled yet: the time uncertainty has not passed',
        'Noch nicht abschließend belegt: Die Zeitunsicherheit ist noch nicht verstrichen'],
    ROUND_ORDER: ['Time rounds overlap or are out of order', 'Zeitrunden überlappen sich oder sind falsch geordnet'],
    PROTECTION_GAP: ['Protection gap before renewal or evaluation', 'Schutzlücke vor Erneuerung oder Prüfung'],
    INCOMPLETE_HISTORY: ['Incomplete time authority history', 'Historie der Zeitstellen unvollständig'],
    NO_QUORUM_PROOF: ['No time quorum evidence', 'Kein Zeitquorum belegt'],
    NO_CONTINUITY: ['Continuous protection not established', 'Durchgängiger Schutz nicht belegt'],
    CONTINUOUS: ['Continuous protection established', 'Durchgängiger Schutz belegt'],
    REPLAY_MATCH: ['Time target matches replay', 'Zeitbezug stimmt mit dem Replay überein'],
    EVENT_AFTER_PROOF: ['Event after proof of existence', 'Ereignis nach Existenznachweis'],
    EVIDENCE_CHAIN_INVALID: ['Incomplete or invalid renewal chain', 'Erneuerungskette unvollständig oder ungültig'],
    EVIDENCE_RENEWAL_OVERDUE: ['Renewal deadline missed', 'Erneuerungsfrist überschritten'],
    EVIDENCE_OBSERVATION_INVALID: ['Independent observation missing or inconsistent', 'Unabhängige Beobachtung fehlt oder widerspricht dem Beleg'],
    EVIDENCE_ALGORITHM_INVALID: ['Algorithm outside permitted lifetime', 'Algorithmus außerhalb der zulässigen Nutzungsdauer'],
    EVIDENCE_KEY_TOO_SMALL: ['Key below minimum size', 'Schlüssel unterschreitet die Mindestgröße'],
    WITNESS_QUORUM_NOT_REACHED: ['Witness quorum not met', 'Zeugenquorum nicht erreicht'],
    CHECKPOINT_QUORUM_NOT_REACHED: ['Checkpoint quorum not met', 'Checkpoint-Quorum nicht erreicht'],
    CHECKPOINT_LINE_INVALID: ['Invalid checkpoint sequence', 'Ungültige Checkpoint-Reihenfolge'],
    CHECKPOINT_MISSING: ['Authenticated checkpoint missing', 'Authentifizierter Checkpoint fehlt'],
    ARCHIVE_COVERAGE_MISSING: ['Checkpoints do not cover every commit', 'Checkpoints decken nicht alle Commits ab'],
    ARCHIVE_ROOT_MISMATCH: ['Archive root mismatch', 'Archivwurzel stimmt nicht überein'],
    ARCHIVE_INVALID: ['Invalid archive segment', 'Ungültiges Archivsegment'],
    TRUST_REQUIRED: ['Local trust required', 'Lokale Vertrauensvorgaben fehlen'],
    INVALID_POLICY: ['Invalid policy', 'Ungültige Richtlinie'],
    VERIFICATION_TIMEOUT: ['Time limit exceeded', 'Zeitlimit überschritten'],
    'Unexpected evidence archive head': ['Archive differs from the pinned head', 'Archiv weicht vom lokal fixierten Stand ab'],
    'Unknown or substituted time target': ['Time target missing or changed', 'Ziel des Zeitbelegs fehlt oder wurde verändert'],
    'Time round does not bind the full archive': ['Incomplete time round commitment', 'Zeitrunde bindet das Archiv nicht vollständig'],
    'Invalid time round signature': ['Invalid time round signature', 'Ungültige Signatur der Zeitrunde'],
    'Unknown time authority': ['Unknown time authority', 'Unbekannte Zeitstelle']
};

function section(doc: Document, options: Labels) {
    const root = doc.createElement('section');
    const german = options.language?.toLowerCase().startsWith('de');
    function text(key: string, en: string, de: string): string {
        const id = 'longTerm.' + key;
        const translated = options.localize?.(id);
        return translated && translated !== id ? translated : german ? de : en;
    }
    function explain(code: string): string {
        const pair = Object.hasOwn(messages, code) ? messages[code] : undefined;
        if (!pair) return code;
        const label = text('reason.' + code, ...pair);
        return label === code ? code : label + ' (' + code + ')';
    }
    function row(key: string, en: string, de: string, value: string, detail?: unknown): void {
        const title = text(key, en, de) + ' · ' + value;
        if (detail === undefined) {
            const p = root.appendChild(doc.createElement('p'));
            p.setAttribute('data-field', key);
            p.textContent = title;
            return;
        }
        const item = root.appendChild(doc.createElement('details'));
        item.setAttribute('data-field', key);
        item.appendChild(doc.createElement('summary')).textContent = title;
        item.ontoggle = (): void => {
            if (item.open && item.childNodes.length === 1)
                item.appendChild(doc.createElement('pre')).textContent = JSON.stringify(detail, null, 2);
        };
    }
    return { root, row, text, explain };
}

const utc = (ms: number): string => new Date(ms).toISOString();
const join = (...parts: (string | number | undefined | null)[]): string =>
    parts.filter(part => part !== undefined && part !== null && part !== '').join(' · ');

export function renderLongTermReview(report: LongTermAssessment, doc: Document, options: Labels = {}): HTMLElement {
    const { root, row, text, explain } = section(doc, options);
    root.className = 'longTermReview';
    row('evaluation', 'Long-term verification v3', 'Langzeitprüfung v3', utc(report.evaluatedAt));
    row('continuity', 'Preservation', 'Archivkontinuität', explain(report.preservation), {
        archiveSha512: report.archiveSha512, packageSha512: report.packageSha512,
        policySha256: report.policySha256, historySha256: report.historySha256, timePolicySha256: report.timePolicySha256
    });
    row('proof', 'First proven existence', 'Erster Existenznachweis', report.firstProvenAt === null ?
        text('unproven', 'Unproven', 'Nicht nachgewiesen') : utc(report.firstProvenAt));
    row('quorum', 'Required holders / maximum uncertainty', 'Erforderliche Inhaber / maximale Unsicherheit',
        String(report.timePolicy.required) + ' / ' + String(report.timePolicy.maxUncertaintyMs) + ' ms');
    for (const [i, round] of report.timeRounds.entries()) {
        row('round', 'Time round', 'Zeitrunde', join(i + 1, round.hash, explain(round.status), explain(round.reason),
            String(round.holders.length) + '/' + String(report.timePolicy.required), utc(round.lower), utc(round.upper)), round);
        for (const vote of round.votes)
            row('vote', 'Time evidence', 'Zeitbeleg', join(vote.holder, vote.algorithm,
                utc(vote.issuedAt), '±' + String(vote.uncertaintyMs) + ' ms',
                explain(vote.status), text('until', 'Checked through', 'Geprüft bis') +
                    ' ' + utc(vote.protectedUntil.at)), vote);
    }
    for (const d of report.timeDecisions)
        row('decision', 'Time decision', 'Zeitentscheidung', join(d.ruleId, d.evidence, explain(d.result), explain(d.reason)), d);
    for (const s of report.signatures) {
        const pointer = '/sessions/' + String(s.session) + s.path;
        row('signature', 'Historical role', 'Historische Rolle', join(pointer, s.profile, explain(s.role), s.subject, s.keyId,
            s.signature && explain(s.signature), text('authorization', 'Authorization', 'Berechtigung') + ' ' + explain(s.authorization),
            text('history', 'History', 'Historie') + ' ' + explain(s.historicalStatus),
            s.reason === s.historicalStatus ? undefined : explain(s.reason)), s);
        for (const [key, en, de, state] of [
            ['event', 'At event', 'Beim Ereignis', s.atEvent], ['atProof', 'At proof', 'Beim Nachweis', s.atProof],
            ['today', 'At evaluation', 'Bei der Prüfung', s.atEvaluation]
        ] as const) {
            if (state) row(key, en, de, join(utc(state.at), text('key', 'Key', 'Schlüssel') + ' ' + explain(state.key),
                text('algorithm', 'Algorithm', 'Algorithmus') + ' ' + explain(state.algorithm)));
        }
    }
    for (const p of report.publications)
        row('publication', 'Publication', 'Veröffentlichung', join(p.commitId, explain(p.historicalStatus),
            p.signedBy.join(', '), p.requiredWitnesses == null ? undefined : text('witnesses', 'Witnesses', 'Zeugen') +
                ' ' + String(p.witnessedBy.length) + '/' + String(p.requiredWitnesses), p.witnessedBy.join(', ')), p);
    for (const m of report.measurements)
        row('measurement', 'Measurement', 'Messwert', join(m.pointer, m.authorization && explain(m.authorization), explain(m.historicalStatus)), m);
    row('unassessed', 'Unassessed readings', 'Ungeprüfte Messwerte', String(report.unassessedReadings));
    const yesNo = (value: boolean): string => value ? text('yes', 'Yes', 'Ja') : text('no', 'No', 'Nein');
    row('replay', 'Replay reproduced', 'Replay reproduziert', yesNo(report.reproduced));
    row('report', 'Report matches', 'Bericht identisch', yesNo(report.reportMatches));
    if (!report.reportMatches) row('reportNote', 'Different report', 'Abweichender Bericht', text('reportNoteText',
        'Another software version than the one that made the report can cause this. The difference alone does not show a forgery. Replay the package in the report view to see where it differs.',
        'Ursache kann eine andere Softwareversion sein als die, mit der der Bericht erstellt wurde. Die Abweichung allein belegt keine Fälschung. Die Nachrechnung in der Berichtsansicht zeigt, worin er abweicht.'));
    row('policy', 'Replay policy matches', 'Replay-Richtlinie identisch', yesNo(report.policyMatches));
    row('scope', 'Replay scope', 'Aussage des Replays', text('scopeNote',
        'Matching results alone do not prove historical authorization or continuous protection.',
        'Übereinstimmende Ergebnisse allein belegen weder historische Berechtigung noch durchgängigen Schutz.'));
    return root;
}

export function renderCheckpointHistory(result: CheckpointHistory, doc: Document, options: Labels = {}): HTMLElement {
    const { root, row, text, explain } = section(doc, options);
    root.className = 'checkpointHistory';
    row('checkpoints', 'POI checkpoint history', 'POI-Checkpoint-Verlauf', join(result.policyVersion, utc(result.evaluatedAt)));
    function decision(value: CheckpointHistory['records'][number] | CheckpointHistory['checkpoints'][number]): string {
        return join(value.hashAlgorithm, utc(value.protectedThrough), text('holders', 'Holders', 'Inhaber') + ' ' + value.holders.join(', '),
            text('witnesses', 'Witnesses', 'Zeugen') + ' ' + value.witnesses.join(', '),
            value.signatures.map(s => join(s.algorithm, s.keyId, explain(s.result))).join(', '));
    }
    for (const c of result.checkpoints)
        row('checkpoint', 'Checkpoint protected through', 'Checkpoint geschützt bis', join(c.checkpointId, decision(c)), c);
    for (const r of result.records)
        row('renewal', 'Record observed / protected through', 'Beleg beobachtet / geschützt bis',
            join(r.sequence, utc(r.observedAt), decision(r)), r);
    return root;
}

export function renderArchiveCoverage(result: ArchiveCoverage | TrustedArchiveCoverage, doc: Document, options: Labels = {}): HTMLElement {
    const { root, row, text } = section(doc, options);
    root.className = 'archiveCoverage';
    row('segment', 'Archive segment / revisions', 'Archivsegment / Revisionen',
        join(result.segmentNumber, String(result.fromRevision) + '–' + String(result.toRevision)));
    row('mode', 'Checkpoint authority', 'Checkpoint-Berechtigung', 'authorities' in result ?
        text('checked', 'Verified', 'Geprüft') : text('unchecked', 'Unchecked', 'Nicht geprüft'));
    row('roots', 'Verified commit trees', 'Geprüfte Commit-Bäume', String(result.verifiedCheckpointIds.length), result.verifiedCheckpointIds);
    row('gaps', 'Uncovered commits', 'Nicht abgedeckte Commits', join(result.uncoveredCommitIds.length, result.uncoveredCommitIds.join(', ')));
    function coverage(key: string, en: string, de: string, batch: ArchiveBatchCoverage): void {
        row(key, en, de, join(text('supplied', 'Supplied', 'Übergeben') + ' ' + String(batch.supplied),
            text('parsed', 'Parsed', 'Eingelesen') + ' ' + String(batch.parsed),
            text('integrity', 'Integrity verified', 'Integrität geprüft') + ' ' + String(batch.integrityVerified),
            text('authority', 'Checkpoint authority verified', 'Checkpoint-Berechtigung geprüft') + ' ' + String(batch.authorityVerified)), batch);
        if (batch.missingCheckpointIds.length)
            row('missing', 'Missing checkpoints', 'Fehlende Checkpoints', join(text(key, en, de), batch.missingCheckpointIds.join(', ')));
    }
    coverage('prices', 'Price batches', 'Preisdaten', result.priceCoverage);
    coverage('status', 'Status batches', 'Statusdaten', result.statusCoverage);
    if ('authorities' in result)
        for (const a of result.authorities)
            row('authorityDetails', 'Checkpoint signers / witnesses', 'Checkpoint-Signierer / Zeugen',
                join(a.checkpointId, a.signedBy.join(', '), a.witnessedBy.join(', ')), a);
    row('limits', 'Scope', 'Prüfumfang', text('limitsNote',
        'Statement signatures and tariff applicability require separate checks.',
        'Die Signaturen der Aussagen und die Anwendbarkeit des Tarifs sind gesondert zu prüfen.'));
    return root;
}

/** Preserve upstream codes, indexed stages and the original failure without converting it into a successful assessment. */
export function renderLongTermFailure(error: unknown, doc: Document, options: Labels = {}): HTMLElement {
    const { root, row, explain, text } = section(doc, options);
    const { code, detail, incomplete } = verificationFailure(error, options.language);
    const data = error !== null && typeof error === 'object' ? error : {};
    const stage = 'stage' in data ? data.stage : undefined;
    const index = 'index' in data && typeof data.index === 'number' ? data.index : undefined;
    root.className = 'longTermFailure';
    root.setAttribute('role', 'alert');
    root.setAttribute('data-state', incomplete ? 'warning' : 'invalid');
    if (code) root.setAttribute('data-reason', code);
    const message = code || detail;
    const description = join(
        stage === 'record' ? text('record', 'Record', 'Beleg') : stage === 'checkpoint' ? 'Checkpoint' : undefined,
        index, explain(message));
    if (incomplete) row('incomplete', 'Long-term verification incomplete', 'Langzeitprüfung nicht abgeschlossen', description);
    else row('failure', 'Long-term verification failed', 'Langzeitprüfung fehlgeschlagen', description);
    if (code && detail !== code) root.appendChild(doc.createElement('pre')).textContent = detail;
    return root;
}
