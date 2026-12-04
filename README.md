# Chargy GUI - TypeScript

[![CI](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml)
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


## Scripts

- `npm run typecheck` – strict TypeScript check (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`)
- `npm run lint` – strict type-checked ESLint (`--max-warnings=0`)
- `npm test` – Vitest suite (7 suites / 44 tests including XSS, SSRF, CTR-EV, and integrity audit checks)
- `npm run test:coverage` – run Vitest with `@vitest/coverage-v8` enforcing 20 per-file branch-coverage gates across Layer A, Layer B, and pure-logic Layer C / CTR-EV modules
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
