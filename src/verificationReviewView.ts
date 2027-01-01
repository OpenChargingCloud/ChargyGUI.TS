import { applicationBuildDigest } from '@open-charging-cloud/chargy-core';
import { clearElement, fieldsIn } from './domHelpers.js';
import { renderSessionVerificationView } from './sessionVerificationView.js';
import { renderReportDCCVerification } from './dccVerificationView.js';
import { renderReportEnergyBalances } from './evBalanceView.js';
import { measurementTraces, type MeasurementTrace } from './measurementTrace.js';
import type { IEVRenderOptions } from './evLocalization.js';
import { namedDigest, softwareDifference, verificationTexts, type VerificationTextOptions } from './verificationTexts.js';
import { applicationCheckFields } from './applicationCheckView.js';
import {
    supportsVerificationEndorsements,
    type ReviewDecisionLog, type ReviewEndorsementDraft, type ReviewEndorsementKey,
    type ReviewApplicationCheck, type ReviewEndorsementPreview, type ReviewEndorsementReplay, type ReviewEndorsementRole,
    type ReviewEndorsementTrust, type ReviewEndorsements, type ReviewExport, type ReviewFormat, type ReviewReplay,
    type ReviewReplayOptions, type ReviewTimeRequest, type VerificationReview
} from './verificationEvidence.js';

/** What the host's signing dialog must show before the signature. */
export interface ReviewSigningContext {
    readonly statement: 'replayed' | 'acknowledged';
    /** The latest attempt's completed replay, or null before a replay or after a failed attempt. */
    readonly replay: ReviewReplay | null;
    /** SHA-512 of the unchanged package that every signature binds. */
    readonly packageSha512: string;
    /**
     * Exactly what the signature would cover, for the host's dialog, assembled without using any key.
     * Render it with `renderEndorsementPreview`. Only the host's own claims are open: role, authority,
     * file reference, claimed time and, for a replay, the signing application.
     */
    readonly preview: (draft: ReviewEndorsementDraft) => ReviewEndorsementPreview;
}

/** Chosen by the host after an explicit confirmation. The statement follows from the replay, never from the host. */
export interface ReviewSigner extends ReviewEndorsementDraft {
    readonly key: ReviewEndorsementKey;
}

export interface ReviewViewOptions extends Omit<IEVRenderOptions, 'energyBalancePolicy'> {
    /** Host saves or shares only after an explicit click. */
    readonly onExport?: (file: ReviewExport) => void | Promise<void>;
    /** Each replay asks the host for current local trust and verification settings. */
    readonly replayOptions?: () => ReviewReplayOptions | Promise<ReviewReplayOptions>;
    /** Locally selected keys per role. Without them endorsements are listed as unchecked claims. */
    readonly endorsementTrust?: () => ReviewEndorsementTrust;
    /** Host dialog for an endorsement. Undefined cancels. */
    readonly endorse?: (context: ReviewSigningContext) => Promise<ReviewSigner | undefined>;
    /** Host asks for consent, sends only the request and returns the token. Undefined cancels. */
    readonly requestTimestamp?: (request: ReviewTimeRequest) => Promise<Uint8Array | undefined>;
    /** Receives the new review after an endorsement or timestamp. Required for both actions. */
    readonly onChange?: (review: VerificationReview) => void;
}

/** RFC 6901 report pointers only. Never follow inherited properties or external links. */
export function reportValueAt(report: unknown, pointer: string): unknown {
    if (pointer === '') return report;
    if (!pointer.startsWith('/') || /~(?![01])/u.test(pointer)) throw new Error('Invalid report pointer');
    let value = report;
    for (const token of pointer.slice(1).split('/')) {
        const name = token.replaceAll('~1', '/').replaceAll('~0', '~');
        if (value === null || typeof value !== 'object' || !Object.hasOwn(value, name) ||
            (Array.isArray(value) && !/^(?:0|[1-9][0-9]*)$/u.test(name))) throw new Error('Missing report evidence');
        value = (value as Record<string, unknown>)[name];
    }
    return value;
}

type Decision = ReviewDecisionLog['decisions'][number];

/** A passive view until the host supplies export or replay actions. All imported strings are text nodes. */
export function renderVerificationReview(review: VerificationReview, doc: Document, options: ReviewViewOptions = {}): HTMLElement {
    const { report, decisionLog } = review;
    const { t, german: de } = verificationTexts('verificationReview', options);
    const root = doc.createElement('section');
    root.className = 'verificationReview';
    const heading = t('report', 'Verification report', 'Prüfbericht');
    root.appendChild(doc.createElement('h3')).textContent = heading + ' · ' + report['@context'].slice(report['@context'].lastIndexOf('/') + 1);
    const metadata = root.appendChild(doc.createElement('dl'));
    function item(label: string, value: string): void {
        metadata.appendChild(doc.createElement('dt')).textContent = label;
        metadata.appendChild(doc.createElement('dd')).textContent = value;
    }
    item('Software', report.software.name + ' ' + report.software.version);
    if (report.createdAt) item(t('created', 'Created', 'Erstellt'), report.createdAt);
    item('Import', report.importStatus);
    item(t('rejected', 'Rejected inputs', 'Abgewiesene Eingaben'), String(report.invalidDataSetCount));
    if (report.recordErrorCount > 0)
        item(t('recordErrors', 'Errors of the record, for example parts that could not be read',
            'Fehler des Datensatzes, zum Beispiel nicht lesbare Teile'), String(report.recordErrorCount));
    item(heading, namedDigest('SHA-256', decisionLog.reportSha256));
    item(t('policy', 'Report policy', 'Berichtsrichtlinie'), namedDigest('SHA-256', report.policySha256));
    if (report.policy.dccTrustSha256)
        item(t('dccTrust', 'DCC trust policy', 'DCC-Vertrauensrichtlinie'), namedDigest('SHA-256', report.policy.dccTrustSha256));
    const signature = (state: VerificationReview['manifestSignature']): string =>
        state === 'verified' ? t('verified', 'Verified', 'Geprüft') : t('unsigned', 'Unsigned', 'Unsigniert');
    if (review.hasPackage) {
        item(t('manifestSignature', 'Manifest signature', 'Manifestsignatur'), signature(review.manifestSignature));
        item(t('reportSignature', 'Report signature', 'Berichtssignatur'), signature(review.reportSignature));
        if (review.archivePolicySha256)
            item(t('archivePolicy', 'Archived policy', 'Archivierte Richtlinie'), namedDigest('SHA-256', review.archivePolicySha256));
    } else {
        item(t('source', 'Source', 'Quelle'), t('standalone', 'Standalone report, authenticity unchecked',
            'Einzelbericht, Herkunft ungeprüft'));
    }
    const inputs = root.appendChild(doc.createElement('details'));
    inputs.appendChild(doc.createElement('summary')).textContent = t('inputs', 'Original inputs', 'Originaleingaben') +
        ' (' + String(report.inputs.length) + ')';
    const files = inputs.appendChild(doc.createElement('ol'));
    for (const input of report.inputs) {
        const line = files.appendChild(doc.createElement('li'));
        line.textContent = [input.name, input.mediaType, String(input.bytes) + ' B'].filter(Boolean).join(' · ');
        line.appendChild(doc.createElement('code')).textContent = ' ' + namedDigest('SHA-256', input.sha256);
    }

    function section(name: string, title: string): HTMLElement {
        const part = root.appendChild(doc.createElement('section'));
        part.setAttribute('data-section', name);
        part.appendChild(doc.createElement('h4')).textContent = title;
        return part;
    }
    const claimed = (time: string): string => time + ' · ' + t('claimedTime', 'claimed, not independent', 'behauptet, nicht unabhängig');

    if (review.hasPackage) {
        const software = section('application', t('software', 'Software identity', 'Softwareidentität'));
        software.appendChild(doc.createElement('p')).textContent = t('softwareClaim',
            'Claims of the producing application. They name the build to obtain for a replay and prove neither that it ran nor that it was unmodified.',
            'Angaben der erzeugenden Anwendung. Sie nennen den Build für eine Nachrechnung und belegen weder, dass er lief, noch, dass er unverändert war.');
        const field = fieldsIn(software);
        const identity = review.application;
        if (!identity) field(t('application', 'Application', 'Anwendung'), t('noApplication',
            'Not recorded (manifest v1)', 'Nicht angegeben (Manifest v1)'));
        else {
            const app = identity.application;
            field(t('application', 'Application', 'Anwendung'), [app.name, app.version, app.commit].filter(Boolean).join(' · '));
            for (const component of identity.components) field(component.name, component.version);
            field(t('runtime', 'Runtime', 'Laufzeitumgebung'), [identity.runtime.kind, identity.runtime.description].filter(Boolean).join(' · '));
            if (identity.origin) field(t('origin', 'Origin', 'Herkunft'), identity.origin);
            // One value for all delivered files, so an identity and a published release can be
            // compared without reading two lists side by side. Equal values say the two lists
            // name the same files - not that those files ran, which nothing here can say.
            //
            // The label is the question it answers, because a host may well show a second
            // hash of the same files that answers another one: the ChargyWebApp compares the
            // bytes it was served with a value published per version. Both are "a SHA-512 of
            // this software" and they are never the same number.
            const buildDigest = applicationBuildDigest(identity.artifacts);
            if (buildDigest) field(t('buildDigest', 'Which files this build consists of',
                                     'Aus welchen Dateien dieser Build besteht'), buildDigest);
            if (identity.artifacts.length) {
                const files = software.appendChild(doc.createElement('details'));
                files.appendChild(doc.createElement('summary')).textContent =
                    t('artifacts', 'Delivered files', 'Ausgelieferte Dateien') + ' (' + String(identity.artifacts.length) + ')';
                const rows = files.appendChild(doc.createElement('ol'));
                for (const artifact of identity.artifacts) {
                    const row = rows.appendChild(doc.createElement('li'));
                    row.textContent = artifact.path + ' · ' + String(artifact.bytes) + ' B';
                    row.appendChild(doc.createElement('code')).textContent = ' ' + namedDigest('SHA-256', artifact.sha256);
                }
            }
        }
    }

    const chain = review.chain;
    const times = section('times', t('times', 'Times', 'Zeiten'));
    const time = fieldsIn(times);
    time(t('reportCreated', 'Report created', 'Bericht erstellt'),
        report.createdAt ? claimed(report.createdAt) : t('noTime', 'Not recorded', 'Nicht angegeben'));
    let timestamps = t('noTimestamp', 'None. The report has no independent evidence of time.',
        'Keiner. Der Bericht hat keinen unabhängigen Zeitnachweis.');
    if (chain?.timeRounds) timestamps = t('timeRounds', 'Parallel time rounds. Check them in the long-term review.',
        'Parallele Zeitrunden. Prüfung in der Langzeitprüfung.');
    else if (chain?.timestamps) timestamps = String(chain.timestamps) + ' · ' + t('checkTimestamps',
        'not yet checked. Authority, time and continuity are checked in the long-term review.',
        'noch nicht geprüft. Zeitautorität, Zeit und Kontinuität prüft die Langzeitprüfung.');
    time(t('timestamps', 'Independent timestamps', 'Unabhängige Zeitstempel'), timestamps);

    function roleLabel(role: ReviewEndorsementRole): string {
        switch (role) {
            case 'officer':     return t('officer', 'Person, e.g. at a calibration authority', 'Person, z. B. bei einer Eichbehörde');
            case 'service':     return t('serviceRole', 'Verification service, signing for its operator',
                'Prüfdienst, signiert für seinen Betreiber');
            case 'application': return t('applicationRole', 'Checking application', 'Prüfende Anwendung');
        }
    }
    const matchLabel = (same: boolean): string => same
        ? t('match', 'Match', 'Identisch') : t('different', 'Different', 'Abweichung');

    /** A claim of the signer: the identity in the package matches a release it knows, nothing more. */
    const checkLabel = (check: ReviewApplicationCheck): string => check.result === 'knownRelease'
        ? t('knownRelease', 'Matches a published release, as the signer claims',
            'Stimmt mit einer veröffentlichten Version überein, nach Angabe des Signierenden')
        : t('unknownRelease', 'No published release of the signer matches',
            'Keine dem Signierenden bekannte Veröffentlichung passt');

    /** Every outcome of the signer's own replay, including a negative one. Shown in the order of the format. */
    function replayFields(replay: ReviewEndorsementReplay): [string, string][] {
        return [
            [t('replayedWith', 'Replayed with', 'Nachgerechnet mit'), [
                replay.implementation.name + ' ' + replay.implementation.version,
                replay.application
                    ? replay.application.application.name + ' ' + replay.application.application.version : null
            ].filter(Boolean).join(' · ')],
            [t('replayReproduced', 'Reproduced', 'Reproduziert'), matchLabel(replay.reproduced)],
            [t('replayReport', 'Report byte for byte', 'Bericht byteweise'), matchLabel(replay.reportMatches)],
            [t('replayFindings', 'Findings apart from the software', 'Befunde ohne die Software'), matchLabel(replay.findingsMatch)],
            [t('replayPolicy', 'Archived policy', 'Archivierte Richtlinie'),
                matchLabel(replay.policyMatches) + ' · ' + replay.archivedPolicyDigest],
            [t('replayManifest', 'Manifest signature at the replay', 'Manifestsignatur bei der Nachrechnung'),
                replay.manifestSignature === 'verified'
                    ? t('verified', 'Verified', 'Geprüft')
                    : t('manifestUnsigned', 'Unsigned, the package itself was not authenticated',
                        'Unsigniert, das Paket selbst wurde nicht authentifiziert')],
            [t('replayDigests', 'Report digest, packaged and replayed', 'Berichtsdigest, verpackt und nachgerechnet'),
                replay.originalReportDigest + ' / ' + replay.actualReportDigest]
        ];
    }

    function showEndorsements(part: HTMLElement, result: ReviewEndorsements, checked: boolean): void {
        const rows = part.appendChild(doc.createElement('ol'));
        for (const endorsement of result.endorsements) {
            const { claim } = endorsement;
            const row = rows.appendChild(doc.createElement('li'));
            row.setAttribute('data-signature', checked ? endorsement.signature : 'unchecked');
            const field = fieldsIn(row);
            field(t('role', 'Role', 'Rolle'), roleLabel(claim.role));
            const replay = claim.replay;
            field(t('statement', 'Statement', 'Aussage'), replay
                ? t('replayed', 'Replayed the package itself', 'Paket selbst nachgerechnet') + ' · ' + (replay.reproduced
                    ? t('reproduced', 'Reproduced', 'Reproduziert') : t('mismatch', 'Replay differs', 'Abweichung bei erneuter Prüfung'))
                : t('acknowledged', 'Acknowledged without an own replay', 'Zur Kenntnis genommen, ohne eigene Nachrechnung'));
            if (replay) for (const [label, value] of replayFields(replay)) field(label, value);
            if (claim.applicationCheck)
                applicationCheckFields(doc, t, field, claim.applicationCheck, checkLabel(claim.applicationCheck));
            if (replay && !replay.findingsMatch) {
                row.setAttribute('data-findings', 'differ');
                field(t('refusal', 'Outcome', 'Ergebnis'), t('refused',
                    'This signer did not confirm the report: its own check found something else.',
                    'Dieser Signierende hat den Bericht nicht bestätigt: Seine eigene Prüfung ergab etwas anderes.'));
                const software = softwareDifference(report.software, replay.implementation, false, options);
                if (software !== undefined) field(t('softwareNote', 'Other software', 'Andere Software'), software);
                // The stored report is bound by the signed digest, so the paths are recomputed here, not believed.
                if (endorsement.report) {
                    const { differences, truncated } = review.differencesFrom(endorsement.report);
                    for (const path of differences) row.appendChild(doc.createElement('pre')).textContent = path;
                    if (truncated) row.appendChild(doc.createElement('p')).textContent =
                        t('truncated', 'Additional differences omitted', 'Weitere Abweichungen ausgeblendet');
                }
                // No branch for a missing report: since Core 0.24.0 a refusal is only accepted
                // together with the report it refuses with, and a chain without it does not open.
                // Nothing can reach this view that would need an excuse for empty differences.
            }
            if (claim.authority) field(t('authority', 'Authority', 'Behörde'), claim.authority);
            if (claim.reference) field(t('reference', 'Reference', 'Aktenzeichen'), claim.reference);
            if (claim.claimedAt !== null) field(t('signed', 'Signed', 'Signiert'), claimed(new Date(claim.claimedAt).toISOString()));
            const signature: Record<typeof endorsement.signature, string> = {
                verified: t('endorsementVerified', 'Verified for this role', 'Für diese Rolle geprüft'),
                unknownSigner: t('unknownSigner', 'Unknown key', 'Unbekannter Schlüssel'),
                invalidSignature: t('invalidSignature', 'Invalid signature', 'Ungültige Signatur'),
                roleMismatch: t('roleMismatch', 'Key not trusted for this role', 'Schlüssel für diese Rolle nicht vertrauenswürdig')
            };
            field(t('signature', 'Signature', 'Signatur'), checked ? signature[endorsement.signature]
                : t('unchecked', 'Not checked, no local keys selected', 'Nicht geprüft, keine lokalen Schlüssel gewählt'));
            field(t('key', 'Key', 'Schlüssel'), endorsement.keyId);
            const covering = endorsement.coveringTimestamps.length + endorsement.coveringTimeRounds.length;
            field(t('covered', 'Later timestamps', 'Spätere Zeitstempel'), covering ? String(covering) : t('notCovered',
                'None. The time of this signature is not independently evidenced.', 'Keiner. Die Zeit dieser Signatur ist nicht unabhängig belegt.'));
        }
    }
    if (chain?.endorsements && supportsVerificationEndorsements()) {
        const part = section('endorsements', t('endorsements', 'Signatures about this package', 'Signaturen zu diesem Paket'));
        part.appendChild(doc.createElement('p')).textContent = t('endorsementMeaning',
            'Each signature states who said what about these exact bytes. It never makes the package more valid.',
            'Jede Signatur sagt, wer was über genau diese Bytes erklärt. Sie macht das Paket nie gültiger.');
        const trust = options.endorsementTrust;
        try {
            showEndorsements(part, review.endorsements(trust ? trust() : { endorsers: [] }), trust !== undefined);
        } catch (error) {
            part.appendChild(doc.createElement('p')).textContent = error instanceof Error ? error.message : String(error);
        }
    }

    function showTrace(row: HTMLElement, trace: MeasurementTrace): void {
        const { reading, keyDocument, sessionDimensions, balance } = trace;
        const fields = row.appendChild(doc.createElement('dl'));
        const field = (label: string, value: unknown): void => {
            fields.appendChild(doc.createElement('dt')).textContent = label;
            const text = fields.appendChild(doc.createElement('dd'));
            if (value === null || value === undefined) text.textContent = t('missing', 'Unavailable', 'Nicht verfügbar');
            else if (typeof value === 'string') text.textContent = value;
            else text.appendChild(doc.createElement('pre')).textContent = JSON.stringify(value, null, 2);
        };
        field(trace.pointer, reading);
        field(t('signatureScope', 'Session signature and scope', 'Sitzungssignatur und Geltungsbereich'),
            sessionDimensions.signature + ' · ' + sessionDimensions.signatureScope);
        field(t('keyDocument', 'Key evidence for this document', 'Schlüsselnachweis für dieses Dokument'),
            trace.keyPointer ?? trace.keyAssociation);
        if (keyDocument) {
            field(t('documentTrust', 'Document key trust', 'Schlüsselvertrauen für das Dokument'), keyDocument.status);
            field(t('sources', 'Key sources', 'Schlüsselquellen'), keyDocument.sources);
            for (const pointer of trace.proofPointers) field(pointer, reportValueAt(report, pointer));
        }
        field(t('sessionTrust', 'Session key trust', 'Schlüsselvertrauen der Sitzung'), sessionDimensions.keyTrust);
        field(t('plausibility', 'Session energy plausibility', 'Energieplausibilität der Sitzung'),
            sessionDimensions.totalEnergyPlausibility);
        field(t('balance', 'Station balance for this direction', 'Stationsbilanz für diese Richtung'),
            balance ? [trace.balancePointer, balance.budget.decision, balance.budget.reason].join(' · ') : null);
        if (trace.dccBalance)
            field(t('dccBalance', 'DCC-backed balance for this direction', 'DCC-gestützte Bilanz für diese Richtung'),
                [trace.dccBalancePointer, trace.dccBalance.budget.decision, trace.dccBalance.budget.reason].join(' · '));
        field(t('rules', 'Related decisions', 'Zugehörige Entscheidungen'), trace.decisions);
    }

    report.sessions.forEach((session, index) => {
        const section = root.appendChild(doc.createElement('details'));
        section.appendChild(doc.createElement('summary')).textContent =
            t('session', 'Session', 'Ladevorgang') + ' ' + String(index + 1) + ' · ' + session.id;
        section.appendChild(renderSessionVerificationView(session, doc, options));
        if (session.energyBalances) section.appendChild(renderReportEnergyBalances(report, index, doc, options));
        const dcc = renderReportDCCVerification(report, index, doc, options);
        if (dcc.childNodes.length) section.appendChild(dcc);
        if (!session.measurements.some(series => series.readings.length)) return;
        const traces = section.appendChild(doc.createElement('details'));
        traces.className = 'measurementTraces';
        traces.appendChild(doc.createElement('summary')).textContent = t('traces', 'Reading evidence', 'Messwertnachweise');
        traces.ontoggle = (): void => {
            if (!traces.open || traces.childNodes.length > 1) return;
            for (const trace of measurementTraces(review, index)) {
                const row = traces.appendChild(doc.createElement('details'));
                row.appendChild(doc.createElement('summary')).textContent =
                    [trace.meterId, trace.obis, trace.direction, trace.reading.timestamp, trace.reading.energy,
                        trace.reading.status].filter(Boolean).join(' · ') || trace.pointer;
                row.ontoggle = (): void => {
                    if (row.open && row.childNodes.length === 1) showTrace(row, trace);
                };
            }
        };
    });

    const log = root.appendChild(doc.createElement('section'));
    log.className = 'verificationDecisions';
    log.appendChild(doc.createElement('h4')).textContent = t('decisions', 'Decision log', 'Entscheidungsprotokoll');
    const label = log.appendChild(doc.createElement('label'));
    label.textContent = t('filter', 'Filter by rule, result or JSON Pointer', 'Nach Regel, Ergebnis oder JSON Pointer filtern');
    const filter = label.appendChild(doc.createElement('input'));
    filter.type = 'search';
    const list = log.appendChild(doc.createElement('ol'));
    const more = log.appendChild(doc.createElement('button'));
    more.type = 'button';
    more.textContent = t('more', 'More decisions', 'Weitere Entscheidungen');
    function showDecision(decision: Decision): void {
        const row = list.appendChild(doc.createElement('li'));
        const details = row.appendChild(doc.createElement('details'));
        details.appendChild(doc.createElement('summary')).textContent =
            decision.ruleId + ' v' + String(decision.ruleVersion) + ' · ' + decision.result;
        details.appendChild(doc.createElement('p')).textContent = decision.reason + ' · ' + decision.implementation;
        if (decision.operands || decision.guardBand)
            details.appendChild(doc.createElement('pre')).textContent = JSON.stringify(decision.operands ?? decision.guardBand, null, 2);
        for (const pointer of decision.evidence) {
            const target = details.appendChild(doc.createElement('details'));
            target.appendChild(doc.createElement('summary')).textContent = pointer;
            target.ontoggle = (): void => {
                if (!target.open || target.childNodes.length > 1) return;
                const text = target.appendChild(doc.createElement('pre'));
                try { text.textContent = JSON.stringify(reportValueAt(report, pointer), null, 2); }
                catch { text.textContent = t('unresolved', 'Reference unavailable', 'Referenz nicht verfügbar'); }
            };
        }
    }
    let matches = decisionLog.decisions;
    let offset = 0;
    const page = (): void => {
        const batch = matches.slice(offset, offset + 50);
        for (const decision of batch) showDecision(decision);
        offset += batch.length;
        more.hidden = offset >= matches.length;
    };
    more.onclick = page;
    filter.oninput = (): void => {
        const query = filter.value.trim().toLowerCase();
        matches = decisionLog.decisions.filter(decision =>
            [decision.ruleId, decision.result, decision.reason, ...decision.evidence].some(value => value.toLowerCase().includes(query)));
        clearElement(list);
        offset = 0;
        page();
    };
    page();

    const limits = section('limits', t('limits', 'What this report does not establish', 'Was dieser Bericht nicht belegt'));
    const notes = limits.appendChild(doc.createElement('ul'));
    for (const [en, german] of [
        ['A valid signature does not show that its key was authorized for the meter or the station.',
            'Eine gültige Signatur zeigt nicht, dass ihr Schlüssel für den Zähler oder die Station berechtigt war.'],
        ['The report does not show that a bill is correct.', 'Der Bericht belegt keine richtige Abrechnung.'],
        ['Times claimed by the producer or a signer are not independent evidence of time.',
            'Vom Ersteller oder einem Unterzeichner behauptete Zeiten sind kein unabhängiger Zeitnachweis.'],
        ['Results depend on the rules and keys chosen at the time. A replay with other rules can differ.',
            'Ergebnisse hängen von den damals gewählten Regeln und Schlüsseln ab. Eine Nachrechnung mit anderen Regeln kann abweichen.']
    ] as const) notes.appendChild(doc.createElement('li')).textContent = de ? german : en;

    const actions = root.appendChild(doc.createElement('section'));
    const status = actions.appendChild(doc.createElement('p'));
    status.setAttribute('role', 'status');
    function action(name: string, title: string, run: () => Promise<string>): void {
        const button = actions.appendChild(doc.createElement('button'));
        button.type = 'button';
        button.setAttribute('data-action', name);
        button.textContent = title;
        button.onclick = (): void => {
            const buttons = actions.querySelectorAll('button');
            for (const control of buttons) control.disabled = true;
            status.textContent = '';
            void run().then(message => { status.textContent = message; }).catch((error: unknown) => {
                status.textContent = error instanceof Error ? error.message : String(error);
            }).finally(() => {
                for (const control of buttons) control.disabled = false;
            });
        };
    }
    const save = options.onExport;
    if (save) {
        const formats: ReviewFormat[] = ['report', 'mcbor', 'decisions'];
        if (review.hasPackage) formats.push('vep');
        if (review.hasChain) formats.push('vepl');
        for (const format of formats) {
            const name = { report: 'verification.json', mcbor: 'verification.mcbor', decisions: 'decisions.json',
                vep: t('exportVEP', 'Export VEP including original files and policy', 'VEP mit Originaldateien und Richtlinie exportieren'),
                vepl: t('exportVEPL', 'Export VEPL including signatures and timestamps', 'VEPL mit Signaturen und Zeitstempeln exportieren') }[format];
            action(format, name, async () => {
                const file = review.exportFile(format);
                await save(file);
                return file.name;
            });
        }
    }
    let lastReplay: ReviewReplay | null = null;
    const settings = options.replayOptions;
    if (settings && review.hasPackage) {
        const result = root.appendChild(doc.createElement('section'));
        result.setAttribute('role', 'status');
        action('replay', t('replay', 'Replay offline', 'Offline erneut prüfen'), async () => {
            // Invalidate before acquiring settings, which can itself fail or be cancelled.
            lastReplay = null;
            clearElement(result);
            let replay: ReviewReplay;
            try {
                replay = await review.replay(await settings());
            } catch (error) {
                result.textContent = t('replayFailed',
                    'Replay did not complete. You can only acknowledge receipt until another replay completes.',
                    'Nachprüfung nicht abgeschlossen. Bis zur nächsten abgeschlossenen Nachprüfung ist nur eine Empfangsbestätigung möglich.');
                throw error;
            }
            const match = (same: boolean): string => same ? t('match', 'Match', 'Identisch') : t('different', 'Different', 'Abweichung');
            result.appendChild(doc.createElement('p')).textContent = [
                heading + ' · ' + match(replay.reportMatches),
                t('policy', 'Report policy', 'Berichtsrichtlinie') + ' · ' + match(replay.policyMatches)
            ].join(' / ');
            const software = replay.reportMatches ? undefined : softwareDifference(
                replay.originalReport.software, replay.actualReport.software, replay.findingsMatch, options);
            if (software !== undefined) {
                const note = result.appendChild(doc.createElement('p'));
                note.setAttribute('data-software', replay.findingsMatch ? 'same-findings' : 'other-findings');
                note.textContent = software;
            }
            for (const path of replay.differences) result.appendChild(doc.createElement('pre')).textContent = path;
            if (replay.truncated) result.appendChild(doc.createElement('p')).textContent =
                t('truncated', 'Additional differences omitted', 'Weitere Abweichungen ausgeblendet');
            lastReplay = replay;
            return replay.reproduced ? t('reproduced', 'Reproduced', 'Reproduziert') :
                replay.findingsMatch && replay.policyMatches
                    ? t('findingsReproduced', 'Same findings with another software version', 'Gleiche Befunde mit anderer Softwareversion') :
                t('mismatch', 'Replay differs', 'Abweichung bei erneuter Prüfung');
        });
    }
    const { endorse, requestTimestamp, onChange } = options;
    const cancelled = (): string => t('cancelled', 'Cancelled', 'Abgebrochen');
    if (onChange && review.hasPackage && supportsVerificationEndorsements()) {
        if (endorse) action('endorse', t('endorse', 'Sign this report', 'Diesen Bericht signieren'), async () => {
            const replay = lastReplay;
            const signer = await endorse({
                statement: replay ? 'replayed' : 'acknowledged', replay, packageSha512: review.packageSha512,
                preview: draft => review.endorsementPreview(draft, replay)
            });
            if (!signer) return cancelled();
            const { key, ...draft } = signer;
            // The very input the preview showed, so the signature covers what the signer saw.
            onChange(review.withEndorsement(review.endorsementInput(draft, replay), key,
                replay ? replay.actualReport : undefined));
            return t('endorsed', 'Signed', 'Signiert');
        });
        if (requestTimestamp) action('timestamp', t('requestTimestamp', 'Request an independent timestamp', 'Unabhängigen Zeitstempel anfordern'),
            async () => {
                const token = await requestTimestamp(review.timeRequest());
                if (!token) return cancelled();
                onChange(review.withTimestamp(token));
                return t('timestamped', 'Timestamp added. Check it in the long-term review.',
                    'Zeitstempel hinzugefügt. Prüfung in der Langzeitprüfung.');
            });
    }
    return root;
}

export interface EndorsementPreviewOptions extends VerificationTextOptions {
    /** Who will sign, as the host names the key, e.g. "Smartcard of the officer on duty". Shown as the host's own claim. */
    readonly signer?: string;
}

/**
 * Package 9: show exactly what will be signed, before the key is used. The preview is the payload
 * itself, so a `replayed` statement always comes with the outcome of a local replay and an
 * `acknowledged` statement says in plain words that none took place.
 */
export function renderEndorsementPreview(preview: ReviewEndorsementPreview, doc: Document,
                                         options: EndorsementPreviewOptions = {}): HTMLElement {
    const { t } = verificationTexts('endorsementPreview', options);
    const root = doc.createElement('section');
    root.className = 'endorsementPreview';
    root.setAttribute('data-section', 'endorsementPreview');
    root.setAttribute('data-statement', preview.statement);
    root.appendChild(doc.createElement('h3')).textContent = t('title', 'What you are about to sign', 'Was Sie signieren werden');
    root.appendChild(doc.createElement('p')).textContent = preview.statement === 'replayed'
        ? t('replayedNote', 'Your signature states that you replayed exactly these bytes yourself and what you found. It does not make the package more valid.',
            'Ihre Signatur erklärt, dass Sie genau diese Bytes selbst nachgerechnet haben, und was dabei herauskam. Sie macht das Paket nicht gültiger.')
        : t('acknowledgedNote', 'No replay took place. Your signature states this explicitly: you acknowledge the package without having recomputed it.',
            'Es fand keine Nachrechnung statt. Ihre Signatur erklärt das ausdrücklich: Sie nehmen das Paket zur Kenntnis, ohne es nachgerechnet zu haben.');
    const field = fieldsIn(root);
    field(t('package', 'Package', 'Paket'), preview.packageDigest);
    field(t('role', 'Role', 'Rolle'), preview.role);
    field(t('statement', 'Statement', 'Aussage'), preview.statement === 'replayed'
        ? t('replayed', 'Replayed it myself', 'Selbst nachgerechnet')
        : t('acknowledged', 'Acknowledged, not replayed', 'Zur Kenntnis genommen, nicht nachgerechnet'));
    field(t('authority', 'Authority', 'Behörde'), preview.authority ?? t('none', 'None', 'Keine'));
    field(t('reference', 'File reference', 'Aktenzeichen'), preview.reference ?? t('none', 'None', 'Keine'));
    field(t('claimedAt', 'Claimed signing time', 'Behauptete Signaturzeit'), preview.claimedAt === null
        ? t('none', 'None', 'Keine')
        : new Date(preview.claimedAt).toISOString() + ' · ' + t('claimedTime', 'claimed, not independent', 'behauptet, nicht unabhängig'));
    const check = preview.applicationCheck;
    if (check) applicationCheckFields(doc, t, field, check, check.result === 'knownRelease'
        ? t('knownRelease', 'Matches a published release', 'Stimmt mit einer veröffentlichten Version überein')
        : t('unknownRelease', 'No published release matches', 'Keine veröffentlichte Version passt'));
    if (options.signer) field(t('signer', 'Key', 'Schlüssel'), options.signer);
    const replay = preview.replay;
    if (replay) {
        const part = root.appendChild(doc.createElement('section'));
        part.setAttribute('data-section', 'previewReplay');
        part.appendChild(doc.createElement('h4')).textContent = t('replayTitle', 'Outcome of your replay', 'Ergebnis Ihrer Nachrechnung');
        const outcome = part.appendChild(doc.createElement('dl'));
        const line = (label: string, value: string): void => {
            outcome.appendChild(doc.createElement('dt')).textContent = label;
            outcome.appendChild(doc.createElement('dd')).textContent = value;
        };
        const yes = (ok: boolean): string => ok ? t('yes', 'Yes', 'Ja') : t('no', 'No', 'Nein');
        line(t('reproduced', 'Reproduced', 'Reproduziert'), yes(replay.reproduced));
        line(t('reportMatches', 'Report byte for byte', 'Bericht byteweise'), yes(replay.reportMatches));
        line(t('findingsMatch', 'Findings apart from the software', 'Befunde ohne die Software'), yes(replay.findingsMatch));
        line(t('policyMatches', 'Archived policy used', 'Archivierte Richtlinie verwendet'), yes(replay.policyMatches));
        line(t('policyDigest', 'Archived policy', 'Archivierte Richtlinie'), replay.archivedPolicyDigest);
        line(t('manifestSignature', 'Manifest signature', 'Manifestsignatur'), replay.manifestSignature === 'verified'
            ? t('verified', 'Verified', 'Geprüft')
            : t('unsigned', 'Unsigned, the package itself was not authenticated',
                'Unsigniert, das Paket selbst wurde nicht authentifiziert'));
        line(t('implementation', 'Replayed with', 'Nachgerechnet mit'), replay.implementation.name + ' ' + replay.implementation.version);
        line(t('reportDigests', 'Report digest, packaged and replayed', 'Berichtsdigest, verpackt und nachgerechnet'),
            replay.originalReportDigest + ' / ' + replay.actualReportDigest);
        if (replay.application) {
            const app = replay.application.application;
            line(t('application', 'Signing application, as it describes itself', 'Signierende Anwendung, nach eigener Angabe'),
                [app.name, app.version, app.commit].filter(Boolean).join(' · '));
        }
        if (!replay.reproduced) part.appendChild(doc.createElement('p')).textContent = t('negative',
            'Your replay differs from the packaged result. A signature over this outcome states that you could not reproduce it.',
            'Ihre Nachrechnung weicht vom verpackten Ergebnis ab. Eine Signatur über dieses Ergebnis erklärt, dass Sie es nicht reproduzieren konnten.');
    }
    return root;
}
