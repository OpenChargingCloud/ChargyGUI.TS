# GUI for signed verification reports: what is built, what was assumed, what is missing

Status: 17 December 2026, ChargyGUI.TS against the final ChargyCore.TS 0.24.0 (tag
`v0.24.0`, `ed388ca`; tarball `open-charging-cloud-chargy-core-0.24.0.tgz`, SHA-256
`bc24d903177f692b6bad5986591c42126b4484eeaf3df0b069e6c5b47e954904`, not yet on npm).
The first version of this document was written against an earlier 0.24.0 build; that
build settled G1 to G6 and G8, and section 3 now records how.

This records the GUI side of packages 5, 8 and 9 of the
[work plan](../../ChargyCore.TS/documentation/2026-12-16-verification-report-work-plan.md)
and, above all, every point at which the specification did not answer a question the
implementation had to answer. The gap list is the main purpose of this document.

## 1. What is built

### Package 5, completed for the final 0.24.0 format

- `replay.core` became `replay.implementation` with name and version;
  `replay.application` is a full application identity, so the name sits at
  `replay.application.application.name`.
- The role `service` has a label of its own: "Verification service, signing for its
  operator" / "Prüfdienst, signiert für seinen Betreiber".
- Every digest in an endorsement names its algorithm, so the view prints what Core signed:
  `packageDigest`, `replay.originalReportDigest`, `replay.actualReportDigest` and
  `replay.archivedPolicyDigest`, each as `SHA-256:…` or `SHA-512:…`.
- Every endorsement now shows `reproduced`, `reportMatches`, `findingsMatch`,
  `policyMatches` with the archived policy digest, `manifestSignature`, both report
  digests and, where the signer recorded one, `applicationCheck`.
- `VerificationReview.packageSha512` exposes the digest every endorsement binds, taken
  from Core (`verifyEvidenceEndorsements(...).packageSha512`), not computed here.

### Package 8, host-agnostic building blocks for the WebApp service flow

`src/verificationService.ts` and `src/verificationServiceView.ts`. The host supplies the
operator name, the purpose wording, the transport, the pinned service key and the time
service configuration. The GUI supplies the views and the checks.

- `verificationSubmission(review)` states what would leave the device: the bytes, the
  digest, the original files with their hashes, the session count, the claimed application
  identity and whether the manifest is signed.
- `renderVerificationSubmissionNotice` is the notice and confirmation of D6, in German and
  English: what is sent, to whom, for what purpose, that the packages stay stored at the
  service without automatic deletion, the fingerprint the answer will be checked against,
  and the original files by name and hash. It is not a consent dialog: the text says the
  service can only replay and sign what it receives, and the second button keeps the
  package here, without a service signature.
- `submitForEndorsement` sends through the host transport and checks the answer:
  the returned chain must wrap exactly the bytes that were sent, must not have dropped
  signatures that were sent with it, and the `service` endorsement is verified against the
  key the host pinned, never against a key from the answer.
- **A refusal is signed as well.** The transport therefore reports one answer, the archive,
  and whether it confirms is read from the signed claim: `findingsMatch` true is a
  confirmation, anything else is a refusal. An unauthenticated transport flag never decides
  what the view says.
- The differences of a refusal are recomputed locally with `verificationReportDifferences`
  from the service's own report, which travels in the chain as `endorsements/NNNN.report.json`
  and is bound by the signed `actualReportDigest`. Since the Core build of 18 December 2026
  a refusal without that report cannot be assembled and such a chain does not open, so the
  view no longer has a branch for differences it cannot show.
- `renderVerificationServiceResult` shows the verified endorsement with the fingerprint of
  the pinned key, a signed refusal as a refusal, or a report without a service signature,
  clearly labelled, including what the signature does and does not say.
- The application identity is shown as claimed by the app, never as verified, in the
  notice and in the report view.
- The time round that comes with the answer is checked against the host's configured time
  services through `reviewLongTermArchive`, which now also assesses an unsigned package and
  returns long-term report v4 (`manifest: null`). It is reported as unchecked only when the
  host configured no time services at all.

### Against the fixtures of the flow

`tests/verificationReportFlow.test.ts` checks the display against
`tests/fixtures/VerificationReportFlow/expected.json`, copied from ChargyCore.TS: the
exported report, a report checked without the meter-key trust, a tampered export that must
not open, and the four answers of a service - confirmed, refused, signed with an unknown
key, and wrapped around another package. What the GUI shows for each file is asserted
against Core's own expectations, including the v4 time assessment of an unsigned chain.

Since Core 0.24.1 the identity section and the application check each show
`applicationBuildDigest`, one value over all delivered files, so a reader can compare a
package's identity with a release by one value instead of two lists; for a confirmed package
the two print the same value, and the flow test compares it with Core's own `buildDigest`.
Its label is the question it answers - "which files this build consists of" - not its
algorithm, which the value carries anyway: a host may show a second hash of the very same
files that answers a different question, as the ChargyWebApp does when it compares the bytes
it was served with a value published per version. Both would be "a SHA-512 of this software",
and they are never the same number.
The tests take the implementation version from `verificationSoftware` rather than writing it
out: these packages are built with whatever Core is installed, and a hard-coded version turns
every Core release into a handful of failures that say nothing.

Since Core 0.25.0 three things it used to do itself are Core's:

- **`chainExtends`** answers whether a service's answer kept everything that was sent. The
  comparison `verificationService.ts` made, by endorsement position and signing key plus the
  serial digests of the time request, could not see past a time round - which hides exactly
  those serial entries - and a service answer always arrives with its round.
- **An answered package stays open.** Endorsing an archive used to throw, and a test asserted
  it; now an officer or a second service signs after the round, the next round covers that
  signature, and `position` counts on across rounds and endorsements (0, 1, 3, 5 for a chain of
  two endorsements, a timestamp, a round and one signature after it). The workaround is gone.
- **`NOT_YET_SETTLED`** replaces `broken / FUTURE_TIME` for a round whose uncertainty merely
  reaches past the evaluation time, which is how every fresh answer reads for a few
  milliseconds. It is shown as a wait, not a verdict; a stamp that really lies in the future
  stays `FUTURE_TIME` and stays broken.

A `service` endorsement with `acknowledged` no longer exists: Core rejects it, since a service
that does not replay has nothing to sign. The views need nothing for it - a service answer
without a replay cannot arrive - and `outcomeOf` says so where it reads the replay.

`ChargyCore.NET` may name itself in `software.name` and in a package identity. The views print
`report.software` and the identity's components as they come, so they need no change; what
would have broken is a test that writes a version out, which is why they read
`verificationSoftware` instead.

`tests/fixtureProvenance.test.ts` guards the copy itself. `SOURCE.json` beside the fixtures
records the source commit, the digest of every copied file and `coreBuild`, a digest over
every file of the installed `dist`; the test compares all of it with what is installed and
opens every fixture. The version number alone would not do: two Core builds carried the
number 0.24.0 and disagreed about the format of `applicationCheck`, so the fixtures of the
one stopped opening with the other while every test stayed green, because the copy and the
installed build were both from the older state. When that test fails, copy the fixtures from
ChargyCore.TS again and regenerate `SOURCE.json`; neither is edited by hand.

### Package 9, GUI part of the officer's signature

- `VerificationReview.endorsementPreview(draft, replay)` returns Core's own frozen payload
  from `previewEvidenceEndorsement`, with the same checks as signing, and
  `renderEndorsementPreview` shows it. `endorsementInput` builds the input once, so the
  preview and the signature cover the same thing by construction.
- A `replayed` statement always carries the outcome of a local replay of these exact bytes;
  without a replay the preview and the signature say in plain words that none took place.
- Key access stays with the host. The GUI never sees a private key.

## 2. Assumptions that had to be made

Each is marked in the code at the place it applies and covered by a test.

1. **The service request and response format is not specified.** `ServiceTransport` is a
   host adapter: the GUI defines two outcomes, `answered` with the archive and `failed`
   with a text, and no wire format at all. The host maps HTTP status codes, error bodies
   and content types. Whether the answer confirms or refuses is read from the signature,
   not from the transport.
2. ~~`differences` is assumed to be Core's own notation.~~ **Settled by 0.24.0:** the
   service's own report travels in the chain and `verificationReportDifferences` recomputes
   the paths locally. Nothing is assumed about a `differences` field any more, and the
   assumed field is gone from the code.
3. **The submission is the current evidence**: the `.vep` when nothing surrounds it, the
   `.vepl` chain once an endorsement or timestamp does, so an officer signature made before
   the upload is not lost. The work plan only describes the first case.
4. **The fingerprint is the COSE public key thumbprint** that Core's `longTermKeyId`
   produces, displayed in groups of eight hex digits (`fingerprintGroups`). No
   human-comparable fingerprint format is specified.
5. ~~The preview is assembled in the GUI.~~ **Settled by 0.24.0:**
   `previewEvidenceEndorsement` returns the frozen payload with the same checks as signing,
   so the GUI assembles nothing. The test that compares a preview with the claim actually
   signed stays, now as a guard that the GUI passes the same input to both.
6. **Only the last `service` endorsement counts** as the answer to this request; earlier
   ones are treated as belonging to earlier rounds.
7. **A `service` endorsement without a replay is not a confirmation.** Core allows the
   statement `acknowledged` for every role, and the flow does not say whether a service may
   answer that way. The GUI shows such an answer as a refusal rather than as a pass (see
   G22).

## 3. Specification gaps

Seven of these gaps are closed in the final 0.24.0. They are kept here with what the
answer turned out to be, because the white paper and the service specification still have
to say the same thing.

### Core format

- **G1. The timestamp of a WebApp package cannot be assessed.** D2 says the WebApp shows
  the timestamp and checks it against the configured time services, but
  `verifyLongTermEvidence` refuses any package without a trusted manifest signer
  ("Long-term verification requires a trusted manifest signer"), and a package created in
  a browser is unsigned by construction (`manifestSignature: unsigned`). There is no other
  API for authenticating a timestamp in a chain. Either Core assesses time evidence over an
  unsigned package, or the flow needs a different answer.
  **Settled in 0.24.0:** `verifyLongTermEvidence` accepts `trust: { allowUnsigned: true }`
  together with `history` and `timeQuorum` and returns report v4 with `manifest: null`. It
  dates the bytes, it does not say who produced them. The GUI calls it that way, and
  `tests/verificationReportFlow.test.ts` asserts `preserved` with the `firstProvenAt` of
  the fixtures instead of the former "unchecked".
- **G2. A serial timestamp carries no time evidence.** `appendEvidenceTimestamp` adds an
  entry, but `verifyLongTermEvidence` then reports `NO_QUORUM_PROOF` with zero time rounds:
  only `appendTimeRound` produces quorum votes. So the service's timestamp of D2 has to be
  a time round, not a serial timestamp, if anyone is to assess it. The work plan does not
  say which of the two the service produces.
  **Settled in 0.24.0:** the service appends a time round. `LongTermVerification.md` says
  so, and one time stamp service meets a quorum of `required: 1`. Note that a quorum is a
  minimum number of independent stamps, not a vote: rounds whose intervals do not overlap
  make the round `broken`.
- **G3. An RFC 3161 token can only enter the chain as a time round.**
  `appendEvidenceTimestamp` takes a COSE token from `signEvidenceTimeRequest`; an RFC 3161
  token exists only as an `ITimeToken` with `format: "rfc3161"` inside a time round, pinned
  by certificate and policy OID in the quorum. D2 picks RFC 3161 and the PTB, which fixes
  the answer to G2, but nothing states it.
  **Settled in 0.24.0:** `LongTermVerification.md` states it, under "Which form a time
  stamp takes". The white paper still has to (G20).
- **G4. Two different digests are both called `policySha256`.** The report's
  `policySha256` and the manifest's `policySha256` differ for the same package
  (`bc90de…` against `84742f…` in the test fixture), and an endorsement's
  `replay.policySha256` is the manifest one. The schema says "the policy the replay used …
  equals the packaged policy when `policyMatches`", which reads as the report's digest.
  The GUI labels it as the archived policy; the wording in Core should say which.
  **Settled in 0.24.0:** the field is called `archivedPolicyDigest`, it names its algorithm,
  and the documentation says explicitly that it is not the report's `policySha256`. The GUI
  prints the value with the prefix Core wrote. Since 18 December it writes *every* digest
  that way, the ones Core still keeps as bare hex included: the algorithm belongs to the
  value, never to the label, so the two policy digests can no longer be told apart only by
  a label a translation might change.
- **G5. No preview of an endorsement payload.** See assumption 5. A
  `previewEvidenceEndorsement(evidence, input)` in Core would let an officer see what is
  signed without the GUI reconstructing it.
  **Settled in 0.24.0:** that function exists, returns the frozen payload and applies the
  checks of signing, so a preview Core would refuse to sign throws before any key is used.
- **G6. The application identity check has no field.** Package 6 wants the service to
  record whether the claimed identity matches a published release. Endorsement format v1
  has nowhere to put it, so the app cannot show it either.
  **Settled in 0.24.0:** `applicationCheck` records `knownRelease` or `unknownRelease`, only
  for a package that carries an identity, and since the build of 18 December 2026 it carries
  the release itself and the URI and digest of the reference document. The GUI shows all of
  it as a claim of the signer, next to what it does not prove (G25 is closed with it).
- **G22. May a service answer `acknowledged`?** Core allows the statement for every role, so
  a service could sign a statement that it did not replay at all. Nothing in the flow says
  whether that is a legitimate answer, and an application has to decide what to show. The
  GUI treats it as a refusal, never as a confirmation (assumption 7).

### Service API

- **G7. Request and response format, and the error cases.** Content type, size limit,
  status codes, and how a refusal, a rate limit, an unsupported manifest version, an
  oversized package and an internal error are told apart. The GUI currently collapses
  everything that is not a signed answer or a replayed refusal into `failed` with a text.
- **G8. The shape of `differences`.** See assumption 2. Also whether the service reports
  differences in its own report or only the paths, and whether a refusal is signed at all:
  today it is unsigned, so nothing proves the service refused rather than someone in the
  middle.
  **Settled in 0.24.0:** a refusal is a signed `replayed` endorsement with
  `findingsMatch: false`, it binds the digest of the service's own report, and that report
  travels in the chain, so the differences are recomputed locally with
  `verificationReportDifferences`. The list itself is still not signed, which the view
  says.
  **Closed, 18 December 2026:** a service must always store that report. Core refuses to
  build or to open a `findingsMatch: false` endorsement without it, for every role, so an
  application never faces a refusal whose differences it cannot show. The branch and the
  test for that case are gone; the test now asserts that such a chain does not open.
- **G23. Nothing compares two chains.** "The answer kept what was sent" has to be checked by
  the application, and `createEvidenceTimeRequest`, whose digests would show it, throws once
  a time round wraps the chain - which is exactly the shape every service answer has. The
  GUI therefore compares the endorsements by position and signing key, so a dropped
  timestamp shows up as a shifted position. A `chainExtends(before, after)` in Core would be
  the honest answer.
- **G24. Is a refusal stamped too?** The fixtures stamp it, and the GUI accepts both, but
  the specification does not say whether a service fetches a time round for a refusal as
  well, nor what an application should conclude from a signed refusal with no time
  evidence.
  **Decided, 18 December 2026:** a refusal is stamped like a confirmation, and a refusal
  without time evidence is still a refusal - it says what the service found, it is only not
  dated. The GUI draws the time evidence of a refusal exactly as a confirmation's and reads
  nothing more into a missing round.
- **G9. What the service accepts.** A `.vep` only, or a `.vepl` chain with earlier
  signatures? `reproduceEvidencePackage` cannot be called on a chain; the service has to
  call `extractOriginalEvidencePackage` first and append to the chain it received. Also
  whether it must preserve earlier entries, which the GUI now checks for.
  **Partly settled in 0.24.0:** `EvidenceEndorsements.md` shows the service extracting the
  package first and appending to what it received. That it must not drop earlier entries is
  still nowhere stated, and no API checks it (G23).
- **G10. Which trust the service replays with.** The documented
  `{ trust: { allowUnsigned: true } }` throws on a package whose manifest *is* signed
  ("No trusted signer for …evidence-manifest+cbor"), so a service that accepts both has to
  branch. Not specified.
- **G11. Key rollover and revocation.** The flow pins one service key. Nothing says how a
  rollover reaches a deployed app, what an app does with an endorsement signed by a
  retired key, or how a revocation is published.
- **G12. Whether the service answers with the timestamp at all.** D2 says it fetches one
  right after signing, but not whether the answer waits for it, carries it separately, or
  may come back signed but not yet stamped.
  **Settled in 0.24.0:** the answer is the archive, with the round already in it. Whether a
  service may answer before the round is fetched is still open, and so is the refusal case
  (G24).

- **G25. Which releases `applicationCheck.reference` digests.** The endorsement carries only
  the digest of the document the service compared against, not the document. An application
  that shows `knownRelease` cannot say which list of releases that was, nor check it. Either
  the reference is published at a stable place, or the field says less than it appears to.
  **Settled, 18 December 2026:** the check now carries `release` - name, version, commit and
  the per-file digests of the release the signer matched - and `reference: { uri, digest }`.
  An application can name the build without fetching anything, and a reader who wants to
  check the claim has the address and the digest of the document. The three views say that
  the link alone proves nothing and that the digest is what pins the document.
  Two things the specification could still state in one line each: **nobody fetches that
  URI** - not Core, not the GUI, and a page should not - so a reader checks it by hand or in
  another tool; and **a package with no identity gets no check at all**, which is not the
  same as `unknownRelease`, a statement about something that was never claimed.

### Host, that is WebApp, Desktop and Mobile

- **G13. How the service key and its fingerprint reach the app.** "Through a separate
  channel" is the decision; the mechanism is open. Built into the bundle, fetched from a
  well-known URL, pinned in a release manifest, shown to the user to compare by hand? The
  GUI takes the key and an optional provenance text from the host and displays both.
- **G14. How time services are configured.** `reviewLongTermArchive` needs a full
  `LongTermVerificationOptionsV4` for an unsigned package: a long-term policy with algorithm and key history, the
  COSE time authority keys, and a quorum with TSA certificates and policy OIDs. Where a
  WebApp gets that, who updates it, and what the default is, is open. Today the GUI simply
  reports "no time services configured" when the host supplies none. A quorum of
  `required: 1` satisfies the check with a single authority, so the host also decides how
  much the word "quorum" is worth in a given deployment.
- **G15. Whether the officer's signature is timestamped.** D2 covers the service. Package 9
  leaves open whether a timestamp is fetched after an officer signs, by whom, and whether
  Desktop and Mobile may reach the network for it at all.
- **G16. Where the result of the service flow is stored.** The GUI returns a new review; it
  never saves. Whether the app keeps the signed chain, replaces the local package, or
  offers only an export is a host decision nobody has taken.
- **G17. The purpose and retention wording.** D6 lists what the notice must name but not
  the text. The GUI has a built-in default for the storage sentence and takes the purpose
  from the host, so the wording is not reviewed anywhere.

### White paper

- **G18. Section 8 needs the role `service` and what it does not say.** The signature is a
  third party's statement, it rests on that operator's key management, and it says nothing
  about whether the package was authenticated (`manifestSignature: unsigned`) or whether
  the app was unmodified.
- **G19. Section 13 should state that a refusal is signed**, and that its list of
  differences is not: the signature binds the digest of the service's own report, and the
  paths are recomputed by whoever reads the chain.
- **G20. Section 7 should say which timestamp form is used** once G2 and G3 are settled,
  and that a serial COSE timestamp alone yields no quorum.
- **G21. Section 10 should describe the case where the authority does not send the
  package**, which produces a complete, replayable report without a service signature.

## 4. PDF/A-3 (D4): what would have to be specified first

Not built. Before it can be, these points need an answer. They are not implementation
details; each changes what the document is.

**Content**

1. Which of the report's statements belong in the printed document, and in what order:
   the result per session, the result per reading, or only the summary with the digests.
2. Whether the decision log is printed at all. It has hundreds of entries for a single
   session; printing it in full makes the record unreadable, leaving it out makes the
   printed and the machine-readable record say different things.
3. Which digests appear in print: the package SHA-512, the report SHA-256, the policy
   digests (both, see G4), the input hashes.
4. How signatures are presented: role, what each one states, the fingerprint, whether a
   signature was verified and against which locally selected key - and how the document
   makes clear that "verified" depended on a key chosen by whoever printed it.
5. How the limits of the report are carried into print, so that a page pulled out of a
   case file still says what it does not prove.
6. Whether the claimed application identity is printed, and how it is marked as a claim.
7. What a report without a service signature looks like, so that it cannot be mistaken for
   a signed one, and what a refusal with differences looks like.
8. Which language, and whether a bilingual document is required for cross-border cases.

**Layout**

9. Page size, margins and whether a fixed house style exists, or whether the PTB or a
   calibration authority prescribes one.
10. Whether a header or footer must carry the case reference and the page count, and where
    the authority's own file number goes.
11. Whether tables may break across pages, and what a reading table looks like when a
    session has thousands of readings.
12. Fonts: PDF/A-3 requires embedding, which fixes the font set; a monospaced face is
    needed for digests.
13. Whether a machine-readable anchor is required on the page, for example a QR code with
    the package digest.

**Embedding**

14. Whether the `.vep` or the `.vepl` is embedded, and what happens when a later
    endorsement or timestamp is added: a new PDF, or is the old one stale.
15. The attachment's name, media type and `AFRelationship` (`Source`, `Data`,
    `Alternative` or `Supplement`), and which conformance level is targeted (PDF/A-3a, 3b
    or 3u). 3a needs tagging, which affects the whole layout.
16. Whether the embedded package must also be referenced in the document's XMP metadata,
    and with which schema.
17. The size limit: a VEP with original records can be tens of megabytes, which an
    archive or a court's e-filing system may refuse.
18. Whether the PDF itself is signed (PAdES), which D3 explicitly leaves open pending the
    answer of the calibration authorities, and if so whether the officer's endorsement and
    the PDF signature are the same act or two.
19. Where the document is produced. A browser cannot embed fonts without shipping them,
    and `D:\Coding\PDF-A3` is a separate codebase; whether the GUI, the host app or a
    service builds the document is undecided.
