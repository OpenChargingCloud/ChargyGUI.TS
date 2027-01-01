# Chargy GUI - TypeScript

<!-- Only pushes: the macOS run that ci.yml starts is cancelled when no runner is free, which would read as failing. -->
[![CI](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml/badge.svg?event=push)](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml?query=event%3Apush)
[![Nightly](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/nightly.yml/badge.svg)](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/nightly.yml)
[![Audit: PTB / EU MID / EU CRA / EU NIS2](https://img.shields.io/badge/Audit-PTB%20%2F%20EU%20MID%20%2F%20EU%20CRA%20%2F%20EU%20NIS2-informational.svg)](documentation/AUDIT.md)

Shared HTML/DOM presentation, WWCP-POI trust & verification UI components for the Chargy Transparency Software family (**ChargyWebApp**, **ChargyDesktopApp**, **ChargyMobileApp**).


## Software Separation (WELMEC 7.2 / PTB-A 50.7)

`ChargyGUI.TS` establishes a strict three-layer architectural boundary:

1. [**`@open-charging-cloud/chargy-core`**](https://github.com/OpenChargingCloud/ChargyCore.TS) – 100% DOM- and HTML-free metrological parsing, signature verification (`@noble/curves`, `@noble/hashes`, `@noble/post-quantum`, strict ASN.1 DER), and structured verification detail models (`IMeasurementDetailModel`).
2. **`@open-charging-cloud/chargy-gui`** – Safe, XSS-free DOM rendering & shared UI/trust layer:
   - Measurement details renderer (`renderMeasurementDetails`, `renderMeasurementValueDetails`)
   - Safe DOM helpers (`domHelpers`) & session UI registry (`SessionElementRegistry`)
   - Visual fingerprints (`securityFingerprint`, `securityFingerprintView`)
   - Shared WWCP-POI verification, trust store, anchor/witness management, live POI session, station proof, historical evidence, price publication & UI panels (`sessionPOIPanel`, `stationProofPanel`, `trustAnchorDataView`, `historicalSessionPanel`, `sessionPricePanel`, `trustManagement`, `livePOISession`, `poiTrustContext`, `poiTransport`, etc.)
   - Re-exports `@open-charging-cloud/chargy-core`, `./i18n.json`, `./validationRules.json`, `./core/package.json`, and `./wwcp-poi` (single-instance `@open-charging-cloud/wwcp-poi`).
3. **Platform Shells (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`)** – Thin platform adapters for Browser, Electron (injecting `setDefaultPOIFetch(poiFetch)`), and Cordova.


## Migrating from 0.9.x

Use ChargyCore 0.28.x and WWCP/POI 0.10.x together, on Node.js 24.11.0 or
later. Applications that import
either dependency directly should update their own ranges and lockfile too.
Run `npm ls @open-charging-cloud/wwcp-poi` to check that the GUI and Core
resolve one provider. The GUI re-exports Core at the package root and POI
at `@open-charging-cloud/chargy-gui/wwcp-poi`.

An OCMF file with several transactions is now several charging sessions, so
show every entry of `chargingSessions`. Errors of a whole file, such as
`OCMF_RECORDS_UNREADABLE`, are in the record's `errors`, and warnings that do not
change a result are in `verificationResult.warnings`.
`renderSessionVerificationView` shows both for a live session. Use
`renderSessionNotices(session, document, options)` elsewhere.

WWCP/POI 0.10 refuses trust anchors whose URL names user information, an invalid
host or port, or a host that is not ASCII. Check the anchors your application
ships. Stored ones stay in the database, grant no trust, and appear in
`TrustManagement` with the reason and a button to delete them.
`TrustStore.listTrustSnapshot()` returns them as `rejected`.

The existing GUI type names now refer to the full upstream results.
For example, `ReviewReport` is Core's `IVerificationReport` and
`LongTermAssessment` covers `ILongTermVerificationReportV3` and
`ILongTermVerificationReportV4`. Handle a nullable manifest. Pass the actual
results to the renderers. Update hand-written test inputs to include the
verifier status, checkpoint policy and evidence fields required by those types.
Core can reject older v4 reports containing unsigned station uncertainty or
excluded loss terms. Preserve the original report and reprocess its original
inputs when a new assessment is needed.

Since ChargyCore 0.27 every calibration certificate (PTB DCC) a record declares
is checked, with or without a DCC trust policy; without one Core writes report
v6 and the session reads `not-evaluated`. Pass `dccTrust: null` to Core to
switch the check off. `renderDCCVerificationView` shows Core's five answers
per certificate (`binding`, `schema`, `signature`, `signer`, `contentBasis`),
marks unauthenticated contents as such, and lists the declared certificates
apart from the checked results. Hand-written DCC test inputs need
`declaredMeters` and the five fields.

## Session verification

`renderSessionVerificationView(session, document, { language: "de" })` accepts a
Core charging session or one session from a verification report. The optional
last argument of `SessionPOIPanel` accepts the same input. A direct format
verifier can return a session without dimensions. The view then displays an
availability notice. For a live session with readings, only Core's
`dimensions.completeness === 'complete'` sets the phase to `complete`.
The phase is independent of signature validity. `LivePOICheck.readingCount`
counts original signed documents and `measurementCount` counts meter readings.

For merged imports, call `evidenceForChargingSession(entries, session, sessions)`
with the original Core objects. Capture `sessionSourceDigest(session)` before
copying a session when calling `evidenceForSession` with its fifth argument.
Use the number of sessions from that input. Preserve `sourceSha256` when
replacing evidence. This local digest is excluded from exported evidence.

The sixth argument of `POITrustService` accepts independent `meterCheckpoints`
and `priceCheckpoints` policies, `keyAlgorithm`, resource `limits` and an
`onTrace` callback. Use `assessSessionPriceEvidence` for read-only diagnostics
and `verifySessionPriceEvidence` before accepting a price. For embedded proofs use
`createWWCPPOIEvidenceVerifier(service.withMeterProfile(localPolicy))`.
Supply locally authorized keys and
checkpoint requirements in that policy.

`EVSessionPanel.render(session)` uses the session's EV verification result.
For a session with a metrological balance, provide the original
`energyBalancePolicy` in the panel options to display tolerance and coverage
factor. `renderReportEnergyBalances(report, sessionIndex, document)` takes
these settings directly from the same v4 report. Both views display the
decision already made by Core. ChargyCore 0.23 excludes unsigned station
uncertainties and loss estimates. The GUI shows the raw energy difference,
the declared result and the calculated verdict separately. Expand the findings
for each direction to see why a residual or verdict could not be established.

## Verification reports and evidence

The locked ChargyCore 0.28.0 and WWCP/POI 0.10.0 provide report, replay and
long-term verification APIs. Use `supportsVerificationEvidence()` to check
the runtime. Pass original files to `VerificationReview.create`
before parsing or expanding them. It snapshots byte ranges, order, media
types and base names. To defer the run, use `captureVerificationInputs(files)`.

```ts
const review = await VerificationReview.create(files, { verification });
container.append(renderVerificationReview(review, document, {
    language: "de",
    onExport: file => saveFile(file.name, file.data),
    replayOptions: () => ({ trust: localTrust, verification: localVerification })
}));
```

`openReport(jsonOrMcbor, optionalDecisionJSON)` reads reports v1–v5 without
claiming authenticity. The view links decisions to report values by JSON
Pointer. `openPackage(bytes, localTrust)` requires explicit consent for
unsigned imports. New local packages are unsigned unless signing keys are
supplied. VEP exports contain original inputs and the policy. Provide
current local settings to replay, or supply an independently approved
`approvedPolicySha256`. Never use the archive itself as the approval source.

### Software identity, signatures and timestamps

With ChargyCore 0.24.0 or later (`supportsVerificationEndorsements()`), pass
`application` to `VerificationReview.create` to record the checking
application in the package. `openPackage` also opens a VEPL chain. The view
shows the software identity as claims, the claimed and independent times,
every signature about the package and what the report does not establish.

```ts
container.append(renderVerificationReview(review, document, {
    language: "de",
    onExport: file => saveFile(file.name, file.data),
    replayOptions: () => ({ trust: localTrust, verification: localVerification }),
    endorsementTrust: () => ({ endorsers: localEndorserKeys }),
    endorse: async ({ statement, replay }) => confirmAndChooseSigner(statement, replay),
    requestTimestamp: async request => askConsentAndSend(request),
    onChange: next => rerender(next)
}));
```

- **Endorse.** After a replay in this view the signature states `replayed`
  with its outcome, including a negative one. Starting another attempt clears
  the previous outcome before asking the host for settings. Until a replay
  completes, including after a failed attempt, the statement is `acknowledged`.
  The host chooses role, key, authority and file reference
  and shows the statement before signing; it cannot choose the statement.
- **Timestamp.** Only the digests in the request leave the device. Ask for
  consent before contacting a time authority. The token is checked
  structurally; `reviewLongTermArchive` authenticates it.
- **Check.** Without `endorsementTrust` signatures are listed as unchecked
  claims. Never take endorser keys from the archive. A signature never makes
  the package more valid.
- **Immutable.** `withEndorsement` and `withTimestamp` return a new review
  for the same run; `onChange` receives it. Export it as `vepl`.

### Showing what will be signed

Before a key is used, `endorsementPreview` returns Core's own frozen payload
of the signature, and `renderEndorsementPreview` shows it. The preview and the
signature are built from one input, so they cannot drift apart. Key access
stays with the host.

```ts
endorse: async context => {
    const draft = { role: "officer", authority: "Eichamt", reference: "AZ 4711/2026" };
    dialog.append(renderEndorsementPreview(context.preview(draft), document,
        { language: "de", signer: "Smartcard of the officer on duty" }));
    if (!await confirmed(dialog)) return undefined;
    return { ...draft, key: await host.unlockSigningKey() };
}
```

A `replayed` statement always carries the outcome of a replay of these exact
bytes. Without a replay in this view the preview and the signature state in
plain words that none took place.

### Verification service flow

A page in a browser cannot hold a key that identifies the operator of the
page, so it signs nothing: a verification service replays the package with an
implementation of its own and signs an endorsement with the role `service`.
The GUI supplies the views and the checks; operator, purpose wording,
transport, the pinned service key and the time services come from the host.

```ts
const config = {
    operator:   "GraphDefined GmbH",
    purpose:    "Independent replay and signature of the result",
    serviceKey: pinnedServiceKey,            // obtained through a separate channel
    keySource:  "built into this release",
    endpoint:   "https://verify.example/v1/packages",
    send:       submission => postToService(submission),   // host adapter
    timeServices: () => localTimeServiceConfiguration()
};
const submission = verificationSubmission(review);
container.append(renderVerificationSubmissionNotice(submission,
    { ...config, fingerprint: longTermKeyId(config.serviceKey) }, document, {
        language: "de",
        onSubmit:  async () => show(await submitForEndorsement(review, config)),
        onDecline: () => showWithoutServiceSignature(review)
    }));
```

- **Notice.** It names what is sent, to whom, for what purpose and that the
  packages stay stored at the service, plus the original files by name and
  hash and the fingerprint the answer is checked against. It is not a consent
  dialog: the upload is the purpose of the request, and without it there is
  simply no service signature.
- **Transport.** The GUI defines no wire format. `send` returns `answered`
  with the archive or `failed` with a text. A refusal is signed as well, so
  both come back as one thing; whether the answer confirms is read from the
  signed claim, never from the transport.
- **Consent actions.** The notice locks both buttons while `onSubmit` or
  `onDecline` runs and after success. Throw or reject to let the user choose
  again. The host controls cancellation and deadlines. Errors named `AbortError`
  and `TimeoutError` get separate messages. Check delivery before retrying.
  The notice never resends automatically.
- **Check.** The returned chain must wrap exactly the bytes that were sent and
  may not drop signatures sent with them. The `service` endorsement is verified
  against the key the host pinned, never against a key from the answer.
- **Result.** `renderVerificationServiceResult` shows the verified endorsement
  with its fingerprint, a signed refusal as a refusal, or a report without a
  service signature, clearly labelled, and what the signature does not say.
  The differing report paths are recomputed from the service's own report in
  the chain, not taken from its word; `verificationReportDifferences` in Core
  does that comparison, `VerificationReview.differencesFrom` in the GUI.
- **Time.** The service appends a time round, and it is checked against the
  configured time services, for an unsigned browser package too: the result is
  long-term report v4, which dates the bytes without saying who produced them.
- **Identity.** The application identity is shown as claimed by the app, never
  as verified.

A printable or PDF/A-3 version is not provided yet; see
[`documentation/2026-12-17-verification-report-gui.md`](documentation/2026-12-17-verification-report-gui.md)
for what would have to be specified first and for the open points of the flow.

Expand **Reading evidence** in a session or call `measurementTraces(review, sessionIndex)`.
Each entry identifies the report by SHA-256 and the reading by JSON Pointer.
The view links OCMF document hashes, measurement times, meter and EVSE to
document-specific key sources. Verified proof references follow the source
commit IDs. Session key trust and the directional station balance retain
their original scope. A missing link supplies no authorization. See the
[compatibility matrix](documentation/AUDIT.md#54-report-compatibility-and-reading-evidence).

`EvidenceArchiveStore` stores opaque VEP and VEPL bytes separately from
text sessions in IndexedDB. Call `save(kind, bytes)` only by user choice.
`list()`, `load(id)` and `remove(id)` use a format and SHA-256 identifier.
Reverify after loading. The storage limit is 64 MiB per archive, with
up to 1,000 original inputs totalling 50 MiB before packaging.

## Long-term verification

Enable the two checks independently with `supportsLongTermReview()` and
`supportsCheckpointHistory()`. Pass local v3 settings to
`reviewLongTermArchive(vepl, options)`, including manifest trust, an explicit
evaluation instant, algorithm and key histories, role bindings and time
quorum. Pin a previously recorded `expectedArchiveSha512` for rollback
detection. Use `renderLongTermReview(result.assessment, document)` and
extract the embedded VEP explicitly with `result.originalPackage()`.
Successful replay alone establishes neither historical authorization nor
continuous archival protection.

`reviewCheckpointHistory(authority, targets, chain, observations, policy)`
requires independent authenticated observations. Render the result with
`renderCheckpointHistory(result, document)`. Failures preserve the upstream
reason code, stage and index where available.

`inspectArchiveCoverage(segment, checkpoints)`
reports uncovered commit IDs and missing price and status checkpoints.
It does not authenticate signers. For a trust decision call
`reviewTrustedArchive(authority, segment, evidence, policy)` with local
authority and witness requirements. A failed trust check must remain visible.

```ts
const inspection = inspectArchiveCoverage(segment, evidence.map(item => item.checkpoint));
container.append(renderArchiveCoverage(inspection, document, { language }));
try {
    const trusted = reviewTrustedArchive(authority, segment, evidence, policy);
    container.append(renderArchiveCoverage(trusted, document, { language }));
} catch (error) {
    container.append(renderLongTermFailure(error, document, { language }));
}
```

Batch counts distinguish parsing, integrity and checkpoint authority.
Statement signatures and tariff applicability require separate checks.
Use `renderLongTermFailure` for thrown Core and POI failures. A returned
assessment may itself show a broken chain or rejected role even if the
replay reproduced the report.

## Scripts

Use Node.js 24.11.0 or later for development. CI runs on Node 24.11.0, 24 and 26.
Build and type checks use TypeScript 7.1.2 via [scripts/tsc.mjs](scripts/tsc.mjs).
Use the npm scripts to select the compiler explicitly. Both versions install
a binary named `tsc`. TypeScript 6.0.3 supplies the compiler API required by
`typescript-eslint` 8.77.0. The packed consumer checks the public declarations
with both versions and runs the JavaScript emitted by TypeScript 7.
Install optional dependencies so npm selects the native compiler for your platform.

`npm run test:integration` checks pinned ChargyCore.TS and WWCP_POI.TS
sibling checkouts. Matching trees need current builds with embedded sources.
If tracked inputs differ, the script builds an isolated Git archive of the
pinned commit with the sibling's checked local dependencies. Pass their common parent with
`npm run test:integration -- <parent>` if needed. The test uses an isolated
GUI directory, packs both dependencies, logs hashes and exercises the
extracted GUI with signed upstream vectors. The regular lockfile stays on
the published versions. To exercise the same signed fixtures against those
versions, run `npm run test:consumer -- --browser ../WWCP_POI.TS/tests/vectors ../ChargyCore.TS/tests/fixtures`.
Add `-- --browser` to `npm run test:consumer` or
`npm run test:integration` for the Chromium runtime tests. Install the
Playwright Chromium headless shell or set `CHARGY_CHROMIUM_PATH` to an
existing Chrome or Chromium executable.

- `npm run typecheck` – strict TypeScript check (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`)
- `npm run lint` – strict type-checked ESLint (`--max-warnings=0`)
- `npm test` – Vitest suite including XSS, SSRF, CTR-EV, evidence and integrity audit checks
- `npm run test:coverage` – enforce 34 per-file branch-coverage gates across layers A, B and C
- `npm run test:coverage:combined` – run Node and headless Chromium together with 38 gates. Install the browser via `npx playwright-core install chromium --only-shell` or set `CHARGY_CHROMIUM_PATH`.
- `npm run test:installed` – after `npm run verify:reproducible`, install the checked tarball in a temporary project and verify ESM and TypeScript 6/7 without the repository dependency tree.
  See `artifacts/consumer/` for the installed CycloneDX and SPDX inventories,
  `installed-tree.json` checked against `npm ls`, and `dependency-diff.json`
  comparing versions and dependency edges with the release lockfile. Optional
  packages absent on this platform are listed separately. Version drift is
  reported. Conflicting integrity hashes for the same package version fail the check.
- `npm run sbom:tree` – after `npm run sbom`, compare both inventories and dependency edges with the installed production tree
- `npm run test:consumer` – pack the real `.tgz`, compile a strict `NodeNext` (`skipLibCheck: false`) TypeScript consumer against all package exports and embedded source maps, and run it
- `npm run build` – compile ESM + `.d.ts` into `dist/` and sync core JSON assets
- `npm run verify` – run all core checks (`typecheck`, `lint`, `build`, `test`)
- `npm run verify:reproducible` – run two clean builds, assert byte-for-byte reproducibility of the `.tar` and `.tgz` archives, and write `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, `artifacts/TARBALL-SHA256SUMS.txt`, `artifacts/TARBALL-SHA512SUMS.txt`, and `artifacts/build-manifest.json`
- `npm run verify:cross-os` – compare `build-manifest.json` outputs across Linux, Windows, and macOS (automated in CI)
- `npm run checksums` – generate SHA-256/SHA-512 checksum manifests for the current build
- `npm run sbom` – generate deterministic CycloneDX 1.6 (`artifacts/sbom.cdx.json`) and SPDX 2.3 (`artifacts/sbom.spdx.json`) SBOMs
- `npm run sbom:validate` – validates both generated SBOMs completely offline against the vendored, SHA-256-pinned CycloneDX 1.6 and SPDX 2.3 schemas in `schemas/` (pass `--remote` to fetch and hash-verify upstream schemas directly).
- `npx playwright-core install chromium --only-shell` – installs headless Chromium for `node scripts/test-archive.mjs`, which exercises IndexedDB v1→v2 migration, pagination, integrity checks, and deletion against the compiled `dist/` bundle.


## Audit & Compliance Documentation

The PTB (**EU MID / WELMEC 7.2 / PTB-A 50.7**), **EU CRA**, and **EU NIS2** audit guide — including architectural layer separation, threat model, regulatory conformity matrices, traceability matrix, cryptography inventory, change classification, SBOM generation, and reproducible build verification — is available in both English and German:

- **English:** [documentation/AUDIT.md](documentation/AUDIT.md)
- **Deutsch:** [documentation/AUDIT.de.md](documentation/AUDIT.de.md)


## Funding

This Open Source project is partially funded by the [NGI Zero Commons Fund](https://nlnet.nl/commonsfund/) as part of our [EVQI project](https://nlnet.nl/project/EVQI/).

We also appreciate any additional funding and long-term support for the Chargy family, for example via [GitHub Sponsors](https://github.com/sponsors/GraphDefined), as it helps us keep the project sustainable, independent and useful for the entire e-mobility community.

<center>
  <img src="images/NGI0_tag.svg" height="30">
</center>
