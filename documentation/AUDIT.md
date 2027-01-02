# Audit Guide for ChargyGUI.TS (EU MID / PTB, EU CRA & EU NIS2)

> **Language / Sprache:** **English (`AUDIT.md`)** | [Deutsch (`AUDIT.de.md`)](AUDIT.de.md)

This document is the central technical audit guide for the **`@open-charging-cloud/chargy-gui`** (`ChargyGUI.TS`) library. It is addressed to legal metrology assessment bodies (**Physikalisch-Technische Bundesanstalt (PTB)**, specifically Working Group 8.51 Metrological Software / Department 2.3), **EU CRA Notified Bodies**, and **NIS2-regulated charging infrastructure operators (CPOs, municipal utilities, eMSPs)** as well as their auditors in the **BSI** context.

> **Regulatory Note (Multi-Regime Boundary):** In practice, **EU MID**, **EU CRA**, and **EU NIS2** fall under the jurisdiction of **different conformity assessment bodies and supervisory authorities** — the PTB evaluates legal metrology only, not product cybersecurity under the CRA or operator obligations under NIS2. This guide deliberately documents all three perspectives in **one consistent, contradiction-free reference document** so manufacturers, assessment bodies, and operators can work from the same technical evidence base (complementing the Layer-1 audit guide in `ChargyCore.TS/documentation/AUDIT.md`).

---

## 1. Subject of Assessment, Normative Framework & Jurisdictions

| Attribute | Value |
|---|---|
| Package name | `@open-charging-cloud/chargy-gui` |
| Current version | `0.10.0` (see [`package.json`](../package.json)) |
| License | `AGPL-3.0-only` ([`LICENSE`](../LICENSE)) |
| Target runtimes | Browser DOM (WebApp, Electron Renderer, Cordova WebView) & Node.js `>= 24.11.0` (build & tests) |
| Language / build | TypeScript 7.1.2 (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`), `tsc` (ESM + `.d.ts` + inline source maps), ESLint `strictTypeChecked` (TypeScript 6.0.3, `--max-warnings=0`) |
| Core dependencies | `@open-charging-cloud/chargy-core@^0.28.0` (Layer 1 — 100% DOM-free legally relevant verification core), `@open-charging-cloud/wwcp-poi@^0.10.0` (single-instance POI verification), `@noble/hashes@^2.5.1` (HMAC-SHA-256) |
| Security policy | [`SECURITY.md`](../SECURITY.md) (GitHub Private Vulnerability Reporting + PGP `0xC6CBE6A4`) |

### 1.1 Allocation of Regulatory Regimes & Competent Bodies

| Framework | Assessment Level | Competent Authority (DE / EU) | Role of `ChargyGUI.TS` & Audit Focus |
|---|---|---|---|
| **EU MID (Dir. 2014/32/EU)**, German MessEG / MessEV, **WELMEC 7.2**, **PTB-A 50.7** | **Product** (legal metrology) | **PTB** / MID Notified Body (Modules B/D/F) | **Subject of assessment (Layer A)**: faithful, XSS- and race-condition-free presentation of verified measurements, meter identities, public keys, hashes, and verification verdicts (PTB-A 50.7 Section 3.1.1.3 B); strict software separation from `ChargyCore.TS` (`SessionElementRegistry`, zero DOM contamination of metrological data structures); software identification & freeze |
| **EU CRA (Reg. (EU) 2024/2847)** | **Product** (cybersecurity — "Product with Digital Elements") | **CRA Notified Body** (Art. 39 et seq.) / Market Surveillance Authority | **Software component** (distinguishing `AGPL-3.0-only` open-source library / Open-Source Software Steward under **Art. 24** vs. commercial manufacturer placing a product on the market under **Art. 13**): Security-by-Design (XSS/SSRF/DoS hardening), risk assessment, machine-readable & schema-validated SBOM, reproducible builds, vulnerability handling (Annex I & VII) |
| **EU NIS2 (Dir. (EU) 2022/2555)** & German BSIG | **Entity / Operator** *(no Notified Body)* | **BSI** (national supervisory authority) & operator auditors | **Supply-chain, client-security & cryptography evidence** for regulated operators in the Energy sector (Annex I Sector 1 Electricity, including operators of recharging points per Dir. (EU) 2019/944 Art. 2(33)): Art. 21(2)(d)/(e)/(f)/(h) & Art. 23 |
| **EU AFIR (Reg. (EU) 2023/1804)** & **GDPR (Reg. (EU) 2016/679)** *(context)* | **Charging infrastructure / price transparency & Privacy-by-Design** | National market/regulatory & data protection authorities | Context for Layer-C price transparency ([`src/sessionPricePanel.ts`](../src/sessionPricePanel.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts)) and privacy-preserving local storage without movement profiles ([`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), `credentials: "omit"`, `referrerPolicy: "no-referrer"`) |

---

## 2. Software Separation & Layered Architecture (WELMEC 7.2 / PTB-A 50.7)

### 2.1 Three-Layer Ecosystem

To isolate the PTB-assessed legally relevant core (`ChargyCore.TS`) completely from DOM, browser, network, and trust-UI concerns, the Chargy ecosystem is strictly separated into three layers:

```mermaid
flowchart TD
    subgraph Shells["Layer 3: Platform Shells (not legally relevant)"]
        Web["ChargyWebApp (Browser)"]
        Desktop["ChargyDesktopApp (Electron / IPC fetch via setDefaultPOIFetch)"]
        Mobile["ChargyMobileApp (Cordova iOS/Android)"]
    end

    subgraph GUI["Layer 2: ChargyGUI.TS (@open-charging-cloud/chargy-gui) — Subject of this guide"]
        LR["Layer A: Legally Relevant Presentation Core (XSS-free detail renderer, domHelpers, SessionElementRegistry)"]
        CC["Layer B: Container, Transport & Convenience Layer (SSRF/transport policy, LiveLink TOFU store, URL/EVSE guards, visual fingerprints, browser files)"]
        EXP["Layer C: Experimental / Extensions (WWCP-POI Trust UI, Live POI, station proofs, lineage, observed history, witness policies, price binding)"]
    end

    subgraph Core["Layer 1: ChargyCore.TS (@open-charging-cloud/chargy-core) — 100% DOM-free"]
        CoreVerify["Metrological signature verification, measurement parsing, plausibility & IMeasurementDetailModel"]
    end

    subgraph POI["Cryptographic POI Verification Library"]
        WWCP["@open-charging-cloud/wwcp-poi (single-instance via ./wwcp-poi)"]
    end

    Web --> GUI
    Desktop --> GUI
    Mobile --> GUI
    LR --> CoreVerify
    CC --> WWCP
    EXP --> CoreVerify
    EXP --> WWCP
```

**Core Separation Guarantees:**
- **No independent legal-metrology signature verification in `ChargyGUI.TS`:** All mathematical measurement, hash, and signature checks are performed exclusively in the 100% DOM-free `@open-charging-cloud/chargy-core` (see `ChargyCore.TS/documentation/AUDIT.md`).
- **Data-driven rendering instead of HTML generation in Core:** `ChargyGUI.TS` consumes only the immutable, DOM-free `IMeasurementDetailModel` structures produced by `ChargyCore.TS` and constructs DOM nodes solely via safe APIs (`createElement`, `createTextNode`, `textContent`, `createElementNS`).
- **No mutation of `ChargyCore` session objects:** The association between verified `IChargingSession` objects and their UI containers is maintained externally via [`SessionElementRegistry`](../src/sessionUIState.ts) (`WeakMap<IChargingSession, HTMLDivElement>`).
- **Zero unsafe HTML/code-injection sinks (`src/` & `dist/`):** No file under `src/` and no compiled module under `dist/` uses `.innerHTML`, `.outerHTML`, `.insertAdjacentHTML`, `.setHTMLUnsafe`, `.createContextualFragment`, `new DOMParser`, `.srcdoc`, `document.write`/`writeln`, `eval()`, `new Function()`, or string-argument `setTimeout`/`setInterval`. This invariant is enforced automatically in [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) against both `src/*.ts` **and** `dist/*.js`.
- **No cached "green flags" in the Trust/POI layer:** Local IndexedDB stores (`TrustStore`, `SessionEvidenceStore`, `POIObservedHistoryStore`, `POIWitnessTrustStore`) persist only original evidence and explicit local user decisions — never cached verification verdicts.

### 2.2 Internal Classification within `ChargyGUI.TS`

All **59 source files** under `src/` (plus the build helper [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs)) are unambiguously assigned to exactly one of the following three classes:

#### Layer A — Legally Relevant Presentation Core
These modules constitute the presentation core relevant to PTB-A 50.7 / WELMEC 7.2. They ensure that measurement values, meter identities, hashes, public keys, expected signatures, and the verification verdict (`valid`/`invalid`) are rendered faithfully, deterministically, and without XSS, spoofing, or race-condition hazards. Every change in this layer requires change assessment under Section 8.1.

| Domain | Source Files | Responsibility |
|---|---|---|
| **Measurement detail renderer** | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) | XSS-free rendering of `IMeasurementDetailModel` (`renderMeasurementDetails`, `renderMeasurementValueDetails`): full DOM reset between renders, discarding superseded concurrent renders (`pendingMeasurements`), single-pass substitution in `renderIntro`, plain-text fields with hex highlighting, OCMF compact/pretty view, hash, public key (`plain`, `leadingFour`, `derXY`), expected signature (`plain`, `rs`, `derRS`), and `data-state` verification badge |
| **Safe DOM primitives** | [`src/domHelpers.ts`](../src/domHelpers.ts) | Central XSS-free DOM helpers (`escapeHTML`, `clearElement`, `createDiv`, `createDiv2`, `createIcon`, `setIconContent`, `appendRelevanceBadge`, `createSafeExternalLink`, `createTextPopup`, `setLocalizedContent`, `renderPrettyJSON`, fullscreen helpers); strict URL scheme allowlist (`http:`/`https:` + `rel="noopener noreferrer"`); localized messages allow only `<span class="important">` |
| **External session UI registry** | [`src/sessionUIState.ts`](../src/sessionUIState.ts) | `SessionElementRegistry` (`WeakMap<IChargingSession, HTMLDivElement>`) enforcing WELMEC 7.2 separation between DOM state and metrological Core objects |
| **Controlled entrypoint & Core asset sync** | [`src/index.ts`](../src/index.ts), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | Re-export of `@open-charging-cloud/chargy-core` and byte-verified copy of `i18n.json`, `validationRules.json`, and `package.json` into `dist/core/` |

#### Layer B — Container, Transport, Input & Convenience Layer (Non-Metrological Preprocessing & Security Boundaries)
These modules handle file detection, transport and SSRF hardening, URL/EVSE-ID validation, privacy-preserving origin pinning, and non-cryptographic visual fingerprints. They do **not** alter mathematical verification results from `ChargyCore.TS`, but because they directly process untrusted inputs and network responses, they are a primary focus of **EU CRA** and **EU NIS2** assessments.

| Domain | Source Files | Responsibility & Security Boundaries |
|---|---|---|
| **Transport abstraction & payload ceilings** | [`src/poiTransport.ts`](../src/poiTransport.ts) | Pluggable fetch bridge (`getDefaultPOIFetch`, `setDefaultPOIFetch` for Electron IPC); streaming size ceiling (`readResponseWithinLimit` checks `Content-Length` and aborts streams exceeding `maxPayloadBytes`) |
| **SSRF protection, transport policy & LiveLink TOFU store** | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) | Blocks plaintext schemes (`http:`/`ws:`) and loopback, RFC 1918, link-local, unique-local, and IPv4-embedded IPv6 targets (`isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`); clamps refresh intervals (`5 s – 24 h`) and payloads (`1 MiB` default); hashes remembered origin decisions OpenSSH-style with `HMAC-SHA-256` + 32-byte CSPRNG salt (`upsertTrustedOrigin`, `matchesTrustedOrigin`), idle expiry (`6 months` default, `[1, 120]`), label sanitization, and anti-hostname-smuggling |
| **EVSE-ID & endpoint validation** | [`src/poiURLs.ts`](../src/poiURLs.ts) | Strict EVSE-ID validation (`stationEVSEId`: 1–256 chars, no control chars, no whitespace, no `/`, `\`, `?`, `#`, `.`, `..`) and safe URL construction (`stationProofURL`, `stationPriceStatementsURL`) preventing path traversal |
| **Browser file detection & SVG normalization** | [`src/browserFiles.ts`](../src/browserFiles.ts) | MIME/extension detection (`browserFileTypeFromName`, `browserFileTypeFromNameOrData`), filename normalization, and crisp SVG QR rendering normalization (`normalizeDroppedSVGImageData`) |
| **Visual security fingerprints** | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) | Deterministic `drunken-bishop-v1` visualization (17×9 grid, 1–64 byte hex) as SVG + full hex display/copy button; explicitly **presentation only, never a trust decision** |
| **Single-instance bridge & config parser** | [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/roamingNetworks.ts`](../src/roamingNetworks.ts) | Single-instance re-export of `@open-charging-cloud/wwcp-poi`; fail-closed JSONL parser for bundled keys (`parseTrustedPublicKeysJSONL`: rejects UTF-8 BOM, malformed lines, and duplicate key IDs); grouping of authenticated vs. unverified roaming networks |

#### Layer C — Experimental / Extensions (WWCP-POI Trust UI, CTR-EV & PTB DCC Views, Live Transparency, Price Binding, Historical Evidence, Long-Term Review & Verification Reports)
These **46 modules** implement UI panels, data loaders, and IndexedDB stores for WWCP Proof-of-Integrity (POI), CTR-EV vehicle verification, PTB Digital Calibration Certificate (DCC v3.4.0 / `mCBOR-DCC`) presentation & Dual-Custody reconciliation, LiveLink sessions, station proofs, policy succession, local equivocation detection, tariff/price verification, long-term review, and verification reports with their signatures and the verification service flow. No final PTB type-examination certificate is assumed for these extensions; they **never** interfere with classic legal-metrology verification paths.

| Domain | Source Files | Status & Security Boundary |
|---|---|---|
| **Trust anchor import, preview & KeyStatement verification** | [`src/trustAnchorImport.ts`](../src/trustAnchorImport.ts), [`src/trustAnchorPreview.ts`](../src/trustAnchorPreview.ts), [`src/trustAnchorData.ts`](../src/trustAnchorData.ts), [`src/trustAnchorDataView.ts`](../src/trustAnchorDataView.ts), [`src/anchorKeyTrust.ts`](../src/anchorKeyTrust.ts), [`src/anchorKeyTrustView.ts`](../src/anchorKeyTrustView.ts) | Preflight routing (QR/text), preview without automatic network fetches, download only from explicit anchor URLs (`/keyStatement`, max `1 MiB`, `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`), policy-scoped key authorization |
| **Trust store, trust context, policy lineage & management UI** | [`src/trustStore.ts`](../src/trustStore.ts), [`src/trustManagement.ts`](../src/trustManagement.ts), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/trustTransitionView.ts`](../src/trustTransitionView.ts), [`src/rejectedEntryView.ts`](../src/rejectedEntryView.ts) | IndexedDB `ChargyTrustManagement` (transactional snapshots never mixing anchor and deleted keys; max 32 transitions / `8 MiB`; integrity checks against `trustAnchorStorageId` & `stationProofStorageId`), full lineage reverification from bootstrap root (`derivePOITrustLineage`), no stored authorization tokens. A stored anchor or proof that the installed WWCP/POI refuses grants no trust, hides no other entry, is shown as invalid with the reason, and is deleted only on request |
| **Local observed version history (equivocation protection) & witness policies** | [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`src/poiConsistencyView.ts`](../src/poiConsistencyView.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/poiWitnessManagement.ts`](../src/poiWitnessManagement.ts) | IndexedDB `ChargyPOIObservedHistory` (max `16 MiB`, sealed via `observedVersionsChecksum`, cross-tab invalidation via `BroadcastChannel` carrying no trusted verdicts; a damaged history keeps the checks that need it closed, is shown with the reason beside the intact ones, and is reset only after a warning and a second click) & `ChargyPOIWitnessTrust` (max `1 MiB`, optimistic concurrency via UUID revisions; recommendations grant no authority). A stored policy that the installed WWCP/POI refuses keeps the check closed and is shown with the reason |
| **Station proofs & meter-key view** | [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/stationProofView.ts`](../src/stationProofView.ts), [`src/stationProofPanel.ts`](../src/stationProofPanel.ts), [`src/sessionMeterKeyView.ts`](../src/sessionMeterKeyView.ts), [`src/meterKeyProvenance.ts`](../src/meterKeyProvenance.ts) | Fetch only from authorized anchor mirrors (`stationProofMaxBytes = 2 MiB`, timeouts `15 s` / `30 s`, fresh snapshot re-check after I/O), cancellation of stale UI writes on navigation |
| **Live POI sessions, session evidence & historical checks** | [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts), [`src/sessionPOIPanel.ts`](../src/sessionPOIPanel.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) | LiveLink continuity & equivocation recording (`observeRejectedLiveCandidate`), price pinning, size ceilings (`8 MiB` POI input, `4 MiB` live/historical/price evidence, `16 MiB` archive / `2 MiB` UTF-8 snapshot in `ChargySessionEvidence` v2), paginated archive (`listPage`), content-hash identity (`sessionEvidenceId`), strict EVSE conflict rejection (`sessionEVSEId`) |
| **Price & tariff binding (incl. witness receipts)** | [`src/sessionPriceData.ts`](../src/sessionPriceData.ts), [`src/sessionPricePanel.ts`](../src/sessionPricePanel.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts) | Bounded retrieval of `/priceStatements` (`2 MiB`) and witness publication receipts (max `16` queries, `64` receipts, `4 MiB` total budget, `referrerPolicy: "no-referrer"`, no customer or start-document transmission) |
| **CTR-EV vehicle verification views & Dual-Custody merge UI** | [`src/evLocalization.ts`](../src/evLocalization.ts), [`src/evVerificationViews.ts`](../src/evVerificationViews.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) | XSS-free DOM presentation of `ChargyCore.TS` CTR-EV verification models (`EVSessionPanel`, `renderDualCTRMergeView`, `resolveI18NString`); distinguishes proven (`invalid`) vs. unproven (`warning`) omitted rejections, station reading conflicts, and confirmation conflicts; stays empty for station-only CTRs |
| **CTR-EV balance, PTB DCC & session verification views** | [`src/evBalanceView.ts`](../src/evBalanceView.ts), [`src/dccVerificationView.ts`](../src/dccVerificationView.ts), [`src/sessionVerificationView.ts`](../src/sessionVerificationView.ts), [`src/sessionNotices.ts`](../src/sessionNotices.ts) | XSS-free presentation of Core's metrological energy balances per direction (`renderEVBalanceView`, `renderReportEnergyBalances`), PTB Digital Calibration Certificate (DCC v3.4.0 / `mCBOR-DCC`) meter, GUM balance & 4-wire HPC connector checks (`renderDCCVerificationView`, `renderReportDCCVerification`), and the session's independent verification dimensions (`sessionDimensions`, `renderSessionVerificationView`) without deriving an overall verdict, followed by the errors and warnings Core states for the record, session, series and readings (`sessionNotices`, `renderSessionNotices`), which never change a result; certificates a record declares but Core did not check for lack of a DCC trust policy are listed as unchecked and unauthenticated (`declaredDCCs`, `renderUnverifiedDCCNotice`) |
| **POI verification adapter & failure view** | [`src/poiVerification.ts`](../src/poiVerification.ts), [`src/poiVerificationView.ts`](../src/poiVerificationView.ts) | Calls the dedicated WWCP-POI APIs within a `VerificationBudget` (`runPOICheck`, `assertMeterProfile`, `assertHistoricalTime`, `snapshotCheckpoints`); the installed verifier classifies interruptions, which are reported as incomplete (`POIIncompleteError`, `renderPOIFailure`), never as a pass; `canPinPrice` pins a price only with valid signatures, binding, publication, agreement and consent, no chain gaps and a satisfied checkpoint policy |
| **Long-term review, evidence archive & reading traces** | [`src/longTermReview.ts`](../src/longTermReview.ts), [`src/longTermView.ts`](../src/longTermView.ts), [`src/evidenceArchiveStore.ts`](../src/evidenceArchiveStore.ts), [`src/measurementTrace.ts`](../src/measurementTrace.ts) | Capability-gated calls into Core's long-term API (`supportsLongTermReview`, `reviewTrustedArchive`, `inspectArchiveCoverage`); the views keep protection gaps, missing commits and unsettled time rounds (`NOT_YET_SETTLED`) visible; IndexedDB `ChargyVerificationArchives` stores VEP/VEPL bytes under `kind:SHA-256`, where a digest identifies bytes and never a trust decision; reading traces keep the report hash, JSON Pointers and individual Core decisions |
| **Verification reports, endorsements, signing preview & verification service** | [`src/verificationEvidence.ts`](../src/verificationEvidence.ts), [`src/verificationReviewView.ts`](../src/verificationReviewView.ts), [`src/applicationCheckView.ts`](../src/applicationCheckView.ts), [`src/verificationTexts.ts`](../src/verificationTexts.ts), [`src/verificationService.ts`](../src/verificationService.ts), [`src/verificationServiceView.ts`](../src/verificationServiceView.ts) | Opens VEP/VEPL through Core (inputs max `50 MiB`, archives max `64 MiB`); the software identity is shown as a claim; signatures are checked per role against locally selected keys only; the signing preview is Core's frozen payload. The service flow opens no connection itself: transport (`ServiceTransport`), operator, purpose, pinned service key and time services come from the host. An answer is adopted only if Core's `chainExtends` confirms that it extends exactly the bytes sent, and its endorsement is verified against the pinned key, never against a key from the answer |

---

## 3. Threat Model & Trust Boundaries (EU CRA Annex I & VII / WELMEC 7.2)

### 3.1 Trust Boundaries

```mermaid
flowchart LR
    Untrusted["Untrusted inputs (measurement metadata, QR codes, LiveLink URLs, external POI servers, verification service answers, IndexedDB data)"]
    TB1["Trust Boundary 1: Layer B (SSRF/protocol filter, EVSE-ID validation, streaming payload limits, JSONL parser)"]
    TB2["Trust Boundary 2: Layer A (XSS-free DOM renderer, single-pass substitution, concurrency reset, WeakMap separation)"]
    TB3["Trust Boundary 3: Delegated cryptography (ChargyCore.TS & @open-charging-cloud/wwcp-poi, no cached green flags)"]
    Shell["Trust Boundary 4: Platform Shell (CSP, Electron IPC/Preload, browser sandbox, OS)"]

    Untrusted --> TB1 --> TB3 --> TB2 --> Shell
```

### 3.2 Attacker Model & Security Objectives (Risk Assessment)

**Assumed Attacker:** An external or manipulative actor (e.g., compromised CPO/EMP backend, malicious QR code pasted on a charging station, tampered POI mirror, or forged invoice) able to supply arbitrary text, JSON, URL, image, or network payloads to `ChargyGUI.TS` — **without** full compromise of the end user's local operating system or browser process.

| Threat / Attack Vector | Risk Without Mitigation | Technical Control in `ChargyGUI.TS` | Automated Evidence |
|---|---|---|---|
| **DOM XSS / HTML injection via measurement or signer fields** | Script execution in WebApp/Electron context; spoofing of displayed verification verdict | Strict DOM API rendering (`createTextNode`/`textContent`), 0 forbidden sinks (11 checked patterns in `src/*.ts` & `dist/*.js`), single-pass substitution in `renderIntro`, URL scheme allowlist (`http:`/`https:`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **UI race condition / stale-render spoofing** | Slow verification of an earlier invalid/valid measurement overwrites the currently selected dialog | Full DOM reset before every render (`resetMeasurementDetails`), `pendingMeasurements` token guard discards superseded results & rejections; `generation` counters & `AbortController` in panels | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts), [`src/trustManagement.ts`](../src/trustManagement.ts) |
| **SSRF & local network probing via LiveLink/POI URLs** | Malicious QR code turns browser/Electron into a probe for internal services (`127.0.0.1`, RFC 1918, cloud metadata `169.254.169.254`) | Strict `https:`/`wss:` default; blocks loopback, RFC 1918, link-local, ULA & IPv4-in-IPv6 (`::ffff:`, `::/96`, NAT64 `64:ff9b::/96`); `credentials: "omit"`, `redirect: "error"`, rejection of embedded URL credentials | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) |
| **Path traversal / URL injection via EVSE IDs** | Crafted `EVSEId` (`../admin`) redirects proof/price requests to unintended endpoints | `stationEVSEId` rejects control chars, whitespace, `/`, `\`, `?`, `#`, `.`, `..`, and > 256 chars; strips query/fragment | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **DoS via oversized responses / polling floods** | Memory exhaustion (OOM) or DDoS amplification from a viral QR code with extreme refresh intervals | Streaming abort in `readResponseWithinLimit`; hard UTF-8 byte ceilings (`1–16 MiB`); timeouts (`15 s` / `30 s`); refresh clamping (`5 s – 24 h`); receipt caps (max 16 requests / 64 receipts / 4 MiB) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Movement-profile leakage from local origin store (Privacy)** | Snapshot of a browser profile reveals where the driver charges and internal CPO endpoints | OpenSSH-style hashed origin store (`HMAC-SHA-256` + per-entry 32-byte CSPRNG salt), constant-time comparison, anti-hostname-smuggling (`trustLabelForOrigin`), idle expiry | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **TOCTOU / cached green-flag tampering & equivocation** | Stale or rolled-back keys/station proofs remain falsely "green" | No stored trust verdicts; every check re-reads local trust transactionally (including post-I/O re-check); SHA-256 content verification in `SessionEvidenceStore`/`TrustStore`; local observed version journal (`POIObservedHistoryStore`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) |
| **DOM contamination of metrological Core objects** | Attaching DOM nodes to `IChargingSession` violates WELMEC 7.2 separation or breaks serialization | External mapping via `WeakMap` (`SessionElementRegistry`), verified by `"GUI" in session === false` | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) |

### 3.3 Explicit Scope Boundaries (What `ChargyGUI.TS` Explicitly Does NOT Solve)
- **Mathematical measurement signature verification:** Performed exclusively by `@open-charging-cloud/chargy-core` (Layer 1); `ChargyGUI.TS` faithfully displays the resulting verification model.
- **Host platform hardening (Layer 3):** Content Security Policy (CSP), Electron `contextIsolation`/IPC preload policies, Cordova WebView permissions, and OS sandboxing are the responsibility of the enclosing platform shell (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`).
- **Compromised local runtime environment:** Attackers with full write access to the browser process, extensions, or OS fall outside the protection boundary of a client-side JavaScript library.

---

## 4. Normative Conformity Matrices (EU MID, EU CRA & EU NIS2)

### 4.1 EU MID (2014/32/EU), MessEG/MessEV, WELMEC 7.2 (Risk Class C) & PTB-A 50.7

| WELMEC 7.2 / PTB Requirement | Technical Implementation in `ChargyGUI.TS` | Evidence / Verification |
|---|---|---|
| **P1 — Software Identification** | Unambiguous package version ([`package.json`](../package.json)), deterministic SHA-256/SHA-512 checksums across all 247 published files and the packed `.tgz` archive (`artifacts/SHA512SUMS.txt`, `artifacts/build-manifest.json`) | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), Sections 7 & 8 |
| **P2 / PTB-A 50.7 Sec. 3.1.1.3 B — Faithful Presentation** | Direct 1:1 data-driven rendering of plain-text fields, hex slices, hash, public key, expected signature, and verification verdict (`valid`/`invalid`) from `IMeasurementDetailModel` without HTML interpretation; full reset & discarding of superseded concurrent renders | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) |
| **P3 / P4 — Protection Against Inadmissible Influence & Spoofing** | 0 XSS/code-injection sinks in `src/` & `dist/`; URL scheme allowlist (`createSafeExternalLink`); strict 3-state distinction (`valid` / `warning` / `invalid`) in historical verification views; no cached "green flags" | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **Extension S — Software Separation** | Three-tier separation (Core vs. GUI vs. Shell) plus internal Layer A / B / C classification; `SessionElementRegistry` (`WeakMap`) prevents DOM properties on `ChargyCore` objects; byte-verified Core asset sync (`dist/core/*`) | Section 2, [`src/sessionUIState.ts`](../src/sessionUIState.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Extension I — Long-Term Archiving (Layer C)** | Original evidence is preserved unchanged in IndexedDB (`SessionEvidenceStore` v2) and re-verified against its SHA-256 content digest on every open, export, or inspection; damaged records are isolated on their own card | [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) |

### 4.2 EU CRA (Regulation (EU) 2024/2847 — Product Cybersecurity & Annex VII)

> **Role Distinction (Art. 13 vs. Art. 24 EU CRA):** Published as an `AGPL-3.0-only` open-source library, `ChargyGUI.TS` supports both commercial manufacturers integrating the library into a product with digital elements (e.g., desktop/mobile transparency software, **Art. 13**) and Open-Source Software Steward obligations (**Art. 24**). The matrix below maps **Annex I Parts I & II** and **Annex VII** technical documentation requirements:

| EU CRA Requirement | Technical Implementation in `ChargyGUI.TS` | Evidence / Verification |
|---|---|---|
| **Annex I Part I (1) — Security-by-Design, no known exploitable vulnerabilities** | Minimal production dependency tree (`@open-charging-cloud/chargy-core`, `@open-charging-cloud/wwcp-poi`, audited `@noble/hashes`); lockfile-pinned installation; no legacy template engines or HTML sanitizers; 0 vulnerabilities in `npm audit` | `npm audit --omit=dev --audit-level=high` in CI (`supply-chain-audit`); [`package-lock.json`](../package-lock.json) |
| **Annex I Part I (2)(a)/(b) — Secure-by-Default Configuration** | Only `https:`/`wss:` allowed by default (`ITransportAllowances` empty/strict); `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, `referrerPolicy: "no-referrer"`; no implicit network fetches on import/preview; empty default witness trust list (`witnesses: []`) | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Annex I Part I (2)(e)/(f) — Integrity & Confidentiality (Privacy-by-Design)** | OpenSSH-style hashed origin store (`HMAC-SHA-256` + 32-byte CSPRNG salt, constant-time comparison, anti-hostname-smuggling); SHA-256 integrity bindings in `TrustStore`, `SessionEvidenceStore`, and `POIObservedHistoryStore`; no cached authorization flags | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Annex I Part I (2)(g)/(i) — Availability & DoS Hardening** | Streaming payload abort via `readResponseWithinLimit`; hard UTF-8 byte ceilings (`1–16 MiB`); fixed per-request/total timeouts (`15 s` / `30 s`); refresh clamping (`5 s – 86,400 s`); bounded receipt queries | [`src/poiTransport.ts`](../src/poiTransport.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts), [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) |
| **Annex I Part I (2)(j) — Attack Surface Minimization** | 0 unsafe HTML/code-injection sinks in `src/*.ts` **and** `dist/*.js`; URL scheme allowlisting; EVSE-ID path-traversal guard; SSRF filter (incl. IPv4-in-IPv6); ESLint `strictTypeChecked` (`--max-warnings=0`) & TS 6; commit-SHA-pinned GitHub Actions with `permissions: { contents: read }` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`eslint.config.js`](../eslint.config.js), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |
| **Annex I Part II (1) — Machine-Readable & Validated SBOM** | Deterministic generation of **CycloneDX 1.6** (`sbom.cdx.json`) **and** **SPDX 2.3** (`sbom.spdx.json`) with PURLs, licenses, dependency graph, and SHA-512 hashes, plus 100% offline schema validation against SHA-256-pinned official schemas (`schemas/`) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs), CI job `supply-chain-audit` |
| **Annex I Part II (2)/(5) & Art. 14 — Vulnerability Handling & Reporting Readiness** | Confidential reporting via GitHub Private Vulnerability Reporting and PGP (`0xC6CBE6A4`); clear supported-version table (`0.4.x`). Supports commercial integrators in meeting **24h early-warning / 72h notification** timelines under Art. 14 CRA to ENISA/CSIRT | [`SECURITY.md`](../SECURITY.md), [`CHANGELOG.md`](../CHANGELOG.md) |
| **Annex I Part II (8) & Annex VII — Technical Documentation & Reproducibility** | Intended purpose, architecture (Section 2), threat model (Section 3), traceability matrix (Section 5), cryptography inventory (Section 6), two-pass reproducible builds and automated **cross-OS byte-for-byte comparison (Linux vs. Windows vs. macOS)** over published files, uncompressed `.tar`, and `.tgz` archives | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |

### 4.3 EU NIS2 (Directive (EU) 2022/2555 & German BSIG) — Supply-Chain Evidence for Operators (CPOs / Municipal Utilities / eMSPs)

Charge Point Operators (CPOs), municipal utilities, and energy suppliers fall under **EU NIS2** risk-management and incident-reporting obligations in the **Energy sector (Annex I Sector 1 Electricity)**. Although NIS2 does **not** establish a Notified-Body product certification, operators must demonstrate supply-chain and client-software assurance during BSI audits. `ChargyGUI.TS` provides the following auditable evidence:

| NIS2 Article (Dir. 2022/2555) | Operator Obligation (CPO / eMSP) | Concrete Evidence Provided by `ChargyGUI.TS` |
|---|---|---|
| **Art. 21(2)(d) — Supply-Chain Security** | Traceability of components, third-party libraries, build integrity, and supplier CI hardening | Deterministic & **offline schema-validated CycloneDX 1.6 & SPDX 2.3 SBOMs**, lockfile-pinned dependencies (`package-lock.json`), cross-OS byte-identical builds across Linux, Windows, and macOS (`SHA512SUMS.txt`, `TARBALL-SHA512SUMS.txt`, `.tgz`), packed-tarball consumer verification (`npm run test:consumer`), commit-SHA-pinned GitHub Actions with `permissions: { contents: read }`, daily/CI `npm audit` |
| **Art. 21(2)(e) — Security in Acquisition, Development & Maintenance incl. Vulnerability Handling** | Structured vulnerability disclosure, patching, and secure development lifecycle | [`SECURITY.md`](../SECURITY.md) (Private Vulnerability Reporting + PGP `0xC6CBE6A4`), strict static analysis (`tsc`, `eslint --max-warnings=0`), documented change classification & PTB-freeze rules (Section 8), complete [`CHANGELOG.md`](../CHANGELOG.md) |
| **Art. 21(2)(f) — Assessing Effectiveness of Cybersecurity Risk-Management Measures** | Continuous, reproducible technical verification rather than paper-only assertions | Automated CI verification across Ubuntu, Windows & macOS: 20 Vitest suites (208 tests incl. XSS/SSRF/concurrency/integrity audit on `src/` & `dist/`), **34 enforced per-file branch-coverage gates** (`npm run test:coverage`), strict packed-consumer test (`npm run test:consumer`), headless Chromium migration test against compiled `dist/`, daily Nightly run with floating-dependency check & audit report |
| **Art. 21(2)(h) — Policies and Procedures for Cryptography & Encryption** | Transparency on cryptographic algorithms, transport encryption, and post-quantum readiness | Full cryptography inventory (Section 6): enforced `https:`/`wss:` by default, `HMAC-SHA-256` with 256-bit CSPRNG salt in TOFU store, `SHA-256` content integrity; delegated verification to `@open-charging-cloud/chargy-core` (incl. FIPS 204 ML-DSA migration path) and `@open-charging-cloud/wwcp-poi` |
| **Art. 23 — Incident Reporting Obligations (24h / 72h / 1 month)** | Operators must notify the BSI of significant incidents within statutory deadlines | Confidential initial coordination via [`SECURITY.md`](../SECURITY.md) and GitHub Security Advisories with unambiguous affected version ranges (currently `< 0.8.0`, see [`SECURITY.md`](../SECURITY.md)), enabling integrating operators to perform impact assessments within 24h/72h windows |

---

## 5. Traceability Matrix (Requirement / Module → Code → Positive & Negative Tests)

### 5.1 Functional Areas (Presentation, Transport, Trust & POI)

| Area / Feature | Layer | Source File(s) & Key Symbols | Positive Test Cases (Expected Behavior) | Negative & Edge-Case Tests (Attack / Rejection) |
|---|---|---|---|---|
| **Legally relevant measurement detail renderer** | A | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) (`renderMeasurementDetails`, `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (fields, hex highlighting, OCMF, `preformatted`, `text`, `leadingFour`/`derXY`/`plain` public key, `rs`/`derRS`/`plain` signature, `data-state` badge, PKI callback, header restore, async `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (XSS neutralization in status items & signer names, safe single-pass substitution against `$&`/`{cryptoAlgorithm}`, discarding superseded concurrent renders & rejections, missing method, returned `Error`) |
| **XSS-free DOM helpers & Pretty JSON** | A | [`src/domHelpers.ts`](../src/domHelpers.ts) (`escapeHTML`, `createDiv`, `createDiv2`, `setIconContent`, `setLocalizedContent`, `createSafeExternalLink`, `renderPrettyJSON`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (encoding, text nodes, `https://` links with `rel="noopener noreferrer"`, allowed `span.important`, decorative `aria-hidden` icon) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (XSS in JSON keys/values/label resolver, rejection of `javascript:` and `data:` URLs as text nodes, neutralization of injected `<img>`/`<b>`/`<script>` tags) |
| **WELMEC 7.2 session separation (`WeakMap`)** | A | [`src/sessionUIState.ts`](../src/sessionUIState.ts) (`SessionElementRegistry`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (`set`/`get`/`delete` binds DOM element externally) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (explicitly asserts `"GUI" in session === false` — Core object remains untouched) |
| **Visual security fingerprints** | B | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) (`fingerprintBytes`, `drunkenBishop`, `renderSecurityFingerprint`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (deterministic 17×9 `drunken-bishop-v1` raster, visit sum = `bytes.length * 4`, SVG `<rect>` rendering & attributes) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (rejection of empty strings, non-hex characters, and inputs > 64 bytes) |
| **EVSE-ID & POI URL validation** | B | [`src/poiURLs.ts`](../src/poiURLs.ts) (`stationEVSEId`, `stationProofURL`, `stationPriceStatementsURL`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (trimming, canonical `/EVSEs/<id>/proof` and `/priceStatements` construction stripping query/fragment) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (rejection of path traversal `../escape` and whitespace in EVSE IDs) |
| **POI transport & streaming ceiling** | B | [`src/poiTransport.ts`](../src/poiTransport.ts) (`getDefaultPOIFetch`, `setDefaultPOIFetch`, `readResponseWithinLimit`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (override & restore of fetch bridge, valid payload within byte ceiling) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (hard abort when `maxPayloadBytes` is exceeded) |
| **LiveLink SSRF guard & hashed TOFU origin store** | B | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) (`upsertTrustedOrigin`, `matchesTrustedOrigin`, `isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`, `sanitizeTrustLabel`, `trustLabelForOrigin`, `parseTrustedOriginsStore`, `pruneExpiredTrustedOrigins`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (HMAC-SHA-256 matching, per-entry random salts, no plaintext origin in JSON, HTTPS/WSS allowed, loopback in dev mode, idle-expiry pruning) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (rejection of `http:`, `javascript:`, `file:`, loopback, RFC 1918, link-local, IPv4-mapped IPv6, `__proto__`/`toString`/unknown algorithms, malformed base64, hostname smuggling, control/bidi chars, corrupt store JSON) |
| **Browser file type detection, SVG normalization & live input prefilter** | B / C | [`src/browserFiles.ts`](../src/browserFiles.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts) (`browserFileTypeFromName`, `browserFileTypeFromNameOrData`, `browserFileNameFromNameAndType`, `normalizeDroppedSVGImageData`, `originalLiveInput`, `hasSessionPOIContext`, `readSessionPOIEvidence`, `evidenceForSession`, `replaceSessionPOIEvidence`, `exportSessionPOIEvidence`, `sessionEVSEId`, `liveEVSEId`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (all image MIME types, XML/SVG normalization, POI evidence parse/associate/replace/export round-trip, consistent EVSE IDs) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (binary PNG in live input does not throw, malformed/competing/wrong-EVSE POI evidence rejected, invalid export rejected, conflicting EVSE IDs throw) |
| **Bundled public keys (JSONL), evidence archive & migration** | B / C | [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (`parseTrustedPublicKeysJSONL`, `sessionEvidenceId`, `readStoredSessionEvidence`, `SessionEvidenceStore`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (valid COSE Ed25519 JSONL keys, valid empty JSONL, valid SHA-256 evidence record), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (IndexedDB v1→v2 migration, cursor pagination `listPage()`, re-verification via `get()`, deletion against compiled `dist/`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (rejection of UTF-8 BOM, duplicate key IDs, malformed JSONL with line number, tampered archive documents via digest mismatch, multibyte UTF-8 `policySnapshot` > 2 MiB, damaged v1 record in IndexedDB) |
| **Trust anchors, roaming networks, POI loaders & verification views** | B / C | [`src/roamingNetworks.ts`](../src/roamingNetworks.ts), [`src/anchorKeyTrust.ts`](../src/anchorKeyTrust.ts), [`src/trustAnchorPreview.ts`](../src/trustAnchorPreview.ts), [`src/trustAnchorData.ts`](../src/trustAnchorData.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/sessionPriceData.ts`](../src/sessionPriceData.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts), [`src/sessionMeterKeyView.ts`](../src/sessionMeterKeyView.ts), [`src/meterKeyProvenance.ts`](../src/meterKeyProvenance.ts), [`src/poiConsistencyView.ts`](../src/poiConsistencyView.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts) | [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts) (policy-scoped key trust states, display-name fallback, QR/JSON/URL anchor parsing & preview rendering, mirror fallback on HTTPS station proof & session price loaders, all meter-key & consistency states, every measurement-key source & certificate-trust state, `MemoryPOIObservedHistory`, `MemoryWitnessPolicy`) | [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts) (unverified roaming-network isolation, expired/deleted/unknown keys, invalid anchors, transport-policy & HTTP-error blocking, witness query bounds & 1 MiB policy cap, observed-history scope/generation mismatch & abort) |
| **Historical session panel (3-state display)** | C | [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) (`HistoricalSessionPanel`) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (fully verified session with `bindings`/fingerprint SVG via `ownerDocument`, `valid` state, checkpoint & witness rows) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (`invalid-signature`, `unsupported`, `identity-conflict` & `record-conflict` with invalid signatures, missing inclusion) |
| **CTR-EV verification views & Dual-Custody merge UI** | C | [`src/evLocalization.ts`](../src/evLocalization.ts), [`src/evVerificationViews.ts`](../src/evVerificationViews.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) (`EVSessionPanel`, `renderDualCTRMergeView`, `resolveEVLabel`, `resolveI18NString`) | [`tests/evSessionPanel.test.ts`](../tests/evSessionPanel.test.ts) (full EV session panel with measurements, clock steps, confirmations, reconciliation, CP events, consistent Dual-CTR merge, EN/DE localization, empty state for station-only CTRs) | [`tests/evSessionPanel.test.ts`](../tests/evSessionPanel.test.ts) (unproven vs. proven omitted vehicle rejections, `DUAL_CTR_STATION_READING_CONFLICT`, `DUAL_CTR_CONFIRMATION_CONFLICT`, XSS neutralization of `<script>`/`<img>` in confirmation IDs & descriptions) |
| **PTB DCC v3.4.0 & Report v5/v6 verification views** | C | [`src/dccVerificationView.ts`](../src/dccVerificationView.ts), [`src/measurementTrace.ts`](../src/measurementTrace.ts), [`src/verificationReviewView.ts`](../src/verificationReviewView.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) (`renderDCCVerificationView`, `renderReportDCCVerification`) | [`tests/dccVerification.test.ts`](../tests/dccVerification.test.ts), [`tests/reportCompatibility.test.ts`](../tests/reportCompatibility.test.ts) (archived v5 and current v6 report JSON/mCBOR round-trip, the five separate answers per certificate (`binding`, `schema`, `signature` including `notCheckable`, `signer`, `contentBasis`) with unauthenticated contents labelled before the details they qualify, the certificates the record declares (`declaredMeters`) listed apart from the checked results, certificates checked without laboratory keys shown as `not-evaluated` and unauthenticated, `dccTrustSha256` with algorithm-prefixed digest, hybrid ML-DSA+classical / PQC / classical / unsigned profiles, DCC-backed GUM balance, V2G bias, 4-wire HPC connector check, reading-trace link to `/dccVerification/balances/<direction>`, synced `dist/core/i18n.json` for all 22 `DCC_*` codes, each finding code explained through the host `localize` from Core's `i18n.json` with the code kept visible, Chromium rendering with real `toggle` events in [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts), declared but unchecked certificates named as unchecked in the EV panel (station and vehicle meters, through Core's `collectSessionDeclaredDCCs`) and in the report view for reports up to v5) | [`tests/dccVerification.test.ts`](../tests/dccVerification.test.ts) (untrusted signers, understated uncertainty, operating-range violations, degraded connector heat/loss, older v1–v4 empty fallback, out-of-range session `RangeError`, XSS neutralization of `<script>`/`<img>`/`<b>` in certificate IDs, laboratory names & models, and of a laboratory name carrying `<img onerror>` in Chromium; a declared certificate source stays text and never becomes a link; malformed declared digests are shown as declared, never normalized into a valid-looking one) |
| **Stored entries that are refused or damaged** | C | [`src/trustStore.ts`](../src/trustStore.ts), [`src/rejectedEntryView.ts`](../src/rejectedEntryView.ts), [`src/trustManagement.ts`](../src/trustManagement.ts), [`src/stationProofPanel.ts`](../src/stationProofPanel.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts) (`listTrustSnapshot`, `stationProofSnapshot`, `renderRejectedEntry`, `storedText`, `discard`), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts) (`snapshot`, `reset`) | [`tests/trustStore.browser.ts`](../tests/trustStore.browser.ts) (database entries written by the published GUI 0.9.0 in Chromium; the usable anchor and proof keep working beside the refused ones), [`tests/poiObservedHistory.browser.ts`](../tests/poiObservedHistory.browser.ts) (a damaged version history beside an intact one; reset by the saved id alone) | [`tests/trustStore.browser.ts`](../tests/trustStore.browser.ts) (anchors naming user information, a host that is not ASCII or an ambiguous IPv4 address authorize nothing, even with a key the user trusted before; reading changes no stored entry; a refused witness policy is an error, never an empty policy), [`tests/poiObservedHistory.browser.ts`](../tests/poiObservedHistory.browser.ts) (a damaged history is an error, never an empty one; the first click only warns; the intact history still detects a rollback) |
| **Errors and warnings Core states** | C | [`src/sessionNotices.ts`](../src/sessionNotices.ts) (`sessionNotices`, `renderSessionNotices`) | [`tests/sessionNotices.test.ts`](../tests/sessionNotices.test.ts) (records signed in the test and verified by the installed Core: each session of an OCMF file with its own readings and result, unreadable records, outdated cryptography and unfinished transactions as notes beside a valid result) | [`tests/sessionNotices.test.ts`](../tests/sessionNotices.test.ts) (edited value, time and unit name the reason; at most 50 notices; foreign text stays text) |

### 5.2 Cross-Cutting, Security & WELMEC/CRA/NIS2 Requirements

| Requirement | Regulatory Reference | Source File(s) | Automated Verification |
|---|---|---|---|
| **Zero HTML/script-injection sinks (`src/` & `dist/`) & Core asset fidelity** | WELMEC 7.2, PTB-A 50.7, EU CRA Annex I Part I (2)(j) | All `src/*.ts`, compiled `dist/*.js` & `dist/core/*` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (scans `src/*.ts` **and** `dist/*.js` for 11 forbidden sinks incl. `innerHTML`, `DOMParser`, `setHTMLUnsafe`, `createContextualFragment`, `srcdoc`, `eval`, string `setTimeout`; byte-for-byte comparison of `dist/core/*` against `@open-charging-cloud/chargy-core`) |
| **No network access outside the transport bridge (`src/` & `dist/`)** | EU CRA Annex I Part I (2)(d)/(e), EU NIS2 Art. 21(2)(d) | All `src/*.ts` and compiled `dist/*.js` except [`src/poiTransport.ts`](../src/poiTransport.ts) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (fails on `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `RTCPeerConnection`, `importScripts` or a dynamic `import()` in any other module, and checks that the rule detects the one `fetch` of the bridge) |
| **Strict static type, lint & packed-consumer verification** | EU CRA Annex I Part I (1)/(2)(j), EU NIS2 Art. 21(2)(e)/(f) | [`tsconfig.json`](../tsconfig.json), [`tsconfig.build.json`](../tsconfig.build.json), [`eslint.config.js`](../eslint.config.js), [`scripts/test-packed-consumer.mjs`](../scripts/test-packed-consumer.mjs) | `npm run typecheck` (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`), `npm run lint` (`strictTypeChecked`, `--max-warnings=0`), & `npm run test:consumer` (strict `NodeNext`, `skipLibCheck: false`, all package exports incl. CTR-EV & embedded `sourcesContent` verified from packed `.tgz`) |
| **Enforced per-file branch-coverage gates (34 modules)** | WELMEC 7.2, EU CRA Annex I Part I (1), EU NIS2 Art. 21(2)(f) | [`vitest.config.ts`](../vitest.config.ts) | `npm run test:coverage` (`@vitest/coverage-v8` enforcing 34 per-file branch thresholds across all 3 Layer-A modules, all 8 Layer-B modules, and 23 Layer-C/CTR-EV/DCC modules in CI job `supply-chain-audit`) |
| **Cross-OS reproducible build artifacts & checksums** | WELMEC 7.2 (software identification), EU CRA Annex I Part II (8), EU NIS2 Art. 21(2)(d) | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | `npm run verify:reproducible` + `sha256sum -c` / `sha512sum -c` (`SHA*SUMS.txt` & `TARBALL-SHA*SUMS.txt`) + automated cross-OS comparison (`reproducible-build-matrix` & `reproducible-build-compare` across Linux, Windows, and macOS in CI) |
| **Deterministic & schema-validated SBOM (CycloneDX 1.6 & SPDX 2.3)** | EU CRA Annex I Part II (1), EU NIS2 Art. 21(2)(d) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | `SOURCE_DATE_EPOCH=... npm run sbom`, byte comparison (`cmp -s`) & `npm run sbom:validate` against SHA-256-pinned offline schemas (`schemas/`) in CI job `supply-chain-audit` |

---

### 5.3 Packed GUI regression evidence (21 December 2026)

The packed consumer checks [21 public types](../scripts/consumer-contracts.mts) in both assignment directions against ChargyCore and WWCP/POI. TypeScript 6 and 7 compile them with `strict`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` enabled and `skipLibCheck` disabled. Only Core’s completeness assessment can mark a live session as complete.

| Test configuration | Evidence and limits |
|---|---|
| GUI 0.10.0, locked Core 0.28.0, POI 0.10.0, @noble/hashes 2.5.1 | `npm run test:consumer -- --browser` checks the extracted package in Node and Chromium, including missing dimensions, literal diagnostic text, and short and long Merkle paths. The consumer requires the report, DCC and long-term APIs with both TypeScript 6 and 7. |
| Core [dc8c3e35](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/dc8c3e35b36c7d5b8c2dbaef8a5ae1094ede1300/documentation/SoftwareAudit.md) and POI [b0bfe250](https://github.com/OpenChargingCloud/WWCP_POI.TS/blob/b0bfe250067e4296357b6f95c11db54f6e215929/docs/audit/requirements.md) | These links identify the upstream software audit and requirements catalogue. GUI evidence comes from the tests below. The commits match the release tags of both npm packages (`@open-charging-cloud/chargy-core@0.28.0`, `@open-charging-cloud/wwcp-poi@0.10.0`). Clean builds of both tags reproduce the npm tarballs byte for byte (Core SHA-1 `3a07bcf7…`, 2,070,733 bytes; POI SHA-1 `c33c09a3…`, 1,487,914 bytes). |
| Published packages and source builds with the same test vectors | [Shared regression cases](../scripts/test-release-cases.mjs) exercise both runtimes. They check escaped duplicate JSON names, invalid Merkle paths, a foreign checkpoint with a matching price root, malformed or reversed tariff bounds, and mixed or truncated OCPI/OCMF groups. The German and English views expose the original diagnostic codes. The checkpoint case isolates membership and does not authenticate the modified checkpoint. |
| Pinned Node consumer | [Signed vectors](../scripts/test-poi-vectors.mjs) exercise composite keys, revocation, source isolation, price and checkpoint policy, reports v1–v4 and v6 (v6 with PTB DCC trust, meters and balance, and without laboratory keys as unauthenticated), decision references, mCBOR, VEP changes, time quorum and renewal. The browser also exercises a VEP replay. Replay alone cannot establish historical authority. |

The signed CTR-EV fixture yields a difference of 0.1 kWh. The station uncertainty and the loss estimate are unsigned. Node and Chromium check the `unknown` verdict, the absence of a calculated residual and the findings for the charging direction.

The [long-term tests](../scripts/test-long-term.mjs) use signed fixtures with
the pinned packages in Node and Chromium. They distinguish absent role
bindings, a revoked key, an unauthorized EV signer and a rejected
countersignature. With the same valid replay, the first round stays protected
when the next round's upper time bound is one millisecond before retirement.
At retirement Core reports `PROTECTION_GAP`. A later quorum cannot repair it.
Archive checks distinguish missing commits from missing price or status
checkpoints. The integrity-only path never grants signer authority.
The [DOM tests](../tests/longTermReview.test.ts) exercise both languages.
The 90% branch threshold applies to `longTermView.ts` only. Separate package
tests exercise the verifier adapters outside Vitest coverage.

After generating both SBOMs, run `npm run sbom:tree`. The [installed-tree check](../scripts/verify-installed-tree.mjs)
compares both dependency graphs with `npm ls --omit=dev --all`. On Windows x64 the
lockfile inventories contain 43 components excluding the GUI. Of these, 33 were installed
with 56 dependency edges, including TypeScript 6.0.3 as an optional peer. Ten optional
platform binaries were absent. This inventory covers the locked build only.

### 5.4 Report compatibility and reading evidence

The [compatibility tests](../tests/reportCompatibility.test.ts) pin six report
digests and check JSON and mCBOR round trips against the same decision log.
They reject a mismatched log in either format. Opening a standalone report
does not authenticate its contents or recover the original input files.

| Report | Fixture | Expected evidence |
|---|---|---|
| v1 | `ptb.json`, `ptb.mcbor` | Same digest in both archived encodings. No inferred key source. |
| v2 | `historical.report.json` | Historical key binding per signed OCMF document. Reject a different meter or duplicate document digest. |
| v3 | `historical.embedded.report.json` | Key sources and verified proof references linked by commit ID within the session. |
| v4 | `ev.report.json` | Directional balance with the original decision. Since 0.23.0 Core rejects unsigned station uncertainty, loss estimates and auxiliary meters in a populated reference budget. |
| v5 | `DCC/dc-overbilling-60kwh.v5.report.json` | PTB DCC v3.4.0 trust digest (`policy.dccTrustSha256`), verified station/vehicle DCC meters, and DCC-backed GUM energy balance linked to reading traces via `/sessions/0/dccVerification/balances/charge`. Made by Core 0.26.0 and kept unchanged as an archive; [`SOURCE.json`](../tests/fixtures/DCC/SOURCE.json) pins its digest. |
| v6 | `DCC/dc-overbilling-60kwh.report.json` | The same scenario with Core 0.28.0: the five answers per certificate (`binding`, `schema`, `signature`, `signer`, `contentBasis`) and the declared certificates (`declaredMeters`). The inputs are copied unchanged from ChargyCore.TS `v0.28.0` ([`SOURCE.json`](../tests/fixtures/DCC/SOURCE.json)); [`tests/fixtureProvenance.test.ts`](../tests/fixtureProvenance.test.ts) rebuilds the report from them with the installed Core and requires the same bytes. |

[Reading traces](../src/measurementTrace.ts) preserve the report hash, JSON
Pointers and individual Core decisions. The station balance belongs to the
meter and direction. It does not certify one reading. The report view resolves
details on demand and keeps session trust separate from the signature.

`npm run test:coverage:combined` merges V8 coverage from 208 Node and 18
Chromium tests. In addition to the 34 Node gates, the combined run checks
branches in TrustStore (50%), refused entries (70%), the version history (60%), live POI (65%), the report view (75%), reading
traces (80%) and the evidence API (90%). Separate packed tests are excluded. The CI artifact
contains `combined-coverage/coverage-summary.json`.

After `npm run verify:reproducible`, `npm run test:installed` verifies the
manifest and SHA-512 before installing the tarball outside the checkout
with scripts disabled and strict peer resolution. It checks ESM imports,
one shared POI installation and the TypeScript 6 and 7 consumer contracts.
Registry resolution may change independently of the build lockfile.

The same job publishes `artifacts/consumer/` with `sbom.cdx.json`,
`sbom.spdx.json`, `installed-tree.json` and `dependency-diff.json`. Both
inventories must pass schema validation and agree with the installed npm
graph. The diff records the tarball SHA-512, release lockfile SHA-256,
platform, architecture and Node version. It lists added and removed packages
and edges, absent optional packages and concurrent versions separately.
Different integrity hashes for the same package identity fail the check.
See the [comparison tests](../scripts/consumer-dependencies.test.mjs).

### 5.5 Software identity, signatures and timestamps

Since ChargyCore 0.24.0 the [report view](../src/verificationReviewView.ts) also
shows the identity of the checking application, the signatures about a package
and its timestamps. Core decides every result. The GUI only displays it and
passes host decisions on.

| Property | Evidence |
|---|---|
| Software identity is labeled as a claim | [`tests/verificationEndorsements.test.ts`](../tests/verificationEndorsements.test.ts): name, version, components and delivered files with the note that they prove neither the build nor its integrity. |
| Claimed and independent time stay separate | Same test: the creation time is labeled as claimed. Without a timestamp the view states that no independent time evidence exists; with one it refers to the long-term review. |
| Each signature is checked separately | Same test: `verified`, `roleMismatch`, `unknownSigner` and unchecked without local keys. Imported text such as `<img src=x>` stays text. |
| The statement follows from the latest attempt | [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts) checks that a failed settings request or replay clears prior results. A completed replay can state `replayed` even on disagreement. Otherwise only `acknowledged` is available. |
| Service consent and retries | [Node](../tests/verificationService.test.ts) and [Chromium](../tests/verificationReview.browser.ts) check that consent actions stay locked while pending and after success. Host errors, cancellation and timeout permit a new decision without automatic submission. |
| Foreign and copied replays are rejected | `tests/verificationEndorsements.test.ts`: a replay of another package or a copy cannot be signed as `replayed`. Standalone reports cannot be signed. |
| Only digests leave the device | Browser test: the host receives the time request and returns a token. The review appends it structurally; `reviewLongTermArchive` authenticates it. |
| Endorsements never change the run | `withEndorsement` and `withTimestamp` return a new review with the same report and the same VEP. The VEPL round trip keeps chain and report. |
| An answered package stays open | Same test: an endorsement after a time round is accepted, and the next round covers it. |
| The replay outcome is shown in full | Same test: `reproduced`, `reportMatches`, `findingsMatch`, `policyMatches` with its digest, `manifestSignature` and both report digests of Core 0.24.0, and the replaying implementation and application. |
| The role `service` is named as a third party | Same test: "Verification service, signing for its operator", with the operator it states. |
| The application check names the release | [`tests/verificationService.test.ts`](../tests/verificationService.test.ts): the release the signer matched with name, version, commit and files, the reference with its digest and the note that the link alone proves nothing. Core's `applicationBuildDigest` of the identity and of the release print the same value for a confirmed package. The endorsement, the preview and the service answer use one module, [`applicationCheckView.ts`](../src/applicationCheckView.ts). |

A printable or PDF/A-3 version is not part of this release.

### 5.6 Signing preview and the verification service flow

A web application cannot hold a key that identifies the operator of the page.
It therefore signs nothing: a [verification service](../src/verificationService.ts)
replays the package with an implementation of its own and signs an endorsement
with the role `service`. The GUI supplies the notice, the checks and the result
view; the operator, the purpose wording, the transport, the pinned service key
and the time services come from the host.

| Property | Evidence |
|---|---|
| The signature preview is what is actually signed | [`tests/verificationEndorsements.test.ts`](../tests/verificationEndorsements.test.ts): the frozen payload of Core's `previewEvidenceEndorsement` is compared with the claim that is actually signed, context included; the preview and the signature are built from one input. |
| A missing replay is stated, not hidden | Same test and [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts): without a replay the preview and the signature say that none took place; a replay of other bytes or a copied result is refused. |
| The notice names what leaves the device | [`tests/verificationService.test.ts`](../tests/verificationService.test.ts): the original records, the operator, the purpose, the storage without automatic deletion, the fingerprint and every original file with its hash, in German and English. |
| It is not a consent dialog | Same test: the second button keeps the package here, and the result view then labels the report as having no service signature. |
| The answer is checked against the pinned key only | Same test: `verified` for the pinned key, `unknownSigner` for another, `missing` without a `service` endorsement. Keys are never taken from the answer. |
| A substituted or shortened chain is refused | Same test: a chain around other bytes is not adopted, and a chain that dropped signatures sent with the package is refused. Core's `chainExtends` decides, time rounds included. |
| The GUI opens no connection | The transport is a host callback (`ServiceTransport`); the tests drive the flow through a stub. [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) fails if any module other than the POI transport bridge, in `src/` or `dist/`, calls `fetch`, `XMLHttpRequest`, `WebSocket` or another network API. |
| A signed refusal is never shown as a confirmation | Same test: the outcome is read from the signed claim, so `findingsMatch: false` is labeled as a refusal with the fingerprint of the pinned key, and imported text such as `<img src=x>` stays text. |
| The differences of a refusal are recomputed, not believed | Same test: they come from the service's own report in the chain, which the signature binds; a refusal without that report does not open. |
| The time round is checked, for an unsigned package too | Same test: long-term report v4 with `manifest: null` and the round of the answer; without configured time services the view says the timestamp is unchecked. A fresh round reads as not settled yet (`NOT_YET_SETTLED`), with the note that this is a wait and not a verdict. If the time services fail, the result of the signature stays and the reason is shown. |
| The application identity stays a claim | Same test: the notice states that nothing in the identity is verified and that the independent replay compensates for it; a service's `applicationCheck` is labeled as the signer's claim. |
| The display matches Core's own expectations | [`tests/verificationReportFlow.test.ts`](../tests/verificationReportFlow.test.ts): the export, a report checked without the meter-key trust, a tampered export and the four service answers of the ChargyCore.TS `v0.28.0` fixtures are checked against their `expected.json`, the v4 time assessment included. An export of Core 0.27.0 is kept as an archive: replayed today it is explained as a version difference, and other findings are left open instead of being called a forgery. Reports of ChargyCore.RS and ChargyCore.NET show the name of their implementation. [`tests/fixtureProvenance.test.ts`](../tests/fixtureProvenance.test.ts) fails if the installed Core is not the build that generated them. |

Open points of the flow, including the ones that Core and the service API still
have to answer, are recorded in
[`2026-12-17-verification-report-gui.md`](2026-12-17-verification-report-gui.md).

Since Core 0.27.0 every declared calibration certificate is checked, with or
without laboratory keys, and the result answers five questions separately:
does it match the declared digest (`binding`), is it schema-valid (`schema`), is
the signature intact or not checkable (`signature`), did a configured laboratory
key sign it (`signer`), and are its contents therefore authenticated
(`contentBasis`). The GUI shows all five and labels unauthenticated contents
before the details they qualify; only `trusted` grants calibration authority,
and the GUI never derives it. The certificates the record declares
(`declaredMeters`) are listed apart from the checked results, as text, never as
links. The notice for unchecked certificates remains for reports up to v5 and
for hosts that switch the check off (`dccTrust: null`). The change requested
from Core, now delivered, is recorded in
[`2026-12-21-dcc-anzeige-ohne-laborschluessel.md`](2026-12-21-dcc-anzeige-ohne-laborschluessel.md).

## 6. Cryptography Inventory, Key Lengths & Conscious Limitations

### 6.1 Cryptographic Primitives & Visualization Directly Used in `ChargyGUI.TS`

`ChargyGUI.TS` implements **no signature algorithms or elliptic-curve arithmetic of its own**. Only the following primitives are invoked directly:

| Primitive / Mechanism | Standard | Key / Output Length | Implementation | Usage in `ChargyGUI.TS` |
|---|---|---|---|---|
| **HMAC-SHA-256** | RFC 2104 / FIPS 180-4 | 256-bit key (fresh 32-byte salt per entry) → 256-bit MAC | `@noble/hashes/hmac.js` + `@noble/hashes/sha2.js` in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L134-L207) | OpenSSH-style hashing of stored LiveLink origins (movement-profile & harvesting protection; constant-time byte comparison) |
| **SHA-256 (Content Addressing & Integrity)** | FIPS 180-4 (+ RFC 8785 Canonical JSON or deterministic fixed-key `JSON.stringify`) | 256 bits (32 B / 64 hex chars) | `hash("sha256", ...)` & `canonicalJSONBytes` from `@open-charging-cloud/wwcp-poi` | Deterministic storage IDs, policy/network identities & integrity digests in [`src/trustStore.ts`](../src/trustStore.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (fixed-key `JSON.stringify`; `savedAt` intentionally outside content ID), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts) |
| **CSPRNG (`getRandomValues`, `randomUUID`)** | W3C Web Crypto API | 256 bits (salt) / 122 bits entropy (UUIDv4) | Runtime `crypto.getRandomValues` & `crypto.randomUUID` | Fresh 32-byte salts in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L246), revision/generation IDs preventing races in [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts#L48) and [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts#L47) |
| **Drunken Bishop (`drunken-bishop-v1`)** | Compatible with OpenSSH / Styx | Input: 1–64 bytes (8–512 bits) → 17×9 visit matrix | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts) | **Non-cryptographic visual representation** of hex fingerprints (human recognition aid only, not an identifier) |

### 6.2 Delegated Cryptography in Dependencies

All asymmetric signature verification, ASN.1 DER / COSE / CBOR decoding, and Merkle proofs are strictly delegated to the specialized core libraries:

| Dependency | Cryptographic Responsibility | Referenced Detailed Inventory |
|---|---|---|
| **`@open-charging-cloud/chargy-core@^0.28.0`** (re-exported via [`src/index.ts`](../src/index.ts), uses `@vanaheimr/dcc@0.7.0`) | Legal-metrology measurement verification (`ECDSA secp192r1/secp224k1/secp256r1/secp256k1/secp384r1/secp521r1`, `Ed25519`/`Ed448`, `ML-DSA-44/65/87`, `SHA-256/384/512`, strict ASN.1 DER, RFC 8785 Canonical JSON, LiveLink document signatures, meter-key binding, PTB DCC v3.4.0 XMLDSig & `mCBOR-DCC` COSE signatures incl. RFC 10073 hybrid PQC+classical) | See `ChargyCore.TS/documentation/AUDIT.md`, Section 6 |
| **`@open-charging-cloud/wwcp-poi@^0.10.0`** (single-instance via [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), uses `@vanaheimr/cose` & `@vanaheimr/metrological-cbor`) | Verification of WWCP-POI Trust Anchors, KeyStatements, ChargingStationProofs, Checkpoints, Merkle inclusion proofs, PriceStatements, witness publication receipts, trust transitions, `observedVersionsChecksum`, X.509 certificate chains of measurement keys, checkpoint evidence records & epoch recovery | Package `@open-charging-cloud/wwcp-poi@0.10.0` (`@noble/hashes`, `@vanaheimr/cose@0.21.0`, `@vanaheimr/metrological-cbor@0.16.0`) |

### 6.3 Conscious Limitations, Architectural Invariants & Fail-Closed Decisions

1. **No legal-metrology cryptography in the GUI layer:** `ChargyGUI.TS` never verifies measurement signatures itself; it displays only the verification models produced by `ChargyCore.TS`.
2. **No persisted "green flags" or authorization caches:** Neither `TrustStore`, `SessionEvidenceStore`, nor `POIObservedHistoryStore` stores reusable trust verdicts. Every call through `POITrustService` re-reads current local decisions transactionally and re-verifies original documents from local roots (including a post-I/O re-check against TOCTOU races).
3. **Policy-scoped isolation instead of global trust union:** Manually trusted keys apply strictly to a single anchor policy (`trustAnchorStorageId(anchor)`). Unverified or competing policies remain isolated in [`src/roamingNetworks.ts`](../src/roamingNetworks.ts); document-supplied recommendations (e.g., witness suggestions or trust transitions) never modify local trust automatically.
4. **Explicit limits of the hashed LiveLink origin store (`src/liveLinkTrust.ts`):** Like OpenSSH `HashKnownHosts`, the per-entry 32-byte salt prevents precomputed tables and cross-installation correlation. **Conscious limit:** Publicly known endpoint URLs can still be tested one guess at a time given local store access. Unknown algorithm identifiers are preserved but never match (fail-closed).
5. **Drunken Bishop is not a cryptographic hash function:** `drunken-bishop-v1` (17×9 raster) serves purely as a human pattern-recognition aid; [`renderSecurityFingerprint`](../src/securityFingerprintView.ts) always exposes the full hex fingerprint for exact comparison.
6. **Strict transport & SSRF policy (fail-closed):** External POI/LiveLink fetches default strictly to `https:` on public internet hosts (`credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, rejecting URL credentials). Development allowances (`ITransportAllowances`) can only be supplied via explicit caller/build parameters — never from document content.
7. **No private keys in the GUI layer:** `ChargyGUI.TS` holds, stores, and uses no private signing keys.
8. **Boundaries of IndexedDB integrity checks:** SHA-256 content IDs and checksums detect accidental corruption, schema drift, and naive tampering, but cannot provide hardware-backed protection against a fully compromised browser process or host attacker with write access to the browser database.

---

## 7. SBOM, Checksums & Reproducible-Build Verification

To ensure end-to-end traceability for PTB software freezes (SHA-512 software identification), **EU CRA Annex I Part II** (machine-readable & validated SBOM), and **EU NIS2 Art. 21(2)(d)**, reproducible scripts are included in the repository and executed automatically in GitHub Actions.

### 7.1 Local & CI Commands

| Command | Script | Purpose |
|---|---|---|
| `npm run verify` | `typecheck && lint && build && test` | Full static analysis (`node scripts/tsc.mjs --noEmit`, `eslint . --max-warnings=0`), build (`dist/` + `dist/core/*`), and Vitest suite (20 suites / 208 tests incl. XSS/SSRF/integrity audit on `src/` **and** `dist/`). The three `tests/*.browser.ts` suites are not part of it; `npm run test:coverage:combined` runs them in Chromium |
| `npm run test:coverage` | `vitest run --coverage` ([`vitest.config.ts`](../vitest.config.ts)) | Enforces **34 per-file branch-coverage gates** (`@vitest/coverage-v8`) across all 3 Layer-A modules (`80–100%`), all 8 Layer-B modules (`85–100%`), and 23 Layer-C/CTR-EV/DCC modules (`60–100%`) |
| `npm run test:consumer` | [`scripts/test-packed-consumer.mjs`](../scripts/test-packed-consumer.mjs) | Packs the real `.tgz`, verifies embedded `sourcesContent` in all 59 `.js.map` files, compiles a strict `NodeNext` (`skipLibCheck: false`) TypeScript consumer against all package exports (`.`, `./wwcp-poi`, `./i18n.json`, `./validationRules.json`, `./core/package.json`, `./package.json`), and executes it |
| `npm run verify:reproducible` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) | Runs **two clean builds** back-to-back, compares SHA-512 digests of both uncompressed `.tar` and compressed `.tgz` archives byte-for-byte, hashes all 247 packed files, and writes `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, `artifacts/TARBALL-SHA256SUMS.txt`, `artifacts/TARBALL-SHA512SUMS.txt`, `artifacts/build-manifest.json`, and the verified `artifacts/*.tgz` |
| `npm run verify:cross-os` | [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs) | Compares `build-manifest.json` outputs across Linux, Windows, and macOS (published files, uncompressed `.tar`, and `.tgz` digests) and emits JSON + Markdown reports |
| `npm run checksums` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) (`--checksums-only`) | Generates checksum manifests over the current build without running a second pass |
| `npm run sbom` | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs) | Generates deterministic **CycloneDX 1.6** (`artifacts/sbom.cdx.json`) and **SPDX 2.3** (`artifacts/sbom.spdx.json`) SBOMs via root-graph traversal of `package.json` and `package-lock.json` (with `--out-dir` & `SOURCE_DATE_EPOCH` support, SHA-512 integrity hashes, and full transitive runtime/optional dependency graph of `@open-charging-cloud/chargy-core@0.28.0` and `@open-charging-cloud/wwcp-poi@0.10.0`) |
| `npm run sbom:validate` | [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | Validates `artifacts/sbom.cdx.json` and `artifacts/sbom.spdx.json` **100% offline** against the SHA-256-pinned official schemas in `schemas/` (optional `--remote` for hash-verified online retrieval) |
| `npm run test:coverage:combined` | [`vitest.combined.config.ts`](../vitest.combined.config.ts) | Merges V8 coverage from the Node and Chromium projects and enforces the browser gates (`src/trustStore.ts`, `src/rejectedEntryView.ts`, `src/poiObservedHistory.ts`, `src/livePOISession.ts`, `src/verificationReviewView.ts`, `src/measurementTrace.ts`, `src/verificationEvidence.ts`) in addition to the 34 Node gates; honours `CHARGY_CHROMIUM_PATH` |
| `npm run test:installed` | [`scripts/test-installed-consumer.mjs`](../scripts/test-installed-consumer.mjs) | Checks the manifest and SHA-512 of the packed release, then installs the tarball outside the checkout with scripts disabled and strict peer resolution and verifies ESM imports, a single shared POI installation, and the TypeScript 6 and 7 consumer contracts |
| `npm run test:integration` | [`scripts/test-core-poi.mjs`](../scripts/test-core-poi.mjs) | Builds the SHA-pinned sibling checkouts of `ChargyCore.TS` and `WWCP_POI.TS` into a disposable workspace without changing them, and runs typecheck, lint, asset sync, coverage and the packed consumer against those exact trees |
| `npm run sbom:tree` | [`scripts/verify-installed-tree.mjs`](../scripts/verify-installed-tree.mjs) | Compares both SBOM dependency graphs with the installed production tree (`npm ls --omit=dev --all`), including dependency edges and absent optional platform binaries (`artifacts/installed-tree.json`) |
| `node scripts/test-archive.mjs` | [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) | Runs IndexedDB v1→v2 migration, pagination, integrity, and deletion tests in headless Chromium against the compiled `dist/sessionEvidenceStore.js`, and the explicit transaction abort of `TrustStore.importAnchor` on a damaged record and on a failed write against the compiled `dist/trustStore.js` |

### 7.2 CI Integration ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

All workflows run with least privilege (`permissions: { contents: read }`) and **commit-SHA-pinned GitHub Actions**. Two jobs need more: `macos`, which checks out no code, may start and cancel workflow runs (`actions: write`), and `reproducible-build-compare` may read their artifacts (`actions: read`). Every push and pull request executes four coordinated CI jobs:

1. **`verify` (multi-OS / multi-Node matrix):** `ubuntu-latest` (Node 24.11.0, the lowest supported, plus Node 24 & 26) and `windows-latest` (Node 24) run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` (with JUnit XML artifact upload), and `npm run test:consumer`.
2. **`supply-chain-audit` (`ubuntu-latest`, Node 24):**
   - `npm ci` (strict lockfile installation with SHA-512 integrity verification across all pinned registry packages)
   - `npm run verify:reproducible` (two-pass build determinism over published files, `.tar`, and `.tgz`)
   - Independent verification via GNU coreutils: `sha256sum -c` & `sha512sum -c` on `SHA256SUMS.txt`, `SHA512SUMS.txt`, `TARBALL-SHA256SUMS.txt`, and `TARBALL-SHA512SUMS.txt`
   - `npm run test:installed` checks the tarball in a separate project with both TypeScript versions.
   - `npm run test:coverage:combined` enforces 38 gates across Node and Chromium.
   - `npm run test:coverage` (enforcing all 34 per-file branch-coverage gates)
   - `node scripts/test-archive.mjs` (IndexedDB v1→v2 migration, pagination & integrity, and the explicit transaction abort of `TrustStore.importAnchor`, in headless Chromium against compiled `dist/`)
   - Deterministic SBOM generation with `SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom`, repeated-run byte comparison (`cmp -s`), and offline schema validation via `npm run sbom:validate`
   - `npm audit --omit=dev --audit-level=high` checking production dependencies for known vulnerabilities
   - Upload of all audit artifacts (`sbom.cdx.json`, `sbom.spdx.json`, `SHA*SUMS.txt`, `TARBALL-SHA*SUMS.txt`, `build-manifest.json`, `*.tgz`) as `audit-supply-chain-artifacts`
3. **`reproducible-build-matrix` (`ubuntu-latest`, `windows-latest`, `macos-latest`, Node 24, `TZ=UTC`):** Runs independent two-pass `npm run verify:reproducible` builds on all three operating systems and uploads each OS's manifest and checksum files. The `macos` job starts the macOS build as a separate run ([`macos-if-available.yml`](../.github/workflows/macos-if-available.yml)) and waits for it. If GitHub has no macOS runner free, macOS is skipped with a warning and only Linux and Windows are compared; the report lists the platforms it covers. A macOS build that ran and failed fails the CI run.
4. **`reproducible-build-compare`:** Downloads the Linux, Windows, and macOS manifests, asserts byte-identical `SHA256SUMS.txt`/`SHA512SUMS.txt` via `cmp -s`, runs `scripts/compare-cross-os-builds.mjs --out-dir artifacts/cross-os-report --github-summary`, and uploads `cross-os-reproducibility-report`.

In addition, [`.github/workflows/nightly.yml`](../.github/workflows/nightly.yml) runs daily across the full matrix, floating dependencies (`npm install --no-package-lock`), and `npm audit` (both runtime and dev dependencies).

### 7.3 Step-by-Step Verification Procedure for Auditors (PTB / CRA / NIS2)

An external auditor can independently verify any release on a clean machine (fully offline after a single `npm ci`):

```bash
# 1. Check out the exact git commit/tag and verify clean state
git checkout <release-tag-or-commit>
git status

# 2. Install exact pinned dependencies from package-lock.json
npm ci

# 3. Full verification (typecheck, ESLint --max-warnings=0, build, Vitest suite incl. src/ & dist/ security audit)
npm run verify

# 4. Enforce all 34 per-file branch-coverage gates & verify packed tarball consumer exports
npm run test:coverage
npm run test:consumer

# 5. Verify two-pass reproducibility and generate SHA-256/SHA-512 checksums incl. .tar/.tgz
npm run verify:reproducible

# 6. Independently verify checksums with OS utilities
sha256sum -c artifacts/SHA256SUMS.txt
sha512sum -c artifacts/SHA512SUMS.txt
sha256sum -c artifacts/TARBALL-SHA256SUMS.txt
sha512sum -c artifacts/TARBALL-SHA512SUMS.txt

# 7. Generate deterministic SBOMs (CycloneDX 1.6 & SPDX 2.3) and validate offline against SHA-256-pinned schemas
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom
npm run sbom:validate
npm run sbom:tree
```

The resulting SHA-512 digests of `dist/index.js`, `dist/measurementDetailsRenderer.js`, `dist/domHelpers.js`, `dist/sessionUIState.js`, and the packed `.tgz` archive can be checked directly against the hashes recorded in the release protocol or type-examination certificate.

---

## 8. Software Identification, PTB Freeze & Change Classification

### 8.1 Change Classification (WELMEC 7.2 / PTB Freeze)

Because the cryptographic checksums of an approved transparency software — including its legally relevant presentation layer (Layer A) — form part of the metrological approval documentation, **no silent automatic updates** are performed. Every change is classified unambiguously using the layer model (Section 2.2):

| Change Type | Affected Paths | Metrological Impact | Required Action |
|---|---|---|---|
| **Type 1 — Legally Relevant Presentation / Separation** | Source files in **Layer A** (`src/measurementDetailsRenderer.ts`, `src/domHelpers.ts`, `src/sessionUIState.ts`, `src/index.ts`, `scripts/sync-core-assets.mjs`) or changes to the pinned `@open-charging-cloud/chargy-core` version | Alters the legally relevant presentation or separation layer and changes the SHA-512 digest of frozen Layer-A artifacts | New uniquely versioned release, updated `SHA512SUMS.txt` + SBOM, change evaluation / notification to the competent Notified Body (PTB) prior to deployment in certified transparency software |
| **Type 2 — Transport, Convenience, Trust-UI, or Security Hardening** | **Layer B** (`src/liveLinkTrust.ts`, `src/poiTransport.ts`, `src/poiURLs.ts`, `src/browserFiles.ts`, `src/securityFingerprint*.ts`, `src/trustedPublicKeys.ts`, `src/roamingNetworks.ts`) or **Layer C** (WWCP-POI / Live transparency / archive / price binding) | Does **not** alter legal-metrology measurement rendering or software separation (Layer-A file hashes remain identical), but updates the overall package checksum | New versioned release with complete `git diff` evidence (unchanged Layer-A files verifiable via `git diff <old-tag>..<new-tag> -- src/measurementDetailsRenderer.ts src/domHelpers.ts src/sessionUIState.ts`), updated SBOM & `SHA512SUMS.txt` |
| **Type 3 — Non-Runtime Changes** | `tests/**`, `scripts/**`, `schemas/**`, `.github/**`, `documentation/**` | No change to `dist/*.js` or `dist/*.d.ts` (identical module hashes; `documentation/AUDIT*.md` changes only documentation entries inside the tarball) | Verifiable via unchanged SHA-512 hashes across all `dist/*.js` files |

### 8.2 Coordinated Vulnerability Disclosure
- **Reporting channel:** Exclusively confidential via GitHub Private Vulnerability Reporting or PGP-encrypted email to `info@graphdefined.com` (Key ID `0xC6CBE6A4`, Fingerprint `3CD0 09F4 0008 616A 91D0 7646 2DD3 B48B C6CB E6A4`; see [`SECURITY.md`](../SECURITY.md)).
- **Transparency for operators:** Security fixes are published as clearly versioned releases with traceable `git diff`, SBOM diff, and updated checksum manifests — explicitly accounting for legal-metrology recertification cycles.

---

## 9. Transparent Disclosure: Known Limitations & Boundaries

For an objective audit assessment, known boundaries, open roadmap items, and explicit non-goals are documented transparently:

| Item | Current State | Assessment & Rationale |
|---|---|---|
| **Layer C coverage** | The 23 Layer-C thresholds in [vitest.config.ts](../vitest.config.ts) cover selected modules. Chromium exercises binary storage, text migration and transaction aborts. The packed consumer covers additional DOM cases. | Vitest coverage excludes separate Node and browser runs. Interactive host applications need their own tests. |
| **`savedAt` excluded from `SessionEvidenceStore` content ID** | `sessionEvidenceId()` hashes `anchorPolicyId`, `evseId`, `sessionId`, `document`, and `policySnapshot` — intentionally excluding `savedAt` | Enables content addressing and deduplication of identical session evidence regardless of archival timestamp; actual measurement timestamps remain cryptographically signed inside `document`. Local tampering of `savedAt` affects only local display sorting, not verification. |
| **Different classification of `evidence-expired`** | `HistoricalSessionPanel` (historical re-check) classifies `evidence-expired` as `warning`, whereas `SessionMeterKeyView` (current live check) classifies it as `invalid` | Intentional domain distinction: during a current/live check, expired live evidence is inadmissible (`invalid`); during historical re-verification of older sessions, cryptographic verification of the original readings remains relevant and is surfaced as a warning. |
| **Dependence on the Host Shell (Layer 3)** | `ChargyGUI.TS` provides no CSP, HTTP server, or Electron main-process sandbox of its own | Architecturally owned by Layer 3 (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`) and verified within each enclosing product's conformity assessment. |
| **Calibration certificates without laboratory keys** | Core 0.27.0 checks them anyway and shows their contents as unauthenticated (`contentBasis`); the session reads `not-evaluated`, and a certificate whose signature is intact but whose signer is unknown reads `warning`. A falsified certificate can still name any laboratory. | The GUI labels such contents as unauthenticated before showing them and never presents them as confirmed. It does not read or verify certificates itself, to keep legal-metrology checks in Core ([`2026-12-21-dcc-anzeige-ohne-laborschluessel.md`](2026-12-21-dcc-anzeige-ohne-laborschluessel.md)). |
