# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
While the version number is below 1.0.0, breaking changes are released in minor
versions and are always listed first below.


## [Unreleased]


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


[Unreleased]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/OpenChargingCloud/ChargyGUI.TS/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/OpenChargingCloud/ChargyGUI.TS/releases/tag/v0.1.0
