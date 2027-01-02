# AGENTS.md — Engineering & Audit Guidelines for `ChargyGUI.TS`

`@open-charging-cloud/chargy-gui` (`ChargyGUI.TS`) is the shared HTML/DOM presentation, WWCP-POI trust, CTR-EV, and verification-review UI library of the **Chargy** transparency software family (**ChargyWebApp**, **ChargyDesktopApp**, **ChargyMobileApp**). It is developed under strict software separation from `@open-charging-cloud/chargy-core` for German *Eichrecht* (MessEG / MessEV, PTB-A 50.7, WELMEC 7.2), EU MID (2014/32/EU), AFIR, EU Cyber Resilience Act (Regulation (EU) 2024/2847), and EU NIS2 (Directive (EU) 2022/2555).

Because compiled SHA-512 build digests, SBOMs, and traceability documentation form part of regulatory audit dossiers, every change in this repository must uphold strict DOM-safety, trust-boundary, typing, and reproducibility invariants.

---

## 1. Ecosystem & Strict Layer Separation (WELMEC 7.2 / PTB-A 50.7)

The Chargy stack is split into three distinct architectural layers:

1. **`ChargyCore.TS` (`@open-charging-cloud/chargy-core`):**
   - 100% DOM- and HTML-free metrological parsing, cryptographic signature verification, CTR-EV / DCC / `.vep` / `.vepl` / `VerificationReport` computation, and pure data detail models (`IMeasurementDetailModel`, etc.).
   - Re-exported by `ChargyGUI.TS` (`src/index.ts`), with `i18n.json`, `validationRules.json`, and `package.json` synchronized byte-for-byte into `dist/core/` by `scripts/sync-core-assets.mjs`.
2. **`ChargyGUI.TS` (`@open-charging-cloud/chargy-gui` — this repo):**
   - **Layer A — Legally Relevant Presentation Core:**
     - `src/measurementDetailsRenderer.ts`, `src/domHelpers.ts`, `src/sessionUIState.ts`, `src/index.ts`, and `scripts/sync-core-assets.mjs`.
     - Renders `ChargyCore.TS` verification models without altering metrological outcomes or mutating Core session objects (`SessionElementRegistry` uses an external `WeakMap`).
     - Changes in Layer A are **Type 1 (PTB-freeze relevant)** under `documentation/AUDIT.md` Section 8.1.
   - **Layer B — Transport, SSRF, Input & Security-Boundary Helpers:**
     - `src/poiTransport.ts`, `src/liveLinkTrust.ts`, `src/poiURLs.ts`, `src/browserFiles.ts`, `src/securityFingerprint.ts`, `src/securityFingerprintView.ts`, `src/wwcpPoi.ts`, `src/trustedPublicKeys.ts`, `src/roamingNetworks.ts`.
   - **Layer C — Experimental / Extensions (WWCP-POI, CTR-EV, Verification Reports, Evidence & Long-Term Review):**
     - All remaining modules under `src/` (trust anchor import/preview/store/lineage, observed version history, witness policies, station proofs, live/historical POI sessions, price binding, CTR-EV views & dual-CTR merge, verification reports/review/evidence/long-term/service views).
3. **Host Shells (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`):**
   - Thin platform adapters (Browser, Electron IPC bridge via `setDefaultPOIFetch(...)`, Cordova) that own CSP, TLS/host sandboxing, and app-level wiring.

### Core Separation Rules
- **No legal-metrology verification in GUI:** Never re-implement measurement parsing, signature verification, or exact energy/uncertainty arithmetic in `ChargyGUI.TS`. Always consume structured models and results produced by `@open-charging-cloud/chargy-core` or `@open-charging-cloud/wwcp-poi`.
- **Never mutate `ChargyCore` session objects:** Associate DOM elements with `IChargingSession` instances exclusively via `SessionElementRegistry` (`WeakMap`).
- **Single-instance `@open-charging-cloud/wwcp-poi`:** Host apps consume WWCP-POI via `@open-charging-cloud/chargy-gui/wwcp-poi` (`src/wwcpPoi.ts`).
- **Owner-document discipline:** Renderers should use `root.ownerDocument` (or an explicit `doc: Document` parameter) rather than relying on global `document`, so components work cleanly in detached documents and Node DOM tests (`@oozcitak/dom`).
- **GUI labels belong in `ChargyGUI.TS`:** Keep widget captions, card headers, button text, and UI prose here (e.g. `src/evLocalization.ts`, `src/verificationTexts.ts`) with host `localize(key)` override support and EN/DE fallbacks — never push GUI prose into `ChargyCore.TS/i18n.json`.

---

## 2. Enforced Security & Trust Invariants (`tests/securityAudit.test.ts`)

`tests/securityAudit.test.ts` statically scans **both** `src/*.ts` and compiled `dist/*.js` on every `npm run verify` run:

1. **Zero Unsafe HTML / Dynamic Execution Sinks (11 forbidden patterns):**
   - Never use `.innerHTML`, `.outerHTML`, `.insertAdjacentHTML`, `.setHTMLUnsafe`, `.createContextualFragment`, `new DOMParser`, `.srcdoc`, `document.write`/`writeln`, `eval(`, `new Function(`, or string-argument `setTimeout`/`setInterval` anywhere in `src/`.
   - Build all DOM nodes with `createElement`, `createElementNS`, `createTextNode`, `textContent`, `setAttribute`, and `src/domHelpers.ts` (`createSafeExternalLink`, `setLocalizedContent`, `setIconContent`, `renderPrettyJSON`).
   - Only `http:` and `https:` external links are allowed (`rel="noopener noreferrer"`).
2. **Single Network Entry Point (8 forbidden network patterns):**
   - Never call `fetch(`, `XMLHttpRequest`, `WebSocket(`, `EventSource(`, `sendBeacon`, `RTCPeerConnection`, `importScripts`, or dynamic `import(` anywhere in `src/` except `fetch` inside `src/poiTransport.ts`.
   - All POI / LiveLink HTTP calls must flow through `getDefaultPOIFetch()` + `pollTargetProblem(...)` + `readResponseWithinLimit(...)` with `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, and bounded timeouts.
   - Verification service calls must use the caller-supplied `ServiceTransport` callback (`src/verificationService.ts`).
3. **No Persisted "Green Flags" & Fail-Closed Trust:**
   - Local IndexedDB stores (`TrustStore`, `SessionEvidenceStore`, `EvidenceArchiveStore`, `POIObservedHistoryStore`, `POIWitnessTrustStore`) persist only original evidence, SHA-256 content IDs/checksums, and explicit local user decisions — never cached authorization verdicts.
   - Re-verify original documents against fresh transactional local trust snapshots (including post-I/O re-checks against TOCTOU races).
   - Never store plaintext LiveLink origins in the TOFU store (`src/liveLinkTrust.ts` uses per-entry 32-byte CSPRNG salts + `HMAC-SHA-256` with constant-time comparison).
   - Keep `drunken-bishop-v1` (`src/securityFingerprint.ts`) strictly presentation-only; never use it as a cryptographic identifier or trust decision.
4. **Concurrency & State Reset:**
   - Async renderers (such as `renderMeasurementValueDetails` and archive/panel loaders) must reset target containers cleanly and discard superseded concurrent renders and rejections via request tokens/generations.

---

## 3. TypeScript, ESLint & Packaging Rules

- Use Node.js 24.11.0 or later (ChargyCore 0.28 and WWCP/POI 0.10 require it). CI covers Node 24.11.0, 24 and 26.
- **Dual-Compiler Setup (`scripts/tsc.mjs`):**
  - `npm run typecheck` and `npm run build` invoke native TypeScript 7 (`typescript7`, `npm:typescript@7.1.2`) via `scripts/tsc.mjs`, while `typescript@6.0.3` remains installed for `typescript-eslint`. Do not remove either until `typescript-eslint` supports TS 7 natively.
- **Strict Compiler Settings (`tsconfig.json`, `tsconfig.build.json`):**
  - `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`.
  - `tsconfig.build.json` enforces `"inlineSources": true` (embedding `sourcesContent` in every `dist/*.js.map` so downstream bundlers like webpack/Electron get zero `source-map-loader` warnings) and `"newLine": "lf"` (required for cross-OS byte-identical builds).
  - Under `exactOptionalPropertyTypes: true`, omit optional properties via conditional spread (`...(value !== undefined ? { prop: value } : {})`) rather than assigning `undefined`.
- **Zero-Warning Strict ESLint (`eslint.config.js`, `npm run lint`):**
  - `tseslint.configs.strictTypeChecked` with `--max-warnings=0` on `src/**/*.ts` and `tests/**/*.ts`, plus `js.configs.recommended` on `scripts/**/*.mjs`.
  - Avoid `any`, non-null assertions (`!`), `eslint-disable` comments, and floating promises.
  - Node-only imports in `tests/*.ts` require `/// <reference types="node" />` at the top of the file; keep `src/` free of Node-only globals/types so public `.d.ts` declarations compile in browser-only consumers.
- **Packed Consumer & Exports Integrity:**
  - `npm run test:consumer` (`scripts/test-packed-consumer.mjs`) and `npm run test:installed` (`scripts/test-installed-consumer.mjs`) pack the real `.tgz`, verify embedded `sourcesContent` in all `.js.map` files, and compile/execute strict `NodeNext` (`skipLibCheck: false`) consumers against all declared `package.json` exports (`.`, `./wwcp-poi`, `./i18n.json`, `./validationRules.json`, `./core/package.json`, `./package.json`).

---

## 4. Testing & Per-File Branch-Coverage Gates

- **Node Unit & Security Suite (`vitest.config.ts`, `TZ=UTC`):**
  - `npm test` runs all `tests/**/*.test.ts` suites using `@oozcitak/dom` for lightweight DOM verification.
  - `npm run test:coverage` enforces **34 per-file branch-coverage gates** (`60 %`–`100 %`) across all Layer A modules (3/3), all Layer B modules (8/8), and 23 pure-logic Layer C / CTR-EV / PTB-DCC / verification-report modules.
- **Combined Node + Headless Chromium Suite (`vitest.combined.config.ts`):**
  - `npm run test:coverage:combined` runs both `tests/**/*.test.ts` (Node) and `tests/**/*.browser.ts` (Playwright Chromium, e.g. real IndexedDB `trustStore.browser.ts`, `poiObservedHistory.browser.ts` and `verificationReview.browser.ts`), enforcing additional browser-backed branch-coverage gates (`trustStore.ts`, `rejectedEntryView.ts`, `poiObservedHistory.ts`, `livePOISession.ts`, `verificationReviewView.ts`, `measurementTrace.ts`, `verificationEvidence.ts`).
- **Compiled `dist/` & Integration Checks:**
  - `node scripts/test-archive.mjs` exercises IndexedDB v1→v2 migration, cursor pagination, integrity checks, and deletion in headless Chromium against the compiled `dist/sessionEvidenceStore.js`.
  - `npm run test:integration` (`scripts/test-core-poi.mjs`) exercises end-to-end Core + WWCP-POI integration flows.
- Whenever adding new modules or verification branches in `src/`, add corresponding unit/browser tests and register or maintain appropriate branch-coverage thresholds in `vitest.config.ts` / `vitest.combined.config.ts`.

---

## 5. Bilingual Audit Documentation, SBOM & Reproducible Builds

- **1:1 Synchronized Bilingual Audit Guides:**
  - `documentation/AUDIT.md` (English) and `documentation/AUDIT.de.md` (German) are both shipped in the npm tarball (`package.json` `"files"`) and must stay strictly synchronized.
  - Every `src/*.ts` file must be classified in Section 2.2 (Layer A / B / C), security/test mappings updated in Section 5, and all relative markdown links kept valid (zero broken links).
- **Offline Schema-Validated SBOMs:**
  - `npm run sbom` (`scripts/generate-sbom.mjs`) generates deterministic CycloneDX 1.6 (`artifacts/sbom.cdx.json`) and SPDX 2.3 (`artifacts/sbom.spdx.json`) SBOMs via root-graph traversal (`SOURCE_DATE_EPOCH` supported).
  - `npm run sbom:validate` validates both SBOMs 100% offline against the vendored, SHA-256-pinned official schemas under `schemas/` (**never** add `schemas/` to `package.json` `"files"`).
  - `npm run sbom:tree` (`scripts/verify-installed-tree.mjs`) verifies the installed `node_modules` tree against lockfile/SBOM expectations.
- **Cross-OS Reproducible Builds (Linux, Windows, macOS):**
  - Keep all tracked files on Unix `LF` (`\n`) line endings (`.gitattributes`: `* text=auto eol=lf`).
  - `npm run verify:reproducible` runs two clean builds, asserts byte-for-byte equality of both uncompressed `.tar` and compressed `.tgz` archives, and writes `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, `artifacts/TARBALL-SHA256SUMS.txt`, `artifacts/TARBALL-SHA512SUMS.txt`, `artifacts/build-manifest.json`, and `artifacts/*.tgz`.
  - In `.github/workflows/ci.yml`, keep `permissions: { contents: read }` and pin all GitHub Actions to exact commit SHAs. Only the `macos` job has `actions: write`; it must never check out or run repository code.

---

## 6. Verification Commands & Git Etiquette

```bash
# Fast iteration checks
npm run typecheck                 # Native TS 7 check via scripts/tsc.mjs
npm run lint                      # eslint . --max-warnings=0
npm run build                     # Clean + TS 7 emit (LF, inlineSources) + sync dist/core/*
npm test                          # Vitest Node suite (TZ=UTC)

# Full verification & release checks (CI parity)
npm run verify                    # typecheck && lint && build && test
npm run test:coverage             # 34 per-file branch-coverage gates (Node)
npm run test:coverage:combined    # Node + Playwright Chromium browser tests & gates
npm run test:consumer             # Packed .tgz + strict NodeNext consumer + source maps
npm run test:installed            # Installed-consumer contract checks
npm run test:integration          # Core + WWCP-POI integration checks
node scripts/test-archive.mjs     # Headless Chromium IndexedDB migration against dist/
npm run sbom && npm run sbom:validate && npm run sbom:tree
npm run verify:reproducible       # Two clean builds + byte-for-byte tarball & SHA-256/512 manifests
```

### Git & Release Etiquette
- Do **not** commit, tag, or push unless explicitly instructed by the user.
- Never force-push or rewrite published release tags unless explicitly asked.
- When asked to push, synchronize all three configured remotes (`origin` on GitHub, `git1`, and `git2`).
- Maintain [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) formatting in `CHANGELOG.md` (listing breaking changes first while `< 1.0.0`), keep `SECURITY.md` supported versions current, and verify `npm publish --dry-run` before publishing to npm.
