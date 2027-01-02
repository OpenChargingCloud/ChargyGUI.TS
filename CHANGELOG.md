# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
While the version number is below 1.0.0, breaking changes are released in minor
versions and are always listed first below.


## [Unreleased]


## [0.10.0] - 2027-01-02

### Changed

- **BREAKING (via `@open-charging-cloud/chargy-core` 0.28.0, `^0.28.0`,
  re-exported through [`src/index.ts`](src/index.ts)) — an OCMF file with
  several transactions is now several charging sessions.** Each has its own
  readings and its own result. Applications have to show every entry of
  `chargingSessions`. When some records of a file cannot be read, the record
  states the error `OCMF_RECORDS_UNREADABLE`. Reports made earlier from such
  files no longer reproduce. The runtime tree uses `@vanaheimr/dcc` 0.7.0,
  `@vanaheimr/cose` 0.21.0, `@vanaheimr/metrological-cbor` 0.16.0 and
  `@noble/post-quantum` 0.8.2, each installed once.
- **BREAKING (via `@open-charging-cloud/wwcp-poi` 0.10.0, `^0.10.0`, re-exported
  through [`src/wwcpPoi.ts`](src/wwcpPoi.ts)) — trust anchors whose URL names
  user information, an invalid host or port, or a host that is not ASCII are
  refused.** Check the anchors an application ships.
- **BREAKING — `TrustStore.listTrustSnapshot()` also returns `rejected`**, the
  stored anchors the installed WWCP/POI refuses. Own implementations or test
  doubles need the field. `listAnchors()` returns only usable anchors, and
  `trustSnapshot(id)` throws the reason for a refused one.
- A replay with another software version says so. The same findings read "Same
  findings with another software version". Different findings are not called a
  forgery, since another version can reach other findings from the same data;
  only the version that made the report can settle it. This applies to the
  report view, refused endorsements, service answers and the long-term view.
- CI no longer fails when GitHub has no macOS runner free. The macOS build runs
  as a workflow run of its own; without a runner it is skipped with a warning,
  and the reproducibility report covers Linux and Windows only. A macOS build
  that runs and fails still fails CI.

- Update the development tools: `typescript-eslint` 8.79.0, `@oozcitak/dom`
  5.2.2, `ajv` 8.21.0 and `rimraf` 6.1.7.

### Security

- **Edited records no longer show changed readings as validly signed.** Core
  0.28.0 compares the displayed value, time, unit, scale and meter of a record
  read as JSON (`.chargy`, CTR JSON) with the signed data. Original files of the
  manufacturers were not affected. It also keeps a calibration certificate or a
  deeply nested XML file from stalling the verification. See
  [`SECURITY.md`](SECURITY.md).

### Added

- [`src/sessionNotices.ts`](src/sessionNotices.ts): `sessionNotices` and
  `renderSessionNotices` show the errors and warnings Core states for a record,
  session, series and reading, apart from the results.
  `renderSessionVerificationView` includes them for live sessions, so hosts that
  use `SessionPOIPanel` need no change. Warnings such as
  `Verification_OutdatedCryptography` and `Verification_TransactionNotCompleted`
  appear as notes and do not look like a failure. A reading that differs from
  the signed data names this reason even where Core gives only the status
  `InvalidMeasurement`.
- [`src/rejectedEntryView.ts`](src/rejectedEntryView.ts) (`renderRejectedEntry`)
  and `TrustStore.stationProofSnapshot()`.
- The report view shows the number of errors of the record when there are any.
- Reports of ChargyCore.RS, and v7 reports of ChargyCore.NET, open and show the
  name of their implementation.

### Fixed

- A stored trust anchor, station proof or witness policy that the installed
  WWCP/POI refuses no longer makes the whole list fail. Usable entries keep
  working. The refused one is shown as invalid with the reason, grants no trust
  and can be deleted. Nothing is deleted or rewritten without being asked.
- A damaged entry of the local version history
  ([`src/poiObservedHistory.ts`](src/poiObservedHistory.ts)) no longer hides the
  other histories, nor blocks its own reset. It is shown with the reason and can
  be reset after a warning. Until then the checks that need it keep failing; it
  is never replaced by an empty history on its own.
  `POIObservedHistoryStore.snapshot()` returns the intact and the damaged
  entries, `list()` only the intact ones.
- A calibration certificate the record declares but nobody supplied
  (`missing-certificate`) no longer reads "No digest declared", "DCC schema:
  Invalid", "Unsigned" and "Consistent". Core fills these fields with
  placeholders when there is no document to check, so the card
  ([`src/dccVerificationView.ts`](src/dccVerificationView.ts)) now shows only
  the outcome and says that nothing could be checked. The declared digest stays
  in the list of declared certificates. This also applies to archived reports.


## [0.9.0] - 2026-12-22

### Changed

- **BREAKING** — Require Node.js 24.11.0 or later, as ChargyCore 0.27.0 and
  WWCP/POI 0.9.0 do. Both CI workflows now run on Node 24.11.0, 24 and 26.
- **BREAKING (via `@open-charging-cloud/chargy-core` 0.27.0, `^0.27.0`,
  re-exported through [`src/index.ts`](src/index.ts)) — require ChargyCore
  0.27.0 or later within 0.27.** ChargyCore 0.26.0 added PTB Digital Calibration
  Certificate (DCC v3.4.0 / D-SI v2.3.0 / `mCBOR-DCC`) verification and
  `VerificationReport` v5. ChargyCore 0.27.0 checks every declared certificate,
  with or without a DCC trust policy (an absent policy counts as an empty one;
  `dccTrust: null` switches the check off), and answers five questions per
  certificate in separate fields (`binding`, `schema`, `signature` including
  `notCheckable`, `signer`, `contentBasis`). It fills the descriptive fields of
  every schema-valid certificate, lists declared certificates in
  `declaredMeters` and through `collectSessionDeclaredDCCs`, and writes report
  v6 and decision log v2 when a session declares certificates. Missing
  laboratory keys (`DCC_NO_TRUST_ANCHORS`) are now informational with status
  `not-evaluated`; an intact signature from an unknown signer is a warning; an
  unprotected `x5chain` counts as invalid. Hand-written
  `ISessionDCCVerificationResult`, `IDCCSessionDetailSummary` and
  `IDCCVerificationResult` values need `declaredMeters` and the five fields.
  The runtime tree uses `@vanaheimr/dcc` 0.5.0, `@vanaheimr/cose` 0.20.0,
  `@vanaheimr/metrological-cbor` 0.15.0, `@noble/curves` 2.5.2 and
  `@noble/post-quantum` 0.8.1: 33 installed packages and 56 edges on Windows
  x64, 43 lockfile components excluding the GUI. Through Core 0.25.1+ the
  runtime tree also uses `file-type` 22.4.0, `strtok3` 10.10.1, `token-types`
  6.2.1 and `@tokenizer/token` 1.0.0. Core refuses an endorsement of the role
  `service` with the statement `acknowledged`, refuses to build or open a
  refusal without the signer's report, and decides through `chainExtends`
  whether a service kept every entry it was sent, time rounds included. The GUI
  no longer compares chains itself.
- **BREAKING (via `@open-charging-cloud/wwcp-poi` 0.9.0, `^0.9.0`, re-exported
  through [`src/wwcpPoi.ts`](src/wwcpPoi.ts)) — require WWCP/POI 0.9.0 or later
  within 0.9.** It keeps laboratories apart from other identities
  (`qiDigitalLaboratoryIds`); the GUI does not use these fields.
- `@noble/hashes` ^2.5.1 (was ^2.5.0); `@noble/post-quantum` 0.8.1 now accepts
  it. `@vanaheimr/cose` 0.20.0 for the tests that sign endorsements
  (development only).
- **BREAKING — `LongTermReviewOptions` and `LongTermAssessment` are unions of
  v3 and v4**, so `reviewLongTermArchive` also assesses a package without a
  manifest signature. A caller that reads `assessment.manifest` has to handle
  `null`.
- Build with TypeScript 7.1.2 and retain TypeScript 6.0.3 for typescript-eslint 8.77.0.
  Update globals to 17.15.1, rimraf to 6.1.6 and transitive development dependencies.
- Update Playwright to 1.66.1 (Chromium 161.0.8219.4) and Rolldown to 1.5.1,
  and lock Vitest's Vite at 8.4.5 (development only; Vite accepts `~1.5.0`, so
  one Rolldown copy remains).
- Enforce per-file branch-coverage gates for `dccVerificationView.ts` (90%),
  `verificationService.ts` (90%), `verificationServiceView.ts` (75%),
  `applicationCheckView.ts` (65%) and `verificationTexts.ts` (60%) in the Node
  run, 33 gates in all; the combined run inherits them ([`vitest.config.ts`](vitest.config.ts)). New tests in
  [`tests/verificationService.test.ts`](tests/verificationService.test.ts)
  cover an answer that carries no `service` endorsement (never a pass), time
  services that fail (the signature result stays, with the reason), and the
  transport's own words with and without a reason, and a structurally broken
  answer, which is reported as failed rather than thrown; branch coverage of
  the service flow rises from 64% to 93%. The catch around `chainExtends` in
  [`src/verificationService.ts`](src/verificationService.ts) is gone: `withChain`
  reads the answer first with the same reader, so a broken archive never got
  that far. The remaining branches are fallbacks no public call reaches.
- [`tests/securityAudit.test.ts`](tests/securityAudit.test.ts) fails when any
  `src/*.ts` or `dist/*.js` module other than the POI transport bridge
  ([`src/poiTransport.ts`](src/poiTransport.ts)) calls `fetch`, `XMLHttpRequest`,
  `WebSocket`, `EventSource`, `sendBeacon`, `RTCPeerConnection`,
  `importScripts` or a dynamic `import()`. POI and LiveLink requests go through
  that bridge, the verification service through the host's `ServiceTransport`;
  a direct call elsewhere would bypass the transport policy. Development only.
- Synchronize [`documentation/AUDIT.md`](documentation/AUDIT.md) and
  [`documentation/AUDIT.de.md`](documentation/AUDIT.de.md): all 59 `src/*.ts`
  modules assigned to a layer (including `dccVerificationView.ts` and the
  long-term, report and service modules), Core `^0.27.0` and POI `^0.9.0`,
  19 suites / 188 Node (199 combined) tests, 33 gates, 247 packed files, 33
  installed runtime packages (56 edges), report v5 and v6 compatibility, the
  five DCC answers, the service flow's data path and the checks added with Core
  0.25–0.27. The evidence section names Core `87fa74f6` (`v0.27.0`) and POI
  `31138a4c` (`v0.9.0`), whose npm releases clean builds of the tags reproduce
  byte for byte (SHA-1 `a4f212a8…` and `ec9df9f6…`).

### Added

- The isolated tarball check now produces CycloneDX and SPDX inventories of
  the installed consumer, verifies them against npm and publishes the dependency
  differences from the release lockfile in the CI artifact.
- **Verification report with software identity, signatures and timestamps**
  ([`src/verificationEvidence.ts`](src/verificationEvidence.ts),
  [`src/verificationReviewView.ts`](src/verificationReviewView.ts)). Requires
  ChargyCore 0.26.0 or later (`supportsVerificationEndorsements()`).
  - `VerificationReview` exposes the application identity of manifest v2
    (`application`) and the structure of a surrounding chain (`chain`).
    `openPackage` also opens a VEPL. `withEndorsement`, `timeRequest` and
    `withTimestamp` return a new review for the same run; `endorsements`
    checks each signature against locally selected keys per role. New
    export format `vepl`.
  - `renderVerificationReview` shows the software identity as claims, the
    claimed creation time apart from independent timestamps, every signature
    with role, statement, authority, file reference and coverage by later
    timestamps, and what the report does not establish. Without local keys
    signatures are listed as unchecked.
  - New host options `endorsementTrust`, `endorse`, `requestTimestamp` and
    `onChange`. The statement follows from a replay in the view: `replayed`
    with its outcome, otherwise `acknowledged`. The host chooses role, key
    and texts. Only digests are sent for a timestamp.
  - Adapted to the final 0.24.0 endorsement format: `replay.implementation`
    with name and version, `replay.application` as a full application
    identity, a label of its own for the role `service`, digests that name
    their algorithm (`packageDigest`, `originalReportDigest`,
    `actualReportDigest`, `archivedPolicyDigest`), the new `applicationCheck`
    against known releases, and `reproduced`, `reportMatches`,
    `findingsMatch`, `policyMatches` and `manifestSignature` per endorsement.
  - Every digest a view shows now carries its algorithm in the value, as an
    endorsement writes it: `SHA-256:…`, `SHA-512:…`. The label says what was
    hashed and no longer with what, so a new algorithm needs no new wording.
    This also covers the digests Core still keeps as bare hex, such as
    `reportSha256`, `policySha256`, the archived policy and the digest of every
    input and delivered file. New helper `namedDigest`.
  - An endorsement whose findings differ is shown as a refusal of its signer,
    with the differing report paths recomputed from the signer's own report
    stored in the chain (`VerificationReview.differencesFrom`).
    `withEndorsement` stores that report beside an endorsement it signs.
  - `VerificationReview.packageSha512` exposes the digest every endorsement
    binds. `withChain` adopts a chain a remote service returned and rejects
    one around any other bytes.
  - An application check shows the release the signer matched (name, version,
    commit and per-file digests) and the reference as a URI with its digest,
    with the note that the link alone proves nothing. The endorsement in the
    chain, the signing preview and a service's answer draw it through one
    internal module ([`src/applicationCheckView.ts`](src/applicationCheckView.ts)),
    so the three cannot drift apart.
  - The software identity and an application check both show Core's
    `applicationBuildDigest`, one value over all delivered files in any order,
    labelled by which files it covers. For a confirmed package the two print
    the same value.
  - A package that a service answered stays open: an officer or a second
    service can still sign after the time round, and the next round covers
    that signature.
  - A fresh time round reads "not settled yet" (`NOT_YET_SETTLED`) in the
    long-term and the service view, with the note that it is a wait and not a
    verdict. A timestamp that really lies in the future stays broken.
- **Signing preview** ([`src/verificationReviewView.ts`](src/verificationReviewView.ts)).
  `VerificationReview.endorsementPreview` returns Core's own frozen payload
  (`previewEvidenceEndorsement`) with the same checks as signing, and
  `renderEndorsementPreview` shows it in German and English. `endorsementInput`
  builds the input once, so the preview and the signature cover the same thing.
  A `replayed` statement always carries the outcome of a local replay of these
  exact bytes; without one the preview says in plain words that no replay took
  place. `ReviewSigningContext` now also carries `packageSha512` and `preview`.
- **Verification service flow**
  ([`src/verificationService.ts`](src/verificationService.ts),
  [`src/verificationServiceView.ts`](src/verificationServiceView.ts)).
  Host-agnostic building blocks for a web application that has no key of its
  own: the operator name, the purpose wording, the transport, the pinned
  service key and the time services come from the host.
  - `verificationSubmission` states what would leave the device, `submitForEndorsement`
    sends it and checks the answer, `assessServiceEndorsement` checks a chain that
    arrives through another route. The returned chain must wrap exactly the bytes
    that were sent and may not drop signatures sent with them; the endorsement is
    verified against the pinned key, never against a key from the answer.
  - `renderVerificationSubmissionNotice` names what is sent, to whom, for what
    purpose and that the packages stay stored at the service. It is not a consent
    dialog: the second button keeps the package here, without a service signature.
  - A refusal is signed too, so the transport reports one answer, the archive,
    and `ServiceResponse` has the two outcomes `answered` and `failed`. Whether
    the answer confirms is read from the signed claim, never from the transport:
    `findingsMatch` true is a confirmation, anything else a refusal. The
    differences are recomputed locally from the service's own report in the chain.
  - `renderVerificationServiceResult` shows the verified endorsement with the
    fingerprint of the pinned key, a signed refusal as a refusal, or a report
    without a service signature, clearly labelled.
  - The time round that comes with the answer is checked against the configured
    time services, for an unsigned package as well: `reviewLongTermArchive` now
    also accepts `LongTermVerificationOptionsV4` and returns long-term report v4
    with `manifest: null`.
- **PTB Digital Calibration Certificate (DCC v3.4.0 / `mCBOR-DCC`) and
  `VerificationReport` v5/v6 views**
  ([`src/dccVerificationView.ts`](src/dccVerificationView.ts),
  [`src/evSessionPanel.ts`](src/evSessionPanel.ts),
  [`src/verificationReviewView.ts`](src/verificationReviewView.ts),
  [`src/measurementTrace.ts`](src/measurementTrace.ts)).
  - `renderDCCVerificationView` and `renderReportDCCVerification` display
    ChargyCore PTB DCC verification results (`ISessionDCCVerificationResult`,
    `IDCCSessionDetailSummary`, `IVerificationReportDCC`) in English and German
    without metrological recalculation: per-meter role (`station` / `vehicle`),
    verification outcome, local trust flag, `SHA-256:…` certificate digest,
    laboratory name and code, calibration dates, cryptographic profile (hybrid
    post-quantum + classical, post-quantum, classical, unsigned), device/firmware
    binding, uncertainty consistency, operating-range violations, directional
    DCC-backed GUM energy balances (including estimated station systematic bias
    and bias-corrected residual), and 4-wire DC cable / HPC connector resistance
    checks.
  - `EVSessionPanel` renders `verificationResult.dccVerification` when present
    and remains unchanged for sessions without DCC evidence.
  - `renderVerificationReview` renders `policy.dccTrustSha256` (`SHA-256:…`),
    per-session `dccVerification` on v5 reports, and links reading traces
    (`measurementTraces`) to `/sessions/<i>/dccVerification/balances/<direction>`
    and the corresponding `Metrology.EnergyBalance` decision.
  - **Five separate answers per certificate (Core 0.27.0).** Each certificate
    shows whether it matches the declared digest (`binding`), is schema-valid
    (`schema`), carries an intact, invalid, missing or not checkable signature
    (`signature`), was signed by a configured laboratory key (`signer`), and
    whether its contents are therefore authenticated (`contentBasis`). A
    certificate without a trusted laboratory key shows a note before its
    details: what follows is what the certificate states, not authenticated,
    and grants no calibration authority. The card carries
    `data-content-basis`. Reports up to v5 have no such fields; for them only
    the combined outcome is shown, as they recorded it.
  - **Declared certificates as Core lists them.** The certificates the record
    names (`declaredMeters`: role, meter, digest, address, embedded or not) are
    listed in a section of their own, apart from the checked results. The
    address is text, never a link.
  - Each DCC finding keeps its code visible and adds the explanation the host's
    `localize` returns for it. Hosts resolve Core's bare `i18n.json` keys, which
    carry German and English texts for all 22 `DCC_*` codes; without a host
    translation only the code is shown. Systematic bias and the quantities of a
    range violation are worded in the view's language.
  - **Declared but unchecked certificates are never silent.** Since Core
    0.27.0 a certificate goes unchecked only in a report up to v5 made without
    a DCC trust policy, or when the host switches the check off with
    `dccTrust: null`. Then the EV panel and the report view list the
    certificates the record declares (`declaredDCCs`, `reportDeclaredDCCs`,
    `renderUnverifiedDCCNotice`): no check was requested, and the declared
    digest and source are not authenticated. The source is printed as text, not
    linked. With the session's record, the EV panel takes them from Core's
    `collectSessionDeclaredDCCs` and so names station meters as well; without
    it, only the vehicle meters of the EV result. `DeclaredDCC` gains an
    optional `hasInlineXml`. The change requested from Core and delivered in
    0.27.0 is described in
    [`documentation/2026-12-21-dcc-anzeige-ohne-laborschluessel.md`](documentation/2026-12-21-dcc-anzeige-ohne-laborschluessel.md).
  - The energy balance view labels a declared calibration certificate in the
    view's language (`evBalanceDccHash`, `evBalanceDccUrl`) instead of the fixed
    English "DCC Hash", shows its digest as `SHA-256:…` when well-formed, and
    also shows the declared source. The `data-field` of that row changes from
    `DCC Hash` to `evBalanceDccHash`.
  - [`tests/reportCompatibility.test.ts`](tests/reportCompatibility.test.ts) pins
    the archived report v5 ([`tests/fixtures/DCC/dc-overbilling-60kwh.v5.report.json`](tests/fixtures/DCC/dc-overbilling-60kwh.v5.report.json))
    and the v6 report of the same scenario ([`tests/fixtures/DCC/dc-overbilling-60kwh.report.json`](tests/fixtures/DCC/dc-overbilling-60kwh.report.json))
    alongside v1–v4; [`tests/dccVerification.test.ts`](tests/dccVerification.test.ts)
    checks both languages, the five answers including `notCheckable`, a report
    Core 0.27 builds without laboratory keys (`not-evaluated`, both
    certificates unauthenticated), a station certificate named from the record,
    XSS neutralization, and all 22 synced `DCC_*` entries in
    `dist/core/i18n.json`; [`tests/verificationReview.browser.ts`](tests/verificationReview.browser.ts)
    renders the v6 report in Chromium, follows a reading to its DCC-backed balance
    with real `toggle` events and keeps markup in a laboratory name as text.
  - The packed Node vectors ([`scripts/test-poi-vectors.mjs`](scripts/test-poi-vectors.mjs))
    build report v6 from Core's DCC scenario, with and without laboratory keys,
    and check its traces, decision references, JSON/mCBOR round trip and DCC
    view (development only).
- **PTB DCC fixture provenance** ([`tests/fixtures/DCC/SOURCE.json`](tests/fixtures/DCC/SOURCE.json)).
  The scenario inputs (session, two DCCs, trust policy) are copied unchanged
  from ChargyCore.TS `v0.27.0` (`87fa74f`) with their SHA-256 digests. The v6
  report is not copied: [`tests/fixtureProvenance.test.ts`](tests/fixtureProvenance.test.ts)
  rebuilds it from those inputs with the installed chargy-core and requires the
  same bytes. The v5 report Core 0.26.0 made from the same inputs stays as an
  archive under `archived`, pinned by its digest and the Core version that made
  it.
- **Shared view texts** ([`src/verificationTexts.ts`](src/verificationTexts.ts)):
  `verificationTexts` provides the built-in English and German wording of the
  verification views, overridable per namespaced key by the host.
- **Verification report flow fixtures** of ChargyCore.TS `v0.27.0` in
  `tests/fixtures/VerificationReportFlow/`, with
  [`tests/verificationReportFlow.test.ts`](tests/verificationReportFlow.test.ts)
  checking the display against their `expected.json`: the exported report, a
  report checked without the meter-key trust, a tampered export, and the four
  answers of a service. `SOURCE.json` records the source commit (`87fa74f`), the digest of
  every copied file and one digest over the installed chargy-core `dist`;
  [`tests/fixtureProvenance.test.ts`](tests/fixtureProvenance.test.ts) fails
  when the installed Core is not the build that generated them, even under the
  same version number.

### Fixed

- A failed replay or settings request clears the previous result. The next
  endorsement can only acknowledge receipt until another replay completes.
- The service notice handles thrown errors and rejected promises from either
  action, reports cancellation and timeout separately and allows a new choice
  without automatically resending the package.
- The packed consumer contract ([`scripts/consumer-contracts.mts`](scripts/consumer-contracts.mts))
  expects the long-term options and report as the union of Core's v3 and v4, as
  `LongTermReviewOptions` and `LongTermAssessment` now are. Before, it still
  required v3 alone and failed every `verify` leg in CI. Development only.
- The Chromium archive test ([`scripts/test-archive.mjs`](scripts/test-archive.mjs))
  serves every chunk of a bundle, not only the entry. Since ChargyCore's PDF
  support is loaded lazily, `dist/evidenceArchiveStore.js` bundles into several
  chunks; the test answered the request for a shared chunk with the entry's own
  code, and the import failed with a missing export. The package itself was not
  affected. Development only.
- The pinned integration builds ChargyCore.TS v0.27.0 (`87fa74f6`) instead of
  0.23.0 (`644cd348`) and WWCP/POI v0.9.0 (`31138a4c`) instead of 0.8.0
  (`20fdabe2`), in CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))
  and locally ([`scripts/test-core-poi.mjs`](scripts/test-core-poi.mjs)). The old pins
  could not satisfy `^0.27.0` and `^0.9.0`. Locally the sibling checkout must be installed at
  exactly the pinned commits; a checkout ahead of them fails the toolchain check.
  Development only.


## [0.8.1] - 2026-12-15

### Fixed

- **The session price panel says why an invalid price agreement makes the
  result invalid** ([`src/sessionPricePanel.ts`](src/sessionPricePanel.ts)):
  since WWCP/POI 0.8.0 an offer that expired before the charging start has
  `agreement: 'invalid'`, which already turned the whole result invalid, but
  no line of the panel named it; users saw "invalid" above lines that were all
  pending. An invalid agreement now gets its own ❌ line. Valid and missing
  agreements are shown as before.

### Added

- One localization key a host application supplies: `poiPriceAgreementInvalid`.
  As with earlier keys, an unlocalized key falls back to its own identifier.


## [0.8.0] - 2026-12-15

### Security

- **The supported-version floor moves to `>= 0.8.0`** ([`SECURITY.md`](SECURITY.md)).
  Releases below it allow only chargy-core 0.22.x, whose EV reconciliation accepts
  unsigned station uncertainty and declared cable and on-board charger losses as
  reference terms; 0.23.0 excludes them, and `^0.22.2` cannot install it. As with
  0.7.1, the dependency range of chargy-gui decides which verification core an
  application actually verifies with.

### Changed

- **BREAKING (via `@open-charging-cloud/chargy-core` 0.23.0 and
  `@open-charging-cloud/wwcp-poi` 0.8.0, `^0.23.0` / `^0.8.0`, re-exported through
  [`src/index.ts`](src/index.ts)) — require ChargyCore 0.23.x and WWCP/POI 0.8.x. Both use
  COSE 0.17 and Metrological CBOR 0.13. Core excludes unsigned station
  uncertainty and loss estimates when reconciling EV readings. Older v4
  reports containing excluded terms may fail validation.**
- **BREAKING — GUI report, evidence, session, balance and history types
  now expose the upstream contracts. Code that constructs partial results
  must supply the required fields. Only Core's completeness decision can
  mark a live session with readings as complete.**
- Call the dedicated POI assessment and verification APIs directly. Use
  Core's source association for merged sessions and retain the public
  capability checks for hosts.
- Show per-direction reconciliation findings alongside the declared and
  calculated results. Exercise the signed EV fixture in Node and Chromium.
- Build with TypeScript 7.0.2 and check the packed declarations with both
  6.0.3 and 7.0.2. Keep 6.0.3 for the TypeScript ESLint parser.
- Update `typescript-eslint` to 8.76.0 (development only). It still requires
  TypeScript `>=4.8.4 <6.1.0`, so `npm outdated` keeps reporting TypeScript
  7.0.2 as the latest release on purpose.
- Require `@noble/hashes` 2.5.0 or later within v2. Update the DOM test
  environment, Node types, ESLint, Playwright Core, rimraf and Rolldown.
- Test the npm releases and corresponding source commits. Preserve the price failure and the
  missed mandatory checkpoint without recording observations for that evidence.
- Multi-source POI lookups and replacements now require an unambiguous input
  association. Pass the original source digest when working with merged records.

### Added
- Per-reading evidence and decision pointers via `measurementTraces` and
  the report view, with regression fixtures for v1 through v4.
- Combined Node and Chromium coverage for concurrent IndexedDB key changes,
  signed live sessions, filtering, exports and offline replay. CI also
  installs the release tarball in a separate production consumer.
- Live verification compares the original OCMF documents with the envelope.
  Recovery checks the saved fixed price and keeps the history generation
  across updates. Report actions wait for pending saves or replay to finish.
- Separate historical role, signature, key history, time quorum, renewal
  and replay diagnostics in German and English. Show POI coverage by
  commit and statement batch, with separate integrity and authority checks.
- Exercise signed long-term evidence in the packed Node and Chromium consumers,
  including the exclusive renewal deadline and missing archive checkpoints.
- Check packed Node and Chromium consumers against both dependency sets.
  Keep verifier error codes visible in English and German diagnostics.
- Include resolved peers in both SBOMs and compare installed packages and
  dependency edges against the inventories in CI.
- Review reports v1–v4, filter decision logs, inspect JSON Pointers and
  export JSON, mCBOR and VEP. Replay packages with explicit local trust.
- Store binary archives separately from text sessions with size and digest checks.
- Add independent views for Core v3 time quorums, history and replay, and for
  WWCP/POI checkpoint renewals and witnesses.
- Separate session verification dimensions, signed document and reading counts,
  source-scoped POI evidence, exact meter key profiles and SPKI fingerprints.
- Display EV residuals, measurement uncertainty and report v4 guard-band decisions.
- Support POI 0.8 historical deadlines, checkpoint policies, diagnostic price
  assessments, resource limits and verification traces.
- Three localization keys a host application supplies for the key details of
  [`src/meterKeyProvenance.ts`](src/meterKeyProvenance.ts): `poiMeterKeyProfile`,
  `poiMeterKeySPKI` and `poiMeterLocalAuthorization`. As with the ten keys of
  0.7.0, an unlocalized key falls back to its own identifier.
- Branch-coverage gates for [`src/poiVerification.ts`](src/poiVerification.ts) (80%),
  [`src/verificationEvidence.ts`](src/verificationEvidence.ts) (75% in Node, 90%
  with Chromium) and [`src/measurementTrace.ts`](src/measurementTrace.ts) (85%),
  raising the enforced per-file gates to 28. `src/evidenceArchiveStore.ts` and
  `src/longTermReview.ts` stay outside Vitest coverage; `scripts/test-archive.mjs`
  and `scripts/test-long-term.mjs` exercise them against the compiled `dist/`.

### Fixed

- **A failed trust management write reports its cause** instead of the generic
  "Trust management operation was aborted" ([`src/trustStore.ts`](src/trustStore.ts)).
  The explicit abort of 0.7.2 is now wired through every request handler, so
  `importAnchor`, `deleteRoamingNetwork`, `saveStationProof` and
  `listStationProofs` reject with the error that caused the abort — for example
  `Invalid stored trust anchor` for a damaged record, or the quota error of the
  failed write. An application that matched the previous fixed message must read
  the cause instead; nothing is saved in either case, as before.
- `npm run test:integration` no longer depends on which `tar` comes first on
  `PATH` ([`scripts/test-core-poi.mjs`](scripts/test-core-poi.mjs)): the packed
  dependency is extracted into a POSIX path relative to the pack directory, which
  GNU tar accepts as well. Development only.
- Distinguish identity and record conflicts from failed signatures. Respect
  transaction boundaries across live OCMF series, including stops L, R, A and P.
- Keep declared residuals, raw energy differences and calculated residuals separate.


## [0.7.2] - 2026-12-10

### Changed

- **SBOM validation on Ajv 8** (`scripts/validate-sboms.mjs`, development only):
  Ajv 8.20.0 in strict mode with `ajv-formats` 3.0.1, plus `ajv-formats-draft2019`
  for `iri-reference` and `idn-email`. CycloneDX's annotation keyword `meta:enum`
  is declared, so any other unknown keyword in a schema stops the validation.
  The `$ref: keywords ignored` warnings of Ajv 6 are gone. The published package
  is unchanged.
- Development dependencies: `playwright-core` 1.65.2, `rolldown` 1.4.0,
  `typescript-eslint` 8.75.0 and `@oozcitak/dom` 5.1.0 (the tests' DOM; its
  `DOMParser` and `DOMImplementation` are unchanged since 3.0.1, and 5.x needs
  Node.js 22, which Chargy requires anyway). `npm audit` reports no
  vulnerabilities. The published package is unchanged by all of this.

### Fixed

- **`TrustStore.importAnchor` aborts explicitly** when the existing record is
  damaged or the write fails (e.g. storage quota exhausted)
  ([`src/trustStore.ts`](src/trustStore.ts)). The request handler let the
  exception escape, so the browser aborted the transaction itself, logged an
  uncaught exception and the caller saw only "Uncaught exception in event
  handler.". Nothing was saved and no trust was granted before either; now the
  import rejects with "Trust management operation was aborted", like the other
  writes. [`scripts/test-archive.mjs`](scripts/test-archive.mjs) checks both
  cases in Chromium against the compiled `dist/`.


## [0.7.1] - 2026-12-09

### Security

- **chargy-core 0.22.2** (`^0.22.1` → `^0.22.2`, re-exported through
  [`src/index.ts`](src/index.ts)). A forged charge transparency record read as
  JSON could show a changed meter value as validly signed: the EDL40 and PCDF
  verifiers took the `validationStatus` the document carries in the record as
  the reading's result, and a BSM reading's displayed value was not compared
  with the signed RCR. Both now verify the document's `raw` signed data again
  and require the reading shown to be one that document signs; a reading that
  does not match is `InvalidMeasurement` or `InvalidSignature`, a document
  without `raw` is `Unvalidated`. OCMF sessions read as CTR JSON, which were
  silently `Unvalidated` since core 0.21.1, are verified again from the
  original document of each reading, and every reading shows the pagination
  counter of the document that signs it. This continues what 0.4.2 began:
  nothing a record states about its own verification is taken over.
- The supported-version floor is raised to `^0.22.2`, because core supports
  only 0.22.2 and later for security updates and will not backport. `^0.22.1`
  did resolve to 0.22.2 for a fresh installation, but still admitted the
  affected 0.22.1 — an application with a lockfile written earlier kept it.
- [`SECURITY.md`](SECURITY.md) now states `>= 0.7.1` as supported, with the
  reason, and no longer the long-stale `0.4.x`. Since
  [`src/index.ts`](src/index.ts) re-exports the verification core, the floor
  of chargy-gui decides which core an application verifies with.

chargy-gui's own source is unchanged: the declarations of 0.22.2 only add
(`sameDecimalValue` and two private methods), and nothing in `src/` reads a
verification status of its own.


## [0.7.0] - 2026-12-09

### Added

- **The source of a measurement key and the trust of its certificate chain are
  shown** ([`src/meterKeyProvenance.ts`](src/meterKeyProvenance.ts),
  `renderMeterKeyProvenance`, `meterSourceLabelKeys`,
  `certificateTrustLabelKeys`), in the key details of
  [`src/sessionMeterKeyView.ts`](src/sessionMeterKeyView.ts) and per binding in
  [`src/historicalSessionPanel.ts`](src/historicalSessionPanel.ts). This closes
  the known limitation of 0.6.0: the views now say which meter a key belongs to
  (`meterSource`) and how far its X.509 chain was trusted
  (`certificateTrust`), and where a chain exists, its length, its validity
  window and every certificate thumbprint. The rendered section carries
  `data-meter-source` and `data-certificate-trust`, each row the same, so a
  host application can style the states without parsing text.
- Ten localization keys a host application supplies: `poiMeterSource`,
  `poiMeterSourceEVSEMeter`, `poiMeterSourceStationMeter`,
  `poiMeterSourceChargingStation`, `poiMeterCertificateTrust`,
  `poiMeterCertificateTrustNone`, `poiMeterCertificateTrustChainVerified`,
  `poiMeterCertificateTrustCAAnchored`, `poiMeterCertificateChain` and
  `poiMeterCertificateValidity`. An unlocalized key falls back to its own
  identifier, as every other key does, so a host that has not added them yet
  keeps working.
- A branch-coverage gate of 100% for `src/meterKeyProvenance.ts`
  ([`vitest.config.ts`](vitest.config.ts)), with
  [`tests/layerBCModules.test.ts`](tests/layerBCModules.test.ts) covering every
  key source, every certificate trust state, a verified chain with two
  thumbprints and a validity window open at either end.

### Changed

- `certificateTrust: 'none'` is stated as a fact, not as a warning, and does
  not change the state of the view. chargy-gui asks wwcp-poi for no
  certificate chain (`requireCertificateChain` is not passed), so a key
  without one is the normal case and no verdict of the GUI's own is invented.
  `meterSourceLabelKeys` and `certificateTrustLabelKeys` are exhaustive
  `Record`s: a source or a trust state added by a later wwcp-poi fails the
  build here instead of reaching a view as a raw identifier.


## [0.6.0] - 2026-12-09

### Changed

- **BREAKING (via `@open-charging-cloud/wwcp-poi` 0.7.0, `^0.7.0`, re-exported
  through [`src/wwcpPoi.ts`](src/wwcpPoi.ts)) — a verified measurement key
  names its certificate trust and its source.** `MeasurementPublicKey` now
  carries `certificateChain` and `certificateThumbprints`, and optionally
  `certificateNotBefore`/`certificateNotAfter`;
  `VerifiedMeterKeyBinding` and `HistoricalMeterKeyBinding` carry
  `meterSource` (`'evse-meter'`, `'station-meter'`, `'charging-station'`),
  `signatureMethods` and `certificateTrust` (`'none'`, `'chain-verified'`,
  `'ca-anchored'`). All of them are required. An application that builds such
  an object itself — a test fixture, a mock verifier, a stored binding read
  back as a typed object — must supply them. Bindings of the same meter and
  the same key from different sources are different identities now.
  `verifyMeterKey` and `verifyHistoricalMeterEvidence` additionally accept
  `meterSource`, `signatureMethod`, `trustedCertificates`,
  `requireCertificateChain` and `acceptedCertificateAlgorithms`; all are
  optional, and chargy-gui passes none of them, so X.509 chains of
  measurement keys are parsed but no chain is required.
- **BREAKING (via wwcp-poi 0.7.0) —
  `SessionPriceVerification.customerConsent` is a `CustomerConsentStatus`**,
  no longer always the literal `'not-proven'`. chargy-gui neither reads nor
  renders it; an application that narrowed on the literal must widen.
- **BREAKING (via wwcp-poi 0.7.0) — commits, epochs and attestations are read
  as WWCP_POI3 writes them.** A commit signature may name the change set
  signatures it covers (`commitSignature/v2`); an epoch's profiles, the link
  to the epoch before and the counting of evidence-record signatures follow
  `SPECIFICATION.md` 5.4, 11.3 and 14.13 as written. Material that wwcp-poi
  0.6.0 accepted can therefore be refused, a history takes branches it
  refused before, and the wording of many refusals changed. An application
  that asserts on refusal texts, or that keeps verified POI material from
  0.6.0 in its own store, has to re-verify it. chargy-gui stores no trust
  verdicts (`POIObservedHistoryStore` keeps observations, not verdicts) and
  asserts on no refusal text.
- **New verification surface of wwcp-poi 0.7.0** reaches applications through
  the single-instance re-export: branching histories with a quorum head
  (`selectCanonicalHead`), charging tariff offer proofs, session cost
  calculation, customer consent, QI-Digital bundles, status statements, trust
  lists, absence proofs, archive redaction, checkpoint evidence records and
  epoch recovery. chargy-gui itself renders none of them yet.
- `@open-charging-cloud/chargy-core` `^0.22.0` → `^0.22.1`. A dependency
  patch only: core takes `@vanaheimr/cose` 0.16.1 instead of 0.15.1, which
  verifies Ed25519 strictly by RFC 8032 rather than by ZIP-215 — but core
  imports only structural and key helpers from cose (`CoseSign1`, `CoseKey`,
  `DerReader`, `isOnCurve`, `oidOfCurve`, the `KEY_TYPE_*` constants) and
  verifies EdDSA itself, already by RFC 8032. Neither core build calls
  `eddsaVerify`.
- **Ed25519 of the POI path is verified strictly by RFC 8032 now.** wwcp-poi
  is the dependency that calls cose's `eddsaVerify` and `mldsaVerify` — for
  trust anchors, key statements, charging station proofs, checkpoints, price
  statements and trust transitions — and 0.7.0 takes cose `^0.16.1`, so these
  no longer verify by ZIP-215. A signature an RFC 8032 signer made still
  verifies; a non-canonical one no longer does.
- Every shared cryptographic package is installed exactly once again:
  `@vanaheimr/cose` 0.16.1, `@noble/curves` 2.5.0, `@noble/hashes` 2.5.0 and
  `@noble/post-quantum` 0.8.0, with no nested duplicates. Between
  chargy-core 0.22.1 and wwcp-poi 0.7.0, cose was briefly installed twice
  (0.16.1 under chargy-core, 0.15.1 for wwcp-poi), which also affects an
  installation of chargy-gui 0.5.0, whose `^0.22.0` resolves to
  chargy-core 0.22.1.
- `chargy-gui`'s own source is unchanged; its typecheck, lint, test suite,
  archive migration test in Chromium, both SBOM schemas and the two-pass
  reproducible build all pass against chargy-core 0.22.1 and wwcp-poi 0.7.0.

### Fixed

- Two test fixtures ([`tests/historicalSessionPanel.test.ts`](tests/historicalSessionPanel.test.ts),
  [`tests/layerBCModules.test.ts`](tests/layerBCModules.test.ts)) build a meter
  key binding by hand and now supply the fields wwcp-poi 0.7.0 requires
  (`meterSource: 'evse-meter'`, `signatureMethods: ['ECDSA-secp256r1']`,
  `certificateTrust: 'none'`, `certificateChain: []`,
  `certificateThumbprints: []`).

### Known limitations

- [`src/sessionMeterKeyView.ts`](src/sessionMeterKeyView.ts) does not display
  `certificateTrust` or `meterSource` yet, so the view does not yet say
  whether the X.509 certificate chain of a measurement key was verified
  (`'chain-verified'`, `'ca-anchored'`) or absent (`'none'`), nor which meter
  a key belongs to. The values are verified by wwcp-poi and present on every
  binding; only the presentation is missing.


## [0.5.0] - 2026-12-09

### Changed

- **BREAKING (via chargy-core 0.22.0, `^0.22.0`, re-exported) — `Ed25519ctx`
  needs a non-empty context.** Signing or verifying with `Ed25519ctx` and no
  `context`, or an empty one, now throws a `TypeError`, and a signed JSON
  message whose `Ed25519ctx` signature carries no `context`/`contextHEX`
  verifies as `InvalidSignature`. Signatures that were made with an empty
  context can no longer be verified. An application that signs through the
  re-exported core must pass a non-empty `context` (for example
  `"ChargyCore/session-signature/v1"`) or sign with `Ed25519`.
- **BREAKING (via chargy-core 0.22.0) — a malformed charge transparency record
  is reported instead of imported.** `IsAChargeTransparencyRecord` now checks
  the record's shape: `chargingSessions` must be an array of objects with a
  string `@id`, `begin` and `end` must be strings when present, and a
  record-level `begin` is no longer required. Such a file ends as
  `InvalidSessionFormat`; in a batch import it lands in `invalidDataSets` under
  its file name while the valid records are still merged.
- Every Noble package is installed exactly once again: `@noble/curves` 2.5.0,
  `@noble/hashes` 2.5.0, `@noble/post-quantum` 0.8.0 and `@vanaheimr/cose`
  0.15.1, with no nested duplicates left in the tree.
- `chargy-gui` itself is unchanged. It neither signs nor calls
  `IsAChargeTransparencyRecord`, and its single `BuildMeasurementDetails()`
  call passes the original reading rather than a copy, so the non-enumerable
  links introduced in chargy-core 0.21.0 stay intact. Typecheck, lint, the test
  suite, the archive migration test in Chromium, both SBOM schemas, and the
  two-pass reproducible build all pass against 0.22.0.


## [0.4.2] - 2026-12-05

### Security

- **chargy-core 0.21.1** (`^0.21.1`, re-exported). A charge transparency record
  read as JSON no longer brings its own verification results along. Before,
  a CTR JSON with an OCMF session whose readings claimed
  `"result": { "status": "ValidSignature" }` — with no signature, no key and
  no OCMF document — was shown as a valid session; it is now `Unvalidated`.
  Readings nothing verified, such as the station readings of a CTR-EV
  record whose session names no signature format, no longer show a stored
  result either. chargy-gui itself is unchanged.


## [0.4.1] - 2026-12-04

### Fixed

- **`dist/core/package.json` named the wrong chargy-core.** The 0.4.0
  package on npm was built from a checkout whose `node_modules` still held
  chargy-core 0.20.0. Its `dist/core/package.json` therefore stated 0.20.0,
  although chargy-gui 0.4.0 depends on and runs 0.21.0. The apps read the
  core version they display from that file. Every other file of 0.4.0 matches
  a clean build. 0.4.1 is that clean build.
- [`scripts/sync-core-assets.mjs`](scripts/sync-core-assets.mjs) now stops the
  build when the installed chargy-core is not the version `package-lock.json`
  names, so a stale `node_modules` can no longer produce a package.


## [0.4.0] - 2026-12-04

### Changed

- **BREAKING — `@open-charging-cloud/chargy-core@^0.21.0`** (re-exported via
  [`src/index.ts`](src/index.ts)). In a verified record, the links to parents
  and verifiers are no longer enumerable properties. That covers
  `chargingSession.ctr` and `.method`, `measurement.chargingSession`,
  `measurementValue.measurement` and `.method`, and the meter, EVSE and
  charging-station back-links. They read and write as before, but
  `JSON.stringify`, object spread and `Object.keys` no longer see them.
  A copy made with `{ ...value }` that is handed to `BuildMeasurementDetails()`
  must carry `measurement: value.measurement` explicitly. Nothing in
  chargy-gui itself copies records that way.

### Fixed

- Through chargy-core 0.21.0:
  - SVG QR codes with only a `viewBox` are read in every browser.
  - `<values xmlns="">` (SAFE) verifies in Firefox, as it does elsewhere.
  - A verified record no longer serialises to hundreds of megabytes: KEBA,
    with 285 readings, went from 238 MB to 771 KB.


## [0.3.0] - 2026-12-04

### Added

- **CTR-EV Vehicle Verification Views & Dual-Custody CTR Merge UI (M3):**
  - [`src/evLocalization.ts`](src/evLocalization.ts): `resolveEVLabel()` with
    built-in EN/DE fallbacks and `resolveI18NString()` for localized CTR-EV
    descriptions.
  - [`src/evVerificationViews.ts`](src/evVerificationViews.ts): XSS-free
    metrological renderers for EV measurement series (uncertainties, uptime,
    hash-chain & countersignature badges, calibrated vs. unverified sensor
    notices, `independentOfEVSE = false` alert), clock comparison time series
    and mid-session clock-step alerts, signed EV confirmations (`accepted`,
    `rejected`, `acknowledged`), scheduled signed meter reading requests,
    station vs. vehicle V2G energy reconciliation, and Control Pilot events.
  - [`src/evSessionPanel.ts`](src/evSessionPanel.ts): drop-in `EVSessionPanel`,
    `renderEVSessionSummaryBadge()`, and `renderDualCTRMergeView()` surfacing
    proven (`invalid`) vs. unproven (`warning`) omitted vehicle rejections
    (`DUAL_CTR_OMITTED_REJECTION` / `DUAL_CTR_OMITTED_REJECTION_UNPROVEN`),
    station meter reading conflicts (`DUAL_CTR_STATION_READING_CONFLICT`), and
    confirmation conflicts (`DUAL_CTR_CONFIRMATION_CONFLICT`), while staying
    completely empty for station-only CTRs.
  - [`tests/evSessionPanel.test.ts`](tests/evSessionPanel.test.ts): DOM-safe
    Vitest suite (including XSS neutralization checks) and 3 new CTR-EV
    branch-coverage gates in `vitest.config.ts` (**20 per-file gates total**).
- **Packed-consumer CTR-EV verification:** `scripts/test-packed-consumer.mjs`
  now also exercises `EVSessionPanel`, `renderDualCTRMergeView`,
  `resolveI18NString`, and `reconcileDualCTRs` against the real packed `.tgz`.

### Changed

- Upgrade `@open-charging-cloud/chargy-core` to `^0.20.0` (CTR-EV verification,
  mCBOR/COSE, deduplicating `@vanaheimr/cose` to `0.15.0`) and
  `@open-charging-cloud/wwcp-poi` to `^0.6.0`.
- Upgrade `scripts/generate-sbom.mjs` to root-graph dependency resolution
  (`resolveLockPackagePath`, `--out-dir`) matching `ChargyCore.TS@0.20.0` so
  optional runtime dependencies are never dropped when also referenced by dev
  tooling.
- Increase `reproducible-build-matrix` timeout in `.github/workflows/ci.yml`
  from 15 to 30 minutes to absorb GitHub macOS arm64 runner queue times.
- Synchronize `SECURITY.md` (`0.3.x` supported), `documentation/AUDIT.md`, and
  `documentation/AUDIT.de.md` (all 43/43 `src/*.ts` modules, 20 coverage gates,
  183 packed files).


## [0.2.1] - 2026-12-01

### Added

- Bilingual PTB (**EU MID / WELMEC 7.2 / PTB-A 50.7**), **EU CRA**, and
  **EU NIS2** audit guides matching `ChargyCore.TS`: English in
  [`documentation/AUDIT.md`](documentation/AUDIT.md) and German in
  [`documentation/AUDIT.de.md`](documentation/AUDIT.de.md) (both shipped in the
  npm tarball).
- Vendored, SHA-256-pinned CycloneDX 1.6 and SPDX 2.3 JSON schemas under
  `schemas/` (not shipped in the npm tarball) so `npm run sbom:validate` runs
  100 % offline and verifies schema integrity on both local and `--remote` runs.
- Enforced **17 per-file branch-coverage gates** (`npm run test:coverage` via
  `@vitest/coverage-v8` in `vitest.config.ts` and CI job `supply-chain-audit`)
  covering all 3 Layer-A modules (`80–100 %`), all 8 Layer-B modules
  (`85–100 %`), and 6 pure-logic Layer-C modules (`75–95 %`).
- Cross-OS reproducible-build verification (`scripts/compare-cross-os-builds.mjs`,
  `npm run verify:cross-os`) with `reproducible-build-matrix` (Linux, Windows,
  macOS) and `reproducible-build-compare` jobs in `.github/workflows/ci.yml`,
  plus uncompressed `.tar` digests, SRI integrity, and `TARBALL-SHA{256,512}SUMS.txt`.
- Packed-tarball consumer test (`scripts/test-packed-consumer.mjs`,
  `npm run test:consumer`): packs the real `.tgz`, verifies embedded
  `sourcesContent` in all 40 `.js.map` files, compiles a strict `NodeNext`
  (`skipLibCheck: false`) TypeScript consumer across all package exports, and
  executes it in Node.
- Expanded Layer-A, Layer-B, and Layer-C test suites (6 suites / 42 tests):
  - `tests/layerBCModules.test.ts`: direct unit tests for `browserFiles`,
    `roamingNetworks`, `anchorKeyTrust`, `trustAnchorPreview`,
    `trustAnchorData`, `stationProofData`, `sessionPriceData`,
    `pricePublicationData`, `sessionPOIData`, `sessionMeterKeyView`,
    `poiConsistencyView`, `MemoryPOIObservedHistory`, and `MemoryWitnessPolicy`.
  - `tests/measurementDetailsRenderer.test.ts`: full coverage of
    `renderMeasurementValueDetails` (including superseded concurrent render &
    rejection discarding), hover links, OCMF toggle & edge variants,
    preformatted/text/`derXY`/`derRS`/`plain` formats, safe intro substitution,
    `onShowPKIDetails` signer forwarding, and non-empty default header
    restoration.
  - `tests/sharedComponents.test.ts` & `tests/poiIntegration.test.ts`: full
    coverage of `poiURLs`, `securityFingerprint`, `securityFingerprintView`
    clipboard states, `poiTransport` (`Content-Length`/streaming/bodyless),
    `liveLinkTrust` (IPv4-in-IPv6/NAT64, lifecycle, month-end clamping), and
    valid/duplicate RFC-9052/9679 COSE Ed25519 keys in `trustedPublicKeys`.
  - `tests/historicalSessionPanel.test.ts`: non-empty `bindings` rendering via
    `ownerDocument`, `identity-conflict`/`record-conflict` signature states, and
    fully verified state.
  - `tests/securityAudit.test.ts`: expanded to 11 forbidden HTML/execution sinks
    checked across both `src/*.ts` and compiled `dist/*.js`, byte-for-byte
    verification of `dist/core/*` against `@open-charging-cloud/chargy-core`,
    and multibyte UTF-8 `policySnapshot` ceiling checks.

### Changed

- Set `"newLine": "lf"` in `tsconfig.build.json` so emitted `.js`/`.d.ts` files
  are byte-for-byte identical across Linux, Windows, and macOS.
- Raise `@open-charging-cloud/chargy-core` dependency to `^0.19.2`.
- Reorder `npm run verify` to `typecheck && lint && build && test` so compiled
  `dist/` security and core-asset checks execute on every run.
- `scripts/test-archive.mjs` now exercises IndexedDB migration, pagination, and
  integrity directly against the compiled `dist/sessionEvidenceStore.js`
  artifact instead of re-bundling `src/`.
- Harden `.github/workflows/ci.yml` and `.github/workflows/nightly.yml` with
  explicit `permissions: { contents: read }`, commit-SHA-pinned GitHub Actions,
  and Windows reproducible-build verification.
- Synchronize `SECURITY.md` (`0.2.x` supported) and `documentation/AUDIT.md`
  with all v0.2.x tests, scripts, and supply-chain guarantees.
- Patch transitive devDependency `cross-spawn` (`GHSA-ghv9-86vm-4v8m`, 0
  vulnerabilities in `npm audit`).

### Fixed

- `src/measurementDetailsRenderer.ts`: use single-pass function-replacer
  substitution in `renderIntro` (avoiding `$&` / double-substitution hazards),
  forward signer metadata to `onShowPKIDetails(sig)`, and set `data-state` /
  `aria-hidden="true"` cleanly on verification badges and icons.
- `src/historicalSessionPanel.ts`: pass `this.root.ownerDocument` to
  `renderSecurityFingerprint(...)` (fixing `ReferenceError: document is not
  defined` in non-browser DOM environments when `bindings` is non-empty) and
  classify `identity-conflict` / `record-conflict` with invalid signatures as
  `invalid` on the signature row.
- `src/sessionEvidenceStore.ts`: guard `onupgradeneeded` object-store/index
  creation idempotently with `contains()`, abort migration on `cursor.onerror`,
  normalize `listPage()` rows defensively via `summary(...)`, and measure the
  2 MiB `policySnapshot` limit in UTF-8 bytes consistently with `document`.
- `src/trustManagement.ts`: check `generation === this.generation` in archive
  pagination error handling, use `this.root.ownerDocument` for archive cards and
  export links, extend `URL.revokeObjectURL` delay to 60 s, and place raw
  exception diagnostics inside `<details>`.


## [0.2.0] - 2026-11-30

### Added

- **Paginated, lazily verified session evidence archive:** `SessionEvidenceStore`
  keeps a dedicated `summaries` object store with a `byTime` index
  (`['savedAt', 'id']`) and exposes `listPage(before?, limit = 25)` returning a
  `SessionEvidencePage` (`entries` plus an optional `next` cursor) as well as
  `get(id)`, which re-validates the stored original on every access and rejects
  records whose identity hash no longer matches the primary key. New exported
  types: `SessionEvidenceSummary`, `SessionEvidenceCursor`,
  `SessionEvidencePage`. `list()` remains available for callers that explicitly
  want every verified original.
- Trust management archive view renders one page of 25 entries at a time behind
  a "next" button and verifies an original only when it is actually opened,
  exported, or its policy snapshot is expanded. A damaged record now marks its
  own card (`data-state="invalid"`) with the failure reason instead of making the
  whole archive list fail.
- `npm run sbom:validate` ([`scripts/validate-sboms.mjs`](scripts/validate-sboms.mjs))
  validates the generated CycloneDX 1.6 and SPDX 2.3 documents against their
  pinned upstream schemas, including fully offline validation from a local
  schema directory.
- [`scripts/test-archive.mjs`](scripts/test-archive.mjs) exercises the IndexedDB
  v1 to v2 migration, cursor pagination, and per-record integrity checks in
  headless Chromium (`playwright-core`), and runs as part of CI.
- Two new localization keys that embedding applications must provide:
  `nextItemLabel` and `documentSignaturesNotVerifiedLabel`.

### Changed

- **IndexedDB schema version 2 with in-place migration:** opening an existing
  version 1 database creates the `summaries` store and backfills it from
  `sessions` via cursor. The primary key of an already damaged version 1 record
  stays available so it can still be inspected and deleted.
- Historical session panel reports three verification states (valid, invalid,
  warning) instead of two: an invalid meter signature is now distinguished from
  one that was never verified, and identity conflicts, record conflicts, key
  conflicts, unsupported verification methods, and expired evidence are surfaced
  as separate rows. Empty reading or version sets count as unproven rather than
  valid.
- `HistoricalSessionPanel` renders into `root.ownerDocument` instead of the
  global `document` and sets `data-state` / `data-action` through
  `setAttribute`, so it also works in detached and secondary documents.
- Reproducible-build verification compares the SHA-512 digest of the packed npm
  tarball across two clean builds and records per-file checksums of the packed
  contents, instead of walking `dist/` file by file.
- CI additionally installs Chromium, runs the archive migration test, validates
  both SBOMs against the official release schemas, and uploads
  `artifacts/*.tgz` with the audit artifacts.
- Raised the `@open-charging-cloud/chargy-core` requirement to `^0.19.1`
  (concurrent import isolation, Alfen signed scale byte and 64-bit meter
  readings, CTR merge fixes, NodeNext-compatible bundled declarations).

### Fixed

- The measurement details dialog is fully reset between renders: value, info and
  error containers are cleared, default parent headers are restored instead of
  staying permanently overwritten, the signer list is cleared, and inline buffer
  styling is reset. Fields from a previously inspected measurement can no longer
  remain visible.
- Concurrent `renderMeasurementValueDetails` calls no longer interleave. Each
  render claims the target dialog with a token, and a superseded render discards
  its result — including a thrown error — instead of writing into the dialog.
- Reproducible-build verification extracts the packed tarball from inside its
  own directory, so a Windows drive letter in the path is no longer read as a
  remote host by GNU tar (MSYS/Git Bash). Verified with both GNU tar and the
  Windows bsdtar.


## [0.1.1] - 2026-11-29

### Fixed

- Enable `"inlineSources": true` in `tsconfig.build.json` so all emitted
  `dist/*.js.map` source maps embed `sourcesContent` directly. This eliminates
  40 `source-map-loader` warnings in downstream bundlers (e.g., `ChargyDesktopApp`
  / webpack) where `src/` is intentionally not published in the npm tarball, and
  enables full DevTools debugging out of the box.


## [0.1.0] - 2026-11-29

Initial public release of **`@open-charging-cloud/chargy-gui`**, providing the
shared HTML/DOM presentation, XSS-free measurement verification renderer, and
WWCP-POI trust/verification UI layer for **ChargyWebApp**, **ChargyDesktopApp**,
and **ChargyMobileApp**, strictly separated from `@open-charging-cloud/chargy-core`
under **WELMEC 7.2 / PTB-A 50.7**.

### Added

- **Legally Relevant Presentation Core (WELMEC 7.2 / PTB-A 50.7):**
  - XSS-free measurement detail renderer (`src/measurementDetailsRenderer.ts`:
    `renderMeasurementDetails`, `renderMeasurementValueDetails`) rendering pure
    `IMeasurementDetailModel` structures from `@open-charging-cloud/chargy-core@^0.19.0`
    using safe DOM APIs only (zero `.innerHTML`, `.outerHTML`,
    `.insertAdjacentHTML`, `document.write`, `eval`, or `new Function`).
  - Safe DOM helpers (`src/domHelpers.ts`: `escapeHTML`, `clearElement`,
    `createDiv`, `createDiv2`, `createIcon`, `setIconContent`,
    `appendRelevanceBadge`, `createSafeExternalLink`, `createTextPopup`,
    `setLocalizedContent`, `renderPrettyJSON`, fullscreen helpers) with strict
    `http:`/`https:` URL allowlisting (`rel="noopener noreferrer"`).
  - External session-to-DOM registry (`src/sessionUIState.ts`:
    `SessionElementRegistry` backed by `WeakMap`) keeping DOM elements out of
    metrological `ChargyCore` session objects.
  - Re-exports of `@open-charging-cloud/chargy-core`, synchronized core assets
    (`./i18n.json`, `./validationRules.json`, `./core/package.json`), and
    single-instance `./wwcp-poi` (`@open-charging-cloud/wwcp-poi@^0.2.0`).
- **Transport, SSRF, Privacy & Convenience Layer:**
  - Pluggable fetch transport and streaming payload ceiling enforcement
    (`src/poiTransport.ts`: `getDefaultPOIFetch`, `setDefaultPOIFetch`,
    `readResponseWithinLimit`).
  - Strict SSRF filter (blocking loopback, RFC 1918, link-local, unique-local,
    and IPv4-embedded IPv6 targets), encrypted-transport defaults, refresh/payload
    clamping, and OpenSSH-style privacy-preserving `HMAC-SHA-256` + CSPRNG-salt
    TOFU origin store (`src/liveLinkTrust.ts`).
  - Strict EVSE-ID validation preventing path traversal and query/fragment
    injection (`src/poiURLs.ts`), browser file/SVG detection
    (`src/browserFiles.ts`), deterministic `drunken-bishop-v1` visual security
    fingerprints (`src/securityFingerprint.ts`, `src/securityFingerprintView.ts`),
    and fail-closed JSONL trusted public-key parser (`src/trustedPublicKeys.ts`).
- **WWCP-POI Trust, LiveLink, Price & Historical Evidence Layer:**
  - Shared UI panels, data loaders, and IndexedDB stores (`TrustStore`,
    `SessionEvidenceStore`, `POIObservedHistoryStore`, `POIWitnessTrustStore`)
    for trust anchors, key statements, trust transitions/lineage, station proofs,
    meter-key bindings, live POI sessions, historical session evidence, and
    signed price/witness publication receipts — storing only original evidence
    with SHA-256 integrity checks and no cached authorization flags.
- **PTB (EU MID) & EU CRA Audit, SBOM, Reproducible Build & CI Tooling:**
  - Dedicated audit guide ([`documentation/AUDIT.md`](documentation/AUDIT.md))
    covering software separation boundaries, EU CRA Annex I conformity mapping,
    traceability matrix, cryptographic inventory, and auditor verification steps.
  - Zero-dependency deterministic CycloneDX 1.6 & SPDX 2.3 SBOM generator
    (`npm run sbom`, `scripts/generate-sbom.mjs`) supporting `SOURCE_DATE_EPOCH`.
  - Two-pass byte-for-byte reproducible build and SHA-256/SHA-512 checksum
    manifest verifier (`npm run verify:reproducible`, `npm run checksums`,
    `scripts/verify-reproducible-build.mjs`).
  - Security & audit Vitest suite (`tests/securityAudit.test.ts`), security
    policy (`SECURITY.md`), and GitHub Actions CI + Nightly workflows
    (`.github/workflows/ci.yml`, `.github/workflows/nightly.yml`).


[Unreleased]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/releases/tag/v0.1.0
