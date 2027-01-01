import { namedDigest, softwareDifference, verificationTexts, type VerificationTextOptions } from './verificationTexts.js';
import { fingerprintGroups, type IVerificationServiceConfig, type IVerificationServiceResult,
    type IVerificationSubmission } from './verificationService.js';
import { applicationCheckFields } from './applicationCheckView.js';
import { fieldsIn } from './domHelpers.js';

export interface ServiceNoticeOptions extends VerificationTextOptions {
    /** Called when the user confirms the request itself. Without it the notice stays a passive view. */
    readonly onSubmit?: () => void | Promise<void>;
    /** Called when the user keeps the package on this device. The report then has no service signature. */
    readonly onDecline?: () => void | Promise<void>;
}

type NoticeConfig = Pick<IVerificationServiceConfig, 'operator' | 'purpose' | 'endpoint' | 'retention' | 'keySource'> & {
    /** Thumbprint of the pinned service key, from `fingerprintOf` or `longTermKeyId`. */
    readonly fingerprint: string;
};

/**
 * Decision D6: not a consent dialog. The upload is the purpose of the request, so the notice says
 * what is sent, to whom, for what purpose and that the packages stay stored at the service. The
 * user then confirms the request itself. Who does not send the package gets a report without a
 * service signature, clearly labelled.
 */
export function renderVerificationSubmissionNotice(submission: IVerificationSubmission, config: NoticeConfig,
                                                   doc: Document, options: ServiceNoticeOptions = {}): HTMLElement {
    const { t } = verificationTexts('verificationSubmission', options);
    const root = doc.createElement('section');
    root.className = 'verificationSubmission';
    root.setAttribute('data-section', 'submissionNotice');
    root.appendChild(doc.createElement('h3')).textContent =
        t('title', 'Send for verification and signature', 'Zur Prüfung und Signatur senden');
    root.appendChild(doc.createElement('p')).textContent = t('intro',
        'The signature comes from the verification service, not from this application: a page in a browser cannot hold a key that identifies its operator. The service can only replay and sign what it receives, so the whole package leaves this device.',
        'Die Signatur stammt vom Prüfdienst, nicht von dieser Anwendung: Eine Seite im Browser kann keinen Schlüssel halten, der ihren Betreiber ausweist. Der Dienst kann nur nachrechnen und signieren, was er erhält, deshalb verlässt das ganze Paket dieses Gerät.');

    const field = fieldsIn(root);
    field(t('what', 'What is sent', 'Was gesendet wird'), t('whatValue',
        'The complete verification evidence package: the original charging records, the verification policy, the report and the decision log.',
        'Das vollständige Prüfpaket: die Original-Ladedatensätze, die Prüfrichtlinie, der Bericht und das Entscheidungsprotokoll.') +
        (submission.isChain ? ' ' + t('whatChain',
            'Signatures and timestamps that are already attached are sent along.',
            'Bereits angehängte Signaturen und Zeitstempel werden mitgesendet.') : ''));
    field(t('size', 'Size', 'Größe'), String(submission.bytes) + ' B · ' +
        String(submission.inputs.length) + ' ' + t('files', 'original files', 'Originaldateien') + ' · ' +
        String(submission.sessions) + ' ' + t('sessions', 'charging sessions', 'Ladevorgänge'));
    field(t('package', 'Package', 'Paket'), namedDigest('SHA-512', submission.packageSha512));
    field(t('operator', 'To whom', 'An wen'), config.operator);
    if (config.endpoint) field(t('endpoint', 'Endpoint', 'Endpunkt'), config.endpoint);
    field(t('purpose', 'For what purpose', 'Zu welchem Zweck'), config.purpose);
    field(t('answer', 'What comes back', 'Was zurückkommt'), t('answerValue',
        'The package with the signed statement of the service: a confirmation, or a signed refusal that binds the service’s own report if it finds something else. An independent timestamp covers that statement.',
        'Das Paket mit der signierten Erklärung des Dienstes: eine Bestätigung oder eine signierte Ablehnung, die den eigenen Bericht des Dienstes bindet, falls er etwas anderes findet. Ein unabhängiger Zeitstempel deckt diese Erklärung ab.'));
    field(t('storage', 'Storage', 'Speicherung'), config.retention ?? t('storageDefault',
        'The service keeps the packages. There is no automatic deletion for now.',
        'Der Dienst bewahrt die Pakete auf. Eine automatische Löschung gibt es vorerst nicht.'));
    field(t('fingerprint', 'Signature is checked against', 'Signatur wird geprüft gegen'),
        fingerprintGroups(config.fingerprint) + (config.keySource ? ' · ' + config.keySource : ''));

    const content = root.appendChild(doc.createElement('details'));
    content.setAttribute('data-section', 'submissionContents');
    content.appendChild(doc.createElement('summary')).textContent =
        t('contents', 'The original files that are sent', 'Die Originaldateien, die gesendet werden') +
        ' (' + String(submission.inputs.length) + ')';
    const rows = content.appendChild(doc.createElement('ol'));
    for (const input of submission.inputs) {
        const row = rows.appendChild(doc.createElement('li'));
        row.textContent = [input.name, input.mediaType, String(input.bytes) + ' B'].filter(Boolean).join(' · ');
        row.appendChild(doc.createElement('code')).textContent = ' ' + namedDigest('SHA-256', input.sha256);
    }

    const identity = submission.application;
    const claims = root.appendChild(doc.createElement('section'));
    claims.setAttribute('data-section', 'submissionIdentity');
    claims.appendChild(doc.createElement('h4')).textContent =
        t('identity', 'Identity this application claims', 'Identität, die diese Anwendung angibt');
    claims.appendChild(doc.createElement('p')).textContent = t('identityClaim',
        'The package carries this as a claim of the application. Nothing here is verified: a manipulated page can state the hashes of a genuine release. The independent replay by the service is what compensates for that.',
        'Das Paket führt dies als Angabe der Anwendung. Nichts davon ist geprüft: Eine manipulierte Seite kann die Hashes einer echten Version angeben. Dafür steht die unabhängige Nachrechnung des Dienstes.');
    const claimed = claims.appendChild(doc.createElement('dl'));
    const claimField = (label: string, value: string): void => {
        claimed.appendChild(doc.createElement('dt')).textContent = label;
        claimed.appendChild(doc.createElement('dd')).textContent = value;
    };
    if (!identity) claimField(t('application', 'Application', 'Anwendung'),
        t('noApplication', 'Not recorded (manifest v1)', 'Nicht angegeben (Manifest v1)'));
    else {
        claimField(t('application', 'Application', 'Anwendung'),
            [identity.application.name, identity.application.version, identity.application.commit].filter(Boolean).join(' · '));
        for (const component of identity.components) claimField(component.name, component.version);
        claimField(t('runtime', 'Runtime', 'Laufzeitumgebung'),
            [identity.runtime.kind, identity.runtime.description].filter(Boolean).join(' · '));
        if (identity.origin) claimField(t('origin', 'Served from', 'Ausgeliefert von'), identity.origin);
        claimField(t('artifacts', 'Delivered files', 'Ausgelieferte Dateien'), String(identity.artifacts.length));
    }
    claimField(t('manifestSignature', 'Package signature', 'Paketsignatur'), submission.manifestSignature === 'verified'
        ? t('verified', 'Verified', 'Geprüft')
        : t('unsigned', 'Unsigned. A browser package is unsigned by construction.',
            'Unsigniert. Ein Paket aus dem Browser ist bauartbedingt unsigniert.'));

    const actions = root.appendChild(doc.createElement('section'));
    actions.setAttribute('data-section', 'submissionActions');
    const status = actions.appendChild(doc.createElement('p'));
    status.setAttribute('role', 'status');
    // The host owns transport and cancellation. Never retry a possibly delivered request automatically.
    let locked = false;
    async function choose(run: () => void | Promise<void>): Promise<void> {
        if (locked) return;
        locked = true;
        const buttons = actions.querySelectorAll('button');
        for (const control of buttons) control.disabled = true;
        status.textContent = '';
        try {
            await run();
        } catch (error) {
            locked = false;
            for (const control of buttons) control.disabled = false;
            const name = error instanceof Error ? error.name : '';
            if (name === 'AbortError')
                status.textContent = t('cancelled', 'Action cancelled. Choose again.', 'Aktion abgebrochen. Bitte erneut auswählen.');
            else if (name === 'TimeoutError')
                status.textContent = t('timeout', 'Timed out. Check delivery before retrying.',
                    'Zeitüberschreitung. Prüfen Sie vor einem erneuten Versuch, ob das Paket angekommen ist.');
            else
                status.textContent = t('failed', 'Action failed. Check the result before retrying.',
                    'Aktion fehlgeschlagen. Prüfen Sie das Ergebnis vor einem erneuten Versuch.');
        }
    }
    const choice = (name: string, label: string, run: () => void | Promise<void>): void => {
        const button = actions.appendChild(doc.createElement('button'));
        button.type = 'button';
        button.setAttribute('data-action', name);
        button.textContent = label;
        button.onclick = (): void => { void choose(run); };
    };
    if (options.onSubmit) choice('submit',
        t('submit', 'Send for verification and signature', 'Zur Prüfung und Signatur senden'), options.onSubmit);
    if (options.onDecline) choice('decline',
        t('decline', 'Keep the package here, without a service signature',
            'Paket hier behalten, ohne Signatur des Dienstes'), options.onDecline);
    return root;
}

/**
 * The service's answer: the endorsement checked against the host-pinned key with its fingerprint, a
 * refusal with the returned differences, or a report without a service signature, clearly labelled.
 */
export function renderVerificationServiceResult(result: IVerificationServiceResult, operator: string,
                                                doc: Document, options: VerificationTextOptions = {}): HTMLElement {
    const { t, german } = verificationTexts('verificationServiceResult', options);
    const root = doc.createElement('section');
    root.className = 'verificationServiceResult';
    root.setAttribute('data-section', 'serviceResult');
    root.setAttribute('data-outcome', result.outcome);
    root.setAttribute('data-signature', result.signature);
    // A refusal carries a signature too, so `signed` says only that the service confirmed the findings.
    const authentic = result.signature === 'verified' && result.samePackage;
    const signed = result.outcome === 'endorsed' && authentic;
    root.setAttribute('data-signed', signed ? 'yes' : 'no');
    root.appendChild(doc.createElement('h3')).textContent = signed
        ? t('signedTitle', 'Signed by the verification service', 'Vom Prüfdienst signiert')
        : result.outcome === 'refused' && authentic
            ? t('refusedTitle', 'The verification service signed a refusal', 'Der Prüfdienst hat eine Ablehnung signiert')
            : t('unsignedTitle', 'Report without a service signature', 'Bericht ohne Signatur des Prüfdienstes');

    const field = fieldsIn(root);
    field(t('operator', 'Operator', 'Betreiber'), operator);
    field(t('expectedKey', 'Pinned service key', 'Hinterlegter Dienstschlüssel'), fingerprintGroups(result.fingerprint));
    if (result.signedBy !== null) field(t('signedBy', 'Signed with', 'Signiert mit'), fingerprintGroups(result.signedBy) +
        (result.signedBy === result.fingerprint ? ' · ' + t('sameKey', 'the pinned key', 'der hinterlegte Schlüssel')
            : ' · ' + t('otherKey', 'not the pinned key', 'nicht der hinterlegte Schlüssel')));
    const signatureLabel: Record<IVerificationServiceResult['signature'], string> = {
        verified:         t('verified', 'Verified against the pinned key', 'Gegen den hinterlegten Schlüssel geprüft'),
        unknownSigner:    t('unknownSigner', 'Signed with an unknown key', 'Mit einem unbekannten Schlüssel signiert'),
        invalidSignature: t('invalidSignature', 'Invalid signature', 'Ungültige Signatur'),
        roleMismatch:     t('roleMismatch', 'The pinned key is not trusted for the role of a service',
            'Der hinterlegte Schlüssel ist für die Rolle eines Dienstes nicht vertrauenswürdig'),
        missing:          t('missing', 'No signature for the role of a service', 'Keine Signatur für die Rolle eines Dienstes')
    };
    field(t('signature', 'Signature', 'Signatur'), signatureLabel[result.signature]);
    if (result.outcome !== 'failed' && !result.samePackage) field(t('samePackage', 'Package returned', 'Zurückgegebenes Paket'),
        t('otherPackage', 'The answer wraps other bytes than the package that was sent. It was not adopted.',
            'Die Antwort umschließt andere Bytes als das gesendete Paket. Sie wurde nicht übernommen.'));

    const claim = result.claim;
    if (claim?.replay) {
        const replay = claim.replay;
        field(t('replayedWith', 'Replayed with', 'Nachgerechnet mit'), [
            replay.implementation.name + ' ' + replay.implementation.version,
            replay.application ? replay.application.application.name + ' ' + replay.application.application.version : null
        ].filter(Boolean).join(' · '));
        const yes = (ok: boolean): string => ok ? t('yes', 'Yes', 'Ja') : t('no', 'No', 'Nein');
        field(t('findingsMatch', 'Same findings apart from the software', 'Gleiche Befunde ohne die Software'), yes(replay.findingsMatch));
        field(t('policyMatches', 'Archived policy used', 'Archivierte Richtlinie verwendet'),
            yes(replay.policyMatches) + ' · ' + replay.archivedPolicyDigest);
        field(t('reportMatches', 'Report byte for byte', 'Bericht byteweise'), yes(replay.reportMatches) + ' · ' +
            t('otherImplementation', 'another implementation never matches here', 'eine andere Implementierung trifft hier nie zu'));
        field(t('manifestSignature', 'Manifest signature at the replay', 'Manifestsignatur bei der Nachrechnung'),
            replay.manifestSignature === 'verified' ? t('verified2', 'Verified', 'Geprüft')
                : t('unsigned2', 'Unsigned, the package itself was not authenticated',
                    'Unsigniert, das Paket selbst wurde nicht authentifiziert'));
    }
    if (claim?.applicationCheck)
        applicationCheckFields(doc, t, field, claim.applicationCheck,
            claim.applicationCheck.result === 'knownRelease'
                ? t('knownRelease', 'Matches a release the service knows, as it claims',
                    'Stimmt nach Angabe des Dienstes mit einer ihm bekannten Veröffentlichung überein')
                : t('unknownRelease', 'No release known to the service matches',
                    'Keine dem Dienst bekannte Veröffentlichung passt'));
    if (claim?.authority) field(t('authority', 'Stated authority', 'Angegebene Stelle'), claim.authority);
    if (claim && claim.claimedAt !== null) field(t('claimedAt', 'Claimed signing time', 'Behauptete Signaturzeit'),
        new Date(claim.claimedAt).toISOString() + ' · ' + t('claimedTime', 'claimed, not independent', 'behauptet, nicht unabhängig'));
    if (result.reason !== null) field(t('reason', 'Message of the service', 'Meldung des Dienstes'), result.reason);

    if (result.outcome === 'refused') {
        const refusal = root.appendChild(doc.createElement('section'));
        refusal.setAttribute('data-section', 'serviceDifferences');
        refusal.appendChild(doc.createElement('h4')).textContent =
            t('differences', 'What the service found instead', 'Was der Dienst stattdessen fand');
        refusal.appendChild(doc.createElement('p')).textContent = t('refusedNote',
            'The service replayed the package and did not obtain the same findings. Its signature says so and binds its own report, which travelled in the chain. The list below is recomputed from that report here; the list itself is not signed.',
            'Der Dienst hat das Paket nachgerechnet und nicht dieselben Befunde erhalten. Seine Signatur erklärt das und bindet seinen eigenen Bericht, der in der Kette mitgeliefert wurde. Die folgende Liste wird hier aus diesem Bericht neu berechnet; die Liste selbst ist nicht signiert.');
        const software = claim?.replay && result.review
            ? softwareDifference(result.review.report.software, claim.replay.implementation, false, options) : undefined;
        if (software !== undefined) refusal.appendChild(doc.createElement('p')).textContent = software;
        // No branch for a missing report: since Core 0.24.0 an answer that refuses without its
        // report cannot be built and does not open, so such a chain never reaches this view.
        if (result.differences.length) {
            const list = refusal.appendChild(doc.createElement('ol'));
            for (const path of result.differences) list.appendChild(doc.createElement('li')).textContent = path;
            if (result.truncated) refusal.appendChild(doc.createElement('p')).textContent =
                t('truncated', 'Further differences omitted', 'Weitere Abweichungen ausgeblendet');
        } else if (result.report) refusal.appendChild(doc.createElement('p')).textContent = t('noDifferences',
            'Its report does not differ from the packaged one, although it did not confirm the findings.',
            'Sein Bericht weicht nicht vom verpackten ab, obwohl er die Befunde nicht bestätigt hat.');
    }

    const times = root.appendChild(doc.createElement('section'));
    times.setAttribute('data-section', 'serviceTimestamp');
    times.appendChild(doc.createElement('h4')).textContent =
        t('timestamp', 'Independent timestamp', 'Unabhängiger Zeitstempel');
    const time = result.time;
    if (result.timeError !== null) times.appendChild(doc.createElement('p')).textContent =
        t('timeError', 'The timestamp could not be checked', 'Der Zeitstempel konnte nicht geprüft werden') + ': ' + result.timeError;
    else if (!time) times.appendChild(doc.createElement('p')).textContent = result.outcome === 'failed'
        ? t('noTimestamp', 'None. Without an answer of the service there is no timestamp either.',
            'Keiner. Ohne Antwort des Dienstes gibt es auch keinen Zeitstempel.')
        : t('timeUnchecked', 'Not checked here: no time services are configured. Check the chain in the long-term review.',
            'Hier nicht geprüft: Es sind keine Zeitdienste konfiguriert. Prüfen Sie die Kette in der Langzeitprüfung.');
    else {
        const status = times.appendChild(doc.createElement('p'));
        status.setAttribute('data-preservation', time.preservation);
        status.textContent = t('preservation', 'Time evidence', 'Zeitnachweis') + ': ' + time.preservation;
        // A service signs and has its round stamped in the same breath, so the round that comes
        // back is seconds old and its uncertainty still reaches past this moment. Core 0.25.0
        // calls that unproven / NOT_YET_SETTLED instead of broken, and without this sentence the
        // reader would be left with the bare word "unproven" over an answer that is fine.
        if (time.timeRounds.some(round => round.reason === 'NOT_YET_SETTLED'))
            times.appendChild(doc.createElement('p')).textContent = t('notSettled',
                'Not settled yet: the time uncertainty of this round has not passed. That is not a verdict on the evidence - check again in a moment.',
                'Noch nicht abschließend belegt: Die Zeitunsicherheit dieser Runde ist noch nicht verstrichen. Das ist kein Urteil über den Nachweis - prüfen Sie gleich noch einmal.');
        const holders = time.timeRounds.flatMap(round => round.holders);
        if (holders.length) times.appendChild(doc.createElement('p')).textContent =
            t('holders', 'Attested by', 'Bestätigt von') + ': ' + holders.join(', ');
    }

    const limits = root.appendChild(doc.createElement('section'));
    limits.setAttribute('data-section', 'serviceLimits');
    limits.appendChild(doc.createElement('h4')).textContent = t('limits', 'What this signature states', 'Was diese Signatur aussagt');
    const notes = limits.appendChild(doc.createElement('ul'));
    const refusalLines: readonly (readonly [string, string])[] = [
        ['The operator of the service states that it replayed exactly these bytes and did not obtain the same findings. The refusal itself is signed.',
            'Der Betreiber des Dienstes erklärt, genau diese Bytes nachgerechnet und nicht dieselben Befunde erhalten zu haben. Die Ablehnung selbst ist signiert.'],
        ['Which of the two results is right is not settled by this signature. Replay the package yourself and compare.',
            'Welches der beiden Ergebnisse richtig ist, entscheidet diese Signatur nicht. Rechnen Sie das Paket selbst nach und vergleichen Sie.'],
        ['The report stays complete and replayable. Only the service’s confirmation is missing.',
            'Der Bericht bleibt vollständig und nachrechenbar. Es fehlt allein die Bestätigung des Dienstes.']
    ];
    const lines: readonly (readonly [string, string])[] = result.outcome === 'refused' && authentic ? refusalLines : signed
        ? [
            ['The operator of the service states that it replayed exactly these bytes with the named implementation and obtained the same findings.',
                'Der Betreiber des Dienstes erklärt, genau diese Bytes mit der genannten Implementierung nachgerechnet und dieselben Befunde erhalten zu haben.'],
            ['It is the statement of a third party, not of the authority, and it rests on that operator’s key management.',
                'Es ist die Erklärung eines Dritten, nicht der Behörde, und sie beruht auf dem Schlüsselmanagement dieses Betreibers.'],
            ['It does not state that the package was authenticated, nor that the application was unmodified, nor that a bill is correct.',
                'Sie besagt nicht, dass das Paket authentifiziert war, noch dass die Anwendung unverändert war, noch dass eine Abrechnung richtig ist.'],
            ['A signature never makes the package more valid. Replay it yourself as well.',
                'Eine Signatur macht das Paket nie gültiger. Rechnen Sie es auch selbst nach.']
        ]
        : [
            ['This report carries no statement of the verification service. It is complete and replayable all the same.',
                'Dieser Bericht trägt keine Erklärung des Prüfdienstes. Er ist dennoch vollständig und nachrechenbar.'],
            ['There is no signature without sending the package: the service can only replay and sign what it receives.',
                'Ohne Senden des Pakets gibt es keine Signatur: Der Dienst kann nur nachrechnen und signieren, was er erhält.']
        ];
    for (const [en, de] of lines) notes.appendChild(doc.createElement('li')).textContent = german ? de : en;
    return root;
}
