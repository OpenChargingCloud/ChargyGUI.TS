import { clearElement } from './domHelpers.js';
import { renderSessionVerificationView } from './sessionVerificationView.js';
import { renderReportEnergyBalances } from './evBalanceView.js';
import { measurementTraces, type MeasurementTrace } from './measurementTrace.js';
import type { IEVRenderOptions } from './evLocalization.js';
import type { ReviewDecisionLog, ReviewExport, ReviewFormat, ReviewReplayOptions, VerificationReview } from './verificationEvidence.js';

export interface ReviewViewOptions extends Omit<IEVRenderOptions, 'energyBalancePolicy'> {
    /** Host saves or shares only after an explicit click. */
    readonly onExport?: (file: ReviewExport) => void | Promise<void>;
    /** Each replay asks the host for current local trust and verification settings. */
    readonly replayOptions?: () => ReviewReplayOptions | Promise<ReviewReplayOptions>;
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
    const de = options.language?.toLowerCase().startsWith('de');
    function t(key: string, en: string, german: string): string {
        const id = 'verificationReview.' + key;
        const translated = options.localize?.(id);
        return translated && translated !== id ? translated : de ? german : en;
    }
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
    item(heading + ' SHA-256', decisionLog.reportSha256);
    item(t('policy', 'Report policy', 'Berichtsrichtlinie') + ' SHA-256', report.policySha256);
    const signature = (state: VerificationReview['manifestSignature']): string =>
        state === 'verified' ? t('verified', 'Verified', 'Geprüft') : t('unsigned', 'Unsigned', 'Unsigniert');
    if (review.hasPackage) {
        item(t('manifestSignature', 'Manifest signature', 'Manifestsignatur'), signature(review.manifestSignature));
        item(t('reportSignature', 'Report signature', 'Berichtssignatur'), signature(review.reportSignature));
        if (review.archivePolicySha256)
            item(t('archivePolicy', 'Archived policy', 'Archivierte Richtlinie') + ' SHA-256', review.archivePolicySha256);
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
        line.appendChild(doc.createElement('code')).textContent = ' SHA-256 ' + input.sha256;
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
        field(t('rules', 'Related decisions', 'Zugehörige Entscheidungen'), trace.decisions);
    }

    report.sessions.forEach((session, index) => {
        const section = root.appendChild(doc.createElement('details'));
        section.appendChild(doc.createElement('summary')).textContent =
            t('session', 'Session', 'Ladevorgang') + ' ' + String(index + 1) + ' · ' + session.id;
        section.appendChild(renderSessionVerificationView(session, doc, options));
        if (session.energyBalances) section.appendChild(renderReportEnergyBalances(report, index, doc, options));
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
        for (const format of formats) {
            const name = { report: 'verification.json', mcbor: 'verification.mcbor', decisions: 'decisions.json',
                vep: t('exportVEP', 'Export VEP including original files and policy', 'VEP mit Originaldateien und Richtlinie exportieren') }[format];
            action(format, name, async () => {
                const file = review.exportFile(format);
                await save(file);
                return file.name;
            });
        }
    }
    const settings = options.replayOptions;
    if (settings && review.hasPackage) {
        const result = root.appendChild(doc.createElement('section'));
        result.setAttribute('role', 'status');
        action('replay', t('replay', 'Replay offline', 'Offline erneut prüfen'), async () => {
            clearElement(result);
            const replay = await review.replay(await settings());
            const match = (same: boolean): string => same ? t('match', 'Match', 'Identisch') : t('different', 'Different', 'Abweichung');
            result.appendChild(doc.createElement('p')).textContent = [
                heading + ' · ' + match(replay.reportMatches),
                t('policy', 'Report policy', 'Berichtsrichtlinie') + ' · ' + match(replay.policyMatches)
            ].join(' / ');
            for (const path of replay.differences) result.appendChild(doc.createElement('pre')).textContent = path;
            if (replay.truncated) result.appendChild(doc.createElement('p')).textContent =
                t('truncated', 'Additional differences omitted', 'Weitere Abweichungen ausgeblendet');
            return replay.reproduced ? t('reproduced', 'Reproduced', 'Reproduziert') :
                t('mismatch', 'Replay differs', 'Abweichung bei erneuter Prüfung');
        });
    }
    return root;
}
