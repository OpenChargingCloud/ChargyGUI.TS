# ChargyGUI.TS

[![CI](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/ci.yml)
[![Nightly](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/nightly.yml/badge.svg)](https://github.com/OpenChargingCloud/ChargyGUI.TS/actions/workflows/nightly.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue.svg)](LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/node-%3E%3D22.18-brightgreen.svg)](package.json)
[![Audit: PTB / EU CRA](https://img.shields.io/badge/Audit-PTB%20%2F%20EU%20CRA-informational.svg)](documentation/AUDIT.md)

Shared HTML/DOM presentation, WWCP-POI trust & verification UI components for the Chargy Transparency Software family (**ChargyWebApp**, **ChargyDesktopApp**, **ChargyMobileApp**).

## Software Separation (WELMEC 7.2 / PTB-A 50.7)

`ChargyGUI.TS` establishes a strict three-layer architectural boundary:

1. **`@open-charging-cloud/chargy-core`** – 100% DOM- and HTML-free metrological parsing, signature verification (`@noble/curves`, `@noble/hashes`, `@noble/post-quantum`, strict ASN.1 DER), and structured verification detail models (`IMeasurementDetailModel`).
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
- `npm test` – Vitest suite (including XSS, SSRF, and integrity audit checks)
- `npm run build` – compile ESM + `.d.ts` into `dist/` and sync core JSON assets
- `npm run verify` – run all checks above
- `npm run verify:reproducible` – run two clean builds, assert byte-for-byte reproducibility, and write `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, and `artifacts/build-manifest.json`
- `npm run checksums` – generate SHA-256/SHA-512 checksum manifests for the current build
- `npm run sbom` – generate deterministic CycloneDX 1.6 (`artifacts/sbom.cdx.json`) and SPDX 2.3 (`artifacts/sbom.spdx.json`) SBOMs

## Audit & Compliance Documentation

See [documentation/AUDIT.md](documentation/AUDIT.md) for the PTB (EU MID / WELMEC 7.2 / PTB-A 50.7) and EU CRA audit guide, including architectural layer separation, traceability matrix, cryptography inventory, SBOM generation, and reproducible build verification.
