import { applicationBuildDigest } from '@open-charging-cloud/chargy-core';
import { namedDigest } from './verificationTexts.js';
import type { FieldWriter } from './domHelpers.js';
import type { ReviewApplicationCheck } from './verificationEvidence.js';

/**
 * The application check of an endorsement, as every view shows it.
 *
 * Internal to this package: it is one claim rendered in three places - an endorsement in the
 * chain, the preview of what is about to be signed, and the answer of a verification service -
 * and the three must not drift apart in what they say.
 *
 * What the check is: the signer compared the application identity inside the package with a
 * reference of published releases and says what came of it. With `knownRelease` the
 * endorsement carries the release itself, so a reader sees which application and version
 * were meant without fetching anything, and Core has already checked on signing and on
 * reading that the release matches the identity in the package. All of it is the signer's
 * claim; it is worth exactly as much as the signature over it.
 */
export function applicationCheckFields(doc:         Document,
                                       t:           (key: string, en: string, german: string) => string,
                                       field:       FieldWriter,
                                       check:       ReviewApplicationCheck,
                                       resultLabel: string): void {

    field(t('applicationCheck', 'Application identity against known releases',
            'Anwendungsidentität gegen bekannte Veröffentlichungen'), resultLabel);

    const release = check.release;

    if (release)
        field(t('checkedRelease', 'Release named by the signer', 'Vom Signierenden genannte Veröffentlichung'),
              [ release.name,
                release.version,
                release.commit ?? t('noCommit', 'no commit stated', 'kein Commit angegeben') ].join(' · '));

    // A link is a promise, not evidence: whoever follows it may be served anything at all.
    // The digest is what makes the document the signer used identifiable afterwards.
    field(t('checkReference', 'Reference document', 'Referenzdokument'),
          check.reference.uri + ' · ' + check.reference.digest + ' · ' +
          t('referencePins', 'The link alone proves nothing; the digest pins the document.',
            'Der Link allein belegt nichts; der Digest legt das Dokument fest.'));

    // The same one value over the release's files as the identity section shows over the
    // package's, so the two can be compared without reading both lists.
    const buildDigest = release ? applicationBuildDigest(release.artifacts) : null;
    if (buildDigest) field(t('releaseBuildDigest', 'Which files that release consists of',
                             'Aus welchen Dateien diese Veröffentlichung besteht'), buildDigest);

    if (release && release.artifacts.length) {
        const files = field.block(t('releaseArtifacts', 'Files of that release',
                                    'Dateien dieser Veröffentlichung'))
                           .appendChild(doc.createElement('details'));
        files.setAttribute('data-section', 'releaseArtifacts');
        files.appendChild(doc.createElement('summary')).textContent =
            String(release.artifacts.length);
        const rows = files.appendChild(doc.createElement('ol'));
        for (const artifact of release.artifacts) {
            const row = rows.appendChild(doc.createElement('li'));
            row.textContent = artifact.path + ' · ' + String(artifact.bytes) + ' B';
            row.appendChild(doc.createElement('code')).textContent = ' ' + namedDigest('SHA-256', artifact.sha256);
        }
    }

}
