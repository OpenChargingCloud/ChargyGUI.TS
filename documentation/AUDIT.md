# Audit-Leitfaden für ChargyGUI.TS (PTB / EU MID & EU CRA)

Dieses Dokument ist der zentrale Audit-Leitfaden für die Bibliothek **`@open-charging-cloud/chargy-gui`** (`ChargyGUI.TS`). Es richtet sich an Prüfstellen der **Physikalisch-Technischen Bundesanstalt (PTB)** (insbesondere Arbeitsgruppe 8.51 Metrologiesoftware / Fachbereich 2.3) sowie an Konformitätsbewertungsstellen im Umfeld der Cybersicherheit.

> **Regulatorischer Hinweis (Doppel-Scope):** Die PTB bewertet gesetzlich ausschließlich die Konformität nach Mess- und Eichrecht (**EU MID 2014/32/EU**, **MessEG/MessEV**, **WELMEC 7.2**, **PTB-A 50.7**). Um ein maximales Maß an Nachvollziehbarkeit, Härtung und Lieferkettentransparenz sicherzustellen, ist dieser Leitfaden bewusst so aufgebaut, **als würde die PTB zusätzlich eine Konformitätsbewertung nach dem EU Cyber Resilience Act (Verordnung (EU) 2024/2847 — EU CRA)** für ein **kritisches Produkt mit digitalen Elementen** (Anhang IV / wesentliche Cybersicherheitsanforderungen nach Anhang I Teil I & II sowie technische Dokumentation nach Anhang VII) durchführen.

---

## 1. Prüfgegenstand & Normativer Rahmen

| Merkmal | Wert |
|---|---|
| Paketname | `@open-charging-cloud/chargy-gui` |
| Aktuelle Version | `0.2.1` (siehe [`package.json`](../package.json)) |
| Lizenz | `AGPL-3.0-only` ([`LICENSE`](../LICENSE)) |
| Ziel-Laufzeiten | Browser-DOM (WebApp, Electron Renderer, Cordova WebView) & Node.js `>= 22.18` (Tests/Build) |
| Sprache / Build | TypeScript 6 (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`), `tsc` (ESM + `.d.ts` + Source Maps), ESLint `strictTypeChecked` (`--max-warnings=0`) |
| Kern-Abhängigkeiten | `@open-charging-cloud/chargy-core@^0.19.2` (Schicht 1 — eichrechtlicher Prüfkern), `@open-charging-cloud/wwcp-poi@^0.2.0` (Single-Instance POI-Verifikation), `@noble/hashes@^2.4.0` (HMAC-SHA-256) |
| Sicherheitsrichtlinie | [`SECURITY.md`](../SECURITY.md) (GitHub Private Vulnerability Reporting + PGP `0xC6CBE6A4`) |

### Normative Referenzen
1. **Mess- und Eichrecht (EU MID & national):**
   - Richtlinie 2014/32/EU (MID), Anhang I (Grundlegende Anforderungen an Messgeräte und zugehörige Software, insb. unverfälschte Anzeige der Messergebnisse)
   - MessEG / MessEV (Eichrecht für Ladeeinrichtungen in der Elektromobilität)
   - **WELMEC 7.2** (Softwareanforderungen: Risikoklasse C/D, Softwaretrennung zwischen eichrechtlich relevantem Kern und Benutzeroberfläche, Software-Identifikation, Schutz gegen unzulässige Beeinflussung)
   - **PTB-A 50.7** (Anforderungen an elektronische und softwaregesteuerte Messgeräte und Zusatzeinrichtungen, insb. Transparenzsoftware Abschnitt 3.1.1.3 Buchstabe B: eindeutige, manipulationssichere Anzeige von Messwerten, öffentlichen Schlüsseln und Verifikationsergebnissen)
2. **Cybersicherheit (hypothetischer EU-CRA-Prüfmaßstab für kritische Produkte):**
   - **EU CRA (Verordnung (EU) 2024/2847)**, Anhang I Teil I (Wesentliche Sicherheitsanforderungen an Entwurf, Entwicklung und Herstellung — XSS-/Injektionsfreiheit, SSRF-Schutz, sichere Standardkonfiguration, Ressourcenlimits, Minimierung der Angriffsfläche)
   - **EU CRA**, Anhang I Teil II (Anforderungen an die Behandlung von Schwachstellen, SBOM, koordinierte Offenlegung, Integrität)
   - **EU CRA**, Anhang VII (Inhalt der technischen Dokumentation)

---

## 2. Softwaretrennung & Schichtenmodell (WELMEC 7.2 / PTB-A 50.7 / EU CRA)

### 2.1 Drei-Schichten-Ökosystem

Um den von der PTB zu prüfenden eichrechtlichen Kern (`ChargyCore.TS`) vollständig von DOM-, Browser-, Netzwerk- und Trust-UI-Belangen zu trennen, gliedert sich das Chargy-Ökosystem in drei strikt getrennte Schichten:

```mermaid
flowchart TD
    subgraph Shells["Schicht 3: Plattform-Shells (nicht eichrechtlich relevant)"]
        Web["ChargyWebApp (Browser)"]
        Desktop["ChargyDesktopApp (Electron / IPC-Fetch via setDefaultPOIFetch)"]
        Mobile["ChargyMobileApp (Cordova iOS/Android)"]
    end

    subgraph GUI["Schicht 2: ChargyGUI.TS (@open-charging-cloud/chargy-gui) — Gegenstand dieses Leitfadens"]
        LR["Schicht A: Legally Relevant Presentation Core (XSS-freier Detail-Renderer, domHelpers, SessionElementRegistry)"]
        CC["Schicht B: Container-, Transport- & Convenience-Layer (SSRF/Transport-Policy, LiveLink TOFU-Store, URL/EVSE-Schutz, Visual Fingerprints, Browser-Dateien)"]
        EXP["Schicht C: Experimental / Extensions (WWCP-POI Trust-UI, Live-POI, Station Proofs, Lineage, Observed History, Witness Policies, Preisbindung)"]
    end

    subgraph Core["Schicht 1: ChargyCore.TS (@open-charging-cloud/chargy-core) — 100 % DOM-frei"]
        CoreVerify["Eichrechtliche Signaturprüfung, Messwert-Parsing, Plausibilität & IMeasurementDetailModel"]
    end

    subgraph POI["Kryptografische POI-Verifikationsbibliothek"]
        WWCP["@open-charging-cloud/wwcp-poi (Single-Instance über ./wwcp-poi)"]
    end

    Web --> GUI
    Desktop --> GUI
    Mobile --> GUI
    LR --> CoreVerify
    CC --> WWCP
    EXP --> CoreVerify
    EXP --> WWCP
```

**Zentrale Trennungsgarantien:**
- **Keine eigene Eichrechts-Signaturprüfung in `ChargyGUI.TS`:** Sämtliche mathematischen Messwert-, Hash- und Signaturprüfungen erfolgen ausschließlich im 100 % DOM-freien `@open-charging-cloud/chargy-core` (siehe den zugehörigen Audit-Leitfaden `ChargyCore.TS/documentation/AUDIT.md`).
- **Datengetriebene Darstellung statt HTML-Generierung im Core:** `ChargyGUI.TS` konsumiert ausschließlich die unveränderlichen, DOM-freien `IMeasurementDetailModel`-Strukturen von `ChargyCore.TS` und erzeugt daraus DOM-Knoten über sichere APIs (`createElement`, `createTextNode`, `textContent`, `createElementNS`).
- **Keine Mutation von `ChargyCore`-Sitzungsobjekten:** Die Zuordnung zwischen geprüften `IChargingSession`-Objekten und ihren UI-Containern erfolgt extern über [`SessionElementRegistry`](../src/sessionUIState.ts) (`WeakMap<IChargingSession, HTMLDivElement>`).
- **Null unsichere HTML-/Code-Injektions-Sinks:** Keine Datei unter `src/` und kein kompiliertes Modul unter `dist/` verwendet `.innerHTML`, `.outerHTML`, `.insertAdjacentHTML`, `.setHTMLUnsafe`, `.createContextualFragment`, `new DOMParser`, `.srcdoc`, `document.write`/`writeln`, `eval()`, `new Function()` oder String-`setTimeout`/`setInterval`. Diese Invariante wird automatisch in [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) gegen `src/*.ts` **und** `dist/*.js` geprüft.
- **Kein gecachtes „Green Flag" im Trust-/POI-Layer:** Lokale IndexedDB-Speicher (`TrustStore`, `SessionEvidenceStore`, `POIObservedHistoryStore`, `POIWitnessTrustStore`) speichern ausschließlich Original-Evidenz und explizite lokale Benutzerentscheidungen — niemals zwischengespeicherte Verifikationsurteile.

### 2.2 Interne Abgrenzung innerhalb von `ChargyGUI.TS`

Alle **40 Quelldateien** unter `src/` (sowie das Build-Hilfsskript [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs)) sind eindeutig genau einer der folgenden drei Klassen zugeordnet:

#### Schicht A — Legally Relevant Presentation Core (eichrechtlich relevante Anzeige- & Trennungsschicht)
Diese Module bilden den für PTB-A 50.7 / WELMEC 7.2 relevanten Präsentationskern. Sie gewährleisten, dass Messwerte, Zähleridentitäten, Hashes, öffentliche Schlüssel, erwartete Signaturen und das Prüfergebnis (gültig/ungültig) unverfälscht und ohne XSS-/Spoofing-Risiko angezeigt werden. Jede Änderung in dieser Schicht erfordert eine erneute Überprüfung der Anzeigekorrektheit und Softwaretrennung.

| Bereich | Quelldateien | Verantwortung |
|---|---|---|
| **Messwert-Detail-Renderer** | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) | XSS-freies Rendering von `IMeasurementDetailModel` (`renderMeasurementDetails`, `renderMeasurementValueDetails`): Klartext-Felder mit interaktiver Hex-Markierung, OCMF-Kompakt-/Pretty-Ansicht, Hash, Public Key (`plain`, `leadingFour`, `derXY`), erwartete Signatur (`plain`, `rs`, `derRS`) und Verifikations-Badge |
| **Sichere DOM-Bausteine** | [`src/domHelpers.ts`](../src/domHelpers.ts) | Zentrale XSS-freie DOM-Helfer (`escapeHTML`, `clearElement`, `createDiv`, `createDiv2`, `createIcon`, `setIconContent`, `appendRelevanceBadge`, `createSafeExternalLink`, `createTextPopup`, `setLocalizedContent`, `renderPrettyJSON`, Fullscreen-Helfer); strikte URL-Schema-Prüfung (`http:`/`https:` + `rel="noopener noreferrer"`); lokalisierte Texte erlauben ausschließlich `<span class="important">` |
| **Externe Sitzungs-UI-Zuordnung** | [`src/sessionUIState.ts`](../src/sessionUIState.ts) | `SessionElementRegistry` (`WeakMap<IChargingSession, HTMLDivElement>`) zur strikten WELMEC-7.2-Trennung von DOM-Zustand und metrologischen Core-Objekten |
| **Kontrollierter Einstieg & Core-Asset-Sync** | [`src/index.ts`](../src/index.ts), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | Re-Export von `@open-charging-cloud/chargy-core` und unveränderte Übernahme von `i18n.json`, `validationRules.json` und `package.json` nach `dist/core/` |

#### Schicht B — Container-, Transport-, Eingabe- & Convenience-Layer (nicht-metrologische Vorverarbeitung & Sicherheitsgrenzen)
Diese Module übernehmen Datei-Vorverarbeitung, Transport- und SSRF-Härtung, URL-/EVSE-ID-Validierung, datenschutzfreundliches Origin-Pinning sowie rein visuelle Fingerprint-Darstellung. Sie beeinflussen das mathematische Prüfergebnis von `ChargyCore.TS` **nicht**, bilden jedoch wegen ihrer unmittelbaren Exponiertheit gegenüber unkontrollierten Eingaben und Netzwerkantworten einen zentralen Schwerpunkt der **EU-CRA-Prüfung**.

| Bereich | Quelldateien | Verantwortung & Sicherheitsgrenzen |
|---|---|---|
| **Transport-Abstraktion & Payload-Limits** | [`src/poiTransport.ts`](../src/poiTransport.ts) | Austauschbare Fetch-Brücke (`getDefaultPOIFetch`, `setDefaultPOIFetch` für Electron-IPC); Streaming-Größenbegrenzung (`readResponseWithinLimit` prüft `Content-Length` und bricht Streams oberhalb von `maxPayloadBytes` hart ab) |
| **SSRF-Schutz, Transport-Policy & LiveLink TOFU-Store** | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) | Blockiert Klartext-Protokolle (`http:`/`ws:`) sowie Loopback-, RFC-1918-, Link-Local- und IPv6-gekapselte IPv4-Ziele (`isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`); begrenzt Refresh-Intervalle (`5 s – 24 h`) und Payloads (`1 MiB` Default); speichert Origin-Zustimmungen OpenSSH-analog gehasht mit `HMAC-SHA-256` + 32-Byte-Salt (`upsertTrustedOrigin`, `matchesTrustedOrigin`), Idle-Expiry (`6 Monate` Default, `[1, 120]`), Label-Sanitizing und Hostname-Schmuggel-Schutz |
| **EVSE-ID- & Endpunkt-Validierung** | [`src/poiURLs.ts`](../src/poiURLs.ts) | Strikte Validierung von EVSE-IDs (`stationEVSEId`: 1–256 Zeichen, keine Steuerzeichen, kein Whitespace, keine `/`, `\`, `?`, `#`, `.`, `..`) und sichere URL-Konstruktion (`stationProofURL`, `stationPriceStatementsURL`) ohne Path-Traversal |
| **Browser-Dateierkennung & SVG-Normalisierung** | [`src/browserFiles.ts`](../src/browserFiles.ts) | MIME-/Endungserkennung (`browserFileTypeFromName`, `browserFileTypeFromNameOrData`), Dateinamensnormalisierung und Pixel-scharfe SVG-QR-Normalisierung (`normalizeDroppedSVGImageData`) |
| **Visuelle Sicherheits-Fingerprints** | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) | Deterministische `drunken-bishop-v1`-Darstellung (17×9-Raster, 1–64 Byte Hex) als SVG + Volltext-Anzeige/Copy-Button; explizit **reine Darstellung, keine Vertrauensentscheidung** |
| **Single-Instance-Brücke & Konfigurationsparser** | [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/roamingNetworks.ts`](../src/roamingNetworks.ts) | Single-Instance-Export von `@open-charging-cloud/wwcp-poi`; Fail-Closed-JSONL-Parser für gebündelte Schlüssel (`parseTrustedPublicKeysJSONL`: lehnt UTF-8-BOM, Syntaxfehler und doppelte Key-IDs ab); Gruppierung authentifizierter vs. unverifizierter Roaming-Netzwerke |

#### Schicht C — Experimental / Extensions (WWCP-POI Trust-UI, Live-Transparenz, Preisbindung & historische Evidenz)
Diese **27 Module** realisieren die UI-Panels, Datenlader und IndexedDB-Speicher für WWCP Proof-of-Integrity (POI), LiveLink-Sitzungen, Stationsnachweise, Policy-Succession, lokale Equivocation-Erkennung und Tarif-/Preisprüfung. Für diese Erweiterungen wird **noch keine abschließende PTB-Baumusterprüfbescheinigung** vorausgesetzt; sie greifen **niemals** in die klassischen Eichrechts-Prüfpfade ein.

| Bereich | Quelldateien | Status & Sicherheitsabgrenzung |
|---|---|---|
| **Trust-Anchor-Import, Vorschau & KeyStatement-Verifikation** | [`src/trustAnchorImport.ts`](../src/trustAnchorImport.ts), [`src/trustAnchorPreview.ts`](../src/trustAnchorPreview.ts), [`src/trustAnchorData.ts`](../src/trustAnchorData.ts), [`src/trustAnchorDataView.ts`](../src/trustAnchorDataView.ts), [`src/anchorKeyTrust.ts`](../src/anchorKeyTrust.ts), [`src/anchorKeyTrustView.ts`](../src/anchorKeyTrustView.ts) | Preflight-Erkennung (QR/Text), Vorschau ohne automatischen Download, Download nur über explizite Anchor-URLs (`/keyStatement`, max. `1 MiB`, `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`), Policy-gebundene Schlüsselautorisierung |
| **Trust-Store, Trust-Context, Policy-Lineage & UI-Verwaltung** | [`src/trustStore.ts`](../src/trustStore.ts), [`src/trustManagement.ts`](../src/trustManagement.ts), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/trustTransitionView.ts`](../src/trustTransitionView.ts) | IndexedDB `ChargyTrustManagement` (transaktionale Snapshots ohne Vermischung von Anchor & gelöschten Schlüsseln; max. 32 Transitions / `8 MiB`; Integritätsprüfung gegen `trustAnchorStorageId` & `stationProofStorageId`), vollständige Lineage-Reverifikation ab Bootstrap-Root (`derivePOITrustLineage`), keine gespeicherten Vertrauens-Tokens |
| **Lokale Versionshistorie (Equivocation-Schutz) & Witness-Policies** | [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`src/poiConsistencyView.ts`](../src/poiConsistencyView.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/poiWitnessManagement.ts`](../src/poiWitnessManagement.ts) | IndexedDB `ChargyPOIObservedHistory` (max. `16 MiB`, versiegelt via `observedVersionsChecksum`, Tab-übergreifende Invalidierung über `BroadcastChannel` ohne Übergabe vertrauenswürdiger Zustände) & `ChargyPOIWitnessTrust` (max. `1 MiB`, Optimistic Concurrency über UUID-Revisionen; Empfehlungen erteilen keine Autorität) |
| **Stationsnachweise & Zählerschlüssel-Ansicht** | [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/stationProofView.ts`](../src/stationProofView.ts), [`src/stationProofPanel.ts`](../src/stationProofPanel.ts), [`src/sessionMeterKeyView.ts`](../src/sessionMeterKeyView.ts) | Download nur von autorisierten Anchor-Spiegeln (`stationProofMaxBytes = 2 MiB`, Timeouts `15 s` / `30 s`, erneute Snapshot-Prüfung nach I/O), Abbruch veralteter UI-Writes bei Navigation |
| **Live-POI-Sitzungen, Sitzungsevidenz & historische Prüfung** | [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts), [`src/sessionPOIPanel.ts`](../src/sessionPOIPanel.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) | LiveLink-Kontinuität & Equivocation-Aufzeichnung (`observeRejectedLiveCandidate`), Preis-Pinning, Größenlimits (`8 MiB` POI-Input, `4 MiB` Live-/Historical-/Price-Evidenz, `16 MiB` Archiv in `ChargySessionEvidence`), Content-Hash-Identität (`sessionEvidenceId`), strikte EVSE-Konflikterkennung (`sessionEVSEId`) |
| **Preis- & Tarifbindung (inkl. Witness-Receipts)** | [`src/sessionPriceData.ts`](../src/sessionPriceData.ts), [`src/sessionPricePanel.ts`](../src/sessionPricePanel.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts) | Beschränkter Abruf von `/priceStatements` (`2 MiB`) und Witness-Publication-Receipts (max. `16` Abfragen, `64` Receipts, `4 MiB` Gesamtbudget, `referrerPolicy: "no-referrer"`, keine Übertragung von Kunden- oder Startdokumenten) |

---

## 3. EU-CRA-Konformitätsbewertung (Hypothetischer Prüfmaßstab für kritische Produkte)

Unter der Annahme, dass `ChargyGUI.TS` als sicherheitskritische Vertrauens- und Präsentationsschicht einer eichrechtlichen Prüfsoftware im Sinne von **Anhang IV EU CRA** bewertet wird, ordnet die folgende Matrix die wesentlichen Anforderungen aus **EU CRA Anhang I** den technischen Kontrollen und Nachweisen zu:

| EU-CRA-Anforderung | Technische Umsetzung in `ChargyGUI.TS` | Nachweis / Verifikation |
|---|---|---|
| **Anhang I Teil I (1) — Security-by-Design, keine bekannten ausnutzbaren Schwachstellen** | Minimaler Produktions-Abhängigkeitsbaum (ausschließlich `@open-charging-cloud/chargy-core`, `@open-charging-cloud/wwcp-poi` und auditiertes `@noble/hashes`); lockfile-gepinnte Installation; keine legacy-Template-Engines oder unsicheren HTML-Sanitizer | `npm audit --omit=dev --audit-level=high` in CI (`supply-chain-audit`); [`package-lock.json`](../package-lock.json) |
| **Anhang I Teil I (2)(a)/(b) — Auslieferung mit sicherer Standardkonfiguration** | Standardmäßig nur `https:`/`wss:` erlaubt (`ITransportAllowances` standardmäßig leer/strikt); `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, `referrerPolicy: "no-referrer"`; keine impliziten Netzwerkzugriffe beim Import/Preview; keine voreingestellten Witness-Vertrauenslisten (`witnesses: []`) | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L647-L726), [`src/stationProofData.ts`](../src/stationProofData.ts#L68-L84), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts#L3), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Anhang I Teil I (2)(e)/(f) — Schutz der Integrität & Vertraulichkeit (Privacy-by-Design)** | OpenSSH-analog gehashter Origin-Store (`HMAC-SHA-256` + 32-Byte-CSPRNG-Salt, zeitkonstanter Vergleich, Anti-Hostname-Smuggling) verhindert Bewegungsprofile bei lokalem Profil-Snapshot; SHA-256-Integritätsbindung in `TrustStore`, `SessionEvidenceStore` und `POIObservedHistoryStore`; keine gecachten Autorisierungs-Flags | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L134-L355), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts#L14-L28), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts#L17-L34), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Anhang I Teil I (2)(g)/(i) — Verfügbarkeit & DoS-Härtung (Ressourcenlimits & Timeouts)** | Streaming-Payload-Abbruch via `readResponseWithinLimit`; harte Grenzen (`1 MiB` KeyStatement/Witness-Policy/Default-LiveLink, `2 MiB` StationProof/PriceStatements/Transition-Input, `4 MiB` Live-/Historical-/Price-Evidenz & Receipt-Gesamtbudget, `8 MiB` POI-Input/Transitions, `16 MiB` Archiv/Versionshistorie); feste Request-/Gesamt-Timeouts (`15 s` / `30 s`); Refresh-Clamping (`5 s – 86.400 s`) | [`src/poiTransport.ts`](../src/poiTransport.ts#L36-L101), [`src/stationProofData.ts`](../src/stationProofData.ts#L10-L87), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts#L15-L43), [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) |
| **Anhang I Teil I (2)(j) — Minimierung der Angriffsfläche (XSS-, Injection- & SSRF-Schutz)** | 0 unsichere HTML-/Code-Injektions-Sinks in `src/*.ts` **und** kompiliertem `dist/*.js`; URL-Schema-Allowlisting (`createSafeExternalLink`); EVSE-ID-Pfad-Traversal-Schutz (`stationEVSEId`); umfassender SSRF-Filter (inkl. IPv4-in-IPv6 `::ffff:`, `::/96`, NAT64 `64:ff9b::/96`); `strictTypeChecked` ESLint (`--max-warnings=0`) & TS 6 (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`); SHA-gepinnte GitHub Actions mit Least-Privilege-`permissions: { contents: read }` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts), [`eslint.config.js`](../eslint.config.js), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |
| **Anhang I Teil II (1) — SBOM in gebräuchlichem, maschinenlesbarem Format** | Deterministische Erzeugung von **CycloneDX 1.6** (`sbom.cdx.json`) **und** **SPDX 2.3** (`sbom.spdx.json`) inkl. PURLs, Lizenzen, Abhängigkeitsgraph und SHA-512-Hashes sowie 100 % Offline-Schema-Validierung gegen SHA-256-gepinnte offizielle Schemas (`schemas/`) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs), CI-Job `supply-chain-audit` |
| **Anhang I Teil II (2)/(5) — Koordinierte Schwachstellenbehandlung** | Vertrauliche Meldung über GitHub Private Vulnerability Reporting sowie PGP-verschlüsselte E-Mail (`0xC6CBE6A4`); dokumentierte Support-Versionen und PTB-Zertifizierungshinweis | [`SECURITY.md`](../SECURITY.md) |
| **Anhang I Teil II (8) / WELMEC 7.2 — Integritäts- & Reproduzierbarkeitsnachweis** | Deterministischer Zwei-Pass-Build mit Byte-für-Byte-SHA-512-Vergleich über das gepackte npm-Archiv und Einzelprüfsummen für alle enthaltenen Dateien sowie `SHA256SUMS.txt` & `SHA512SUMS.txt` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |

---

## 4. Traceability Matrix (Anforderung / Modul → Code → Positive & Negative Tests)

### 4.1 Funktionsbereiche (Präsentation, Transport, Trust & POI)

| Bereich / Funktion | Schicht | Quelldatei(en) & zentrale Symbole | Positive Testfälle (erwartetes Verhalten) | Negative & Randfall-Testfälle (Angriff / Ablehnung) |
|---|---|---|---|---|
| **Eichrechtlicher Messwert-Detail-Renderer** | A | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) (`renderMeasurementDetails`, `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (Felder, Hex-Visualisierung, OCMF, `preformatted`, `text`, `leadingFour`/`derXY`/`plain`-Public-Key, `rs`/`derRS`/`plain`-Signatur, `data-state`-Badge, PKI-Callback, Header-Restore, async `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (XSS-Neutralisierung in Status-Items/Signer-Namen, sichere Single-Pass-Substitution gegen `$&`/`{cryptoAlgorithm}`, Verwerfen überholter paralleler Renders & Rejections, fehlende Methode, zurückgegebener `Error`) |
| **XSS-freie DOM-Helfer & Pretty-JSON** | A | [`src/domHelpers.ts`](../src/domHelpers.ts) (`escapeHTML`, `createDiv`, `createDiv2`, `setIconContent`, `setLocalizedContent`, `createSafeExternalLink`, `renderPrettyJSON`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Encoding, Textknoten, `https://`-Links mit `rel="noopener noreferrer"`, erlaubtes `span.important`, dekoratives `aria-hidden`-Icon) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (XSS in JSON-Keys/Values/Label-Resolver, Ablehnung von `javascript:`- und `data:`-URLs als Textknoten, Neutralisierung injizierter `<img>`/`<b>`/`<script>`-Tags) |
| **WELMEC-7.2-Sitzungstrennung (`WeakMap`)** | A | [`src/sessionUIState.ts`](../src/sessionUIState.ts) (`SessionElementRegistry`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (`set`/`get`/`delete` verknüpft DOM-Element extern) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (prüft explizit `"GUI" in session === false` — Core-Objekt bleibt unverändert) |
| **Visuelle Sicherheits-Fingerprints** | B | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) (`fingerprintBytes`, `drunkenBishop`, `renderSecurityFingerprint`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (deterministisches 17×9-Raster `drunken-bishop-v1`, Schrittsumme = `bytes.length * 4`, SVG-`<rect>`-Rendering & Attribute) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Ablehnung leerer Strings, Nicht-Hex-Zeichen und Eingaben > 64 Bytes) |
| **EVSE-ID- & POI-URL-Validierung** | B | [`src/poiURLs.ts`](../src/poiURLs.ts) (`stationEVSEId`, `stationProofURL`, `stationPriceStatementsURL`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Trimming, kanonischer Aufbau von `/EVSEs/<id>/proof` und `/priceStatements` unter Entfernen von Query/Fragment) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Ablehnung von Path-Traversal `../escape` und Whitespace in EVSE-IDs) |
| **POI-Transport & Streaming-Limit** | B | [`src/poiTransport.ts`](../src/poiTransport.ts) (`getDefaultPOIFetch`, `setDefaultPOIFetch`, `readResponseWithinLimit`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (Override & Restore der Fetch-Brücke, gültige Antwort innerhalb des Byte-Limits) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (harter Abbruch bei Überschreitung von `maxPayloadBytes`) |
| **LiveLink-SSRF-Schutz & gehashter TOFU-Origin-Store** | B | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) (`upsertTrustedOrigin`, `matchesTrustedOrigin`, `isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`, `sanitizeTrustLabel`, `trustLabelForOrigin`, `parseTrustedOriginsStore`, `pruneExpiredTrustedOrigins`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (HMAC-SHA-256 Matching, individuelle Random-Salts, kein Klartext-Origin im JSON, HTTPS/WSS zulässig, Loopback im Dev-Modus, Idle-Expiry-Pruning) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Ablehnung von `http:`, `javascript:`, `file:`, Loopback, RFC 1918, Link-Local, IPv4-mapped IPv6, `__proto__`/`toString`/unbekannten Algorithmen, defektem Base64, Hostname-Smuggling, Steuer-/Bidi-Zeichen, korruptem Store-JSON) |
| **Browser-Dateityp-Erkennung & Live-Input-Vorfilter** | B / C | [`src/browserFiles.ts`](../src/browserFiles.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts) (`browserFileTypeFromNameOrData`, `originalLiveInput`, `hasSessionPOIContext`, `sessionEVSEId`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (PNG-Endung, Inline-SVG-Erkennung, POI-Kontext-Erkennung, konsistente EVSE-IDs) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Binär-PNG im Live-Input wirft nicht, `hasSessionPOIContext` ist `false` ohne Evidenz, widersprüchliche EVSE-IDs in derselben Sitzung werfen Fehler) |
| **Gebündelte Public-Keys (JSONL), Evidenz-Archiv & Migration** | B / C | [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (`parseTrustedPublicKeysJSONL`, `sessionEvidenceId`, `readStoredSessionEvidence`, `SessionEvidenceStore`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (gültige leere JSONL, gültiger SHA-256-Evidenz-Datensatz), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (IndexedDB v1→v2 Migration, Cursor-Pagination `listPage()`, Re-Verifikation via `get()`, Löschung auf kompiliertem `dist/`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (Ablehnung von UTF-8-BOM, ungültigem JSONL mit Zeilennummer, manipulierten Archivierungs-Dokumenten via Digest-Mismatch, Multibyte-UTF-8 `policySnapshot` > 2 MiB, beschädigtem v1-Record in IndexedDB) |
| **Historisches Sitzungs-Panel (3-Zustands-Anzeige)** | C | [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) (`HistoricalSessionPanel`) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (vollständig verifizierte Sitzung mit `bindings`/Fingerprint-SVG über `ownerDocument`, `valid`-Zustand, Checkpoint- & Witness-Anzeige) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (`invalid-signature`, `unsupported`, `identity-conflict` & `record-conflict` mit ungültiger Signatur, fehlende Inklusion) |

### 4.2 Querschnitts-, Sicherheits- & WELMEC-/CRA-Anforderungen

| Anforderung | Normbezug | Quelldatei(en) | Automatisierte Verifikation |
|---|---|---|---|
| **Null HTML-/Script-Injektions-Sinks (`src/` & `dist/`) & Core-Asset-Treue** | WELMEC 7.2, PTB-A 50.7, EU CRA Anh. I Teil I (2)(j) | Gesamtes Verzeichnis `src/*.ts`, kompiliertes `dist/*.js` & `dist/core/*` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (prüft `src/*.ts` **und** `dist/*.js` auf 11 verbotene Sinks inkl. `innerHTML`, `DOMParser`, `setHTMLUnsafe`, `createContextualFragment`, `srcdoc`, `eval`, String-`setTimeout`; Byte-Vergleich von `dist/core/*` gegen `@open-charging-cloud/chargy-core`) |
| **Strikte statische Typ- & Lint-Sicherheit** | EU CRA Anh. I Teil I (1)/(2)(j) | [`tsconfig.json`](../tsconfig.json), [`tsconfig.build.json`](../tsconfig.build.json), [`eslint.config.js`](../eslint.config.js) | `npm run typecheck` (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`) & `npm run lint` (`strictTypeChecked`, `--max-warnings=0`) |
| **Reproduzierbare Build-Artefakte & Prüfsummen** | WELMEC 7.2 (Software-Identifikation), EU CRA Anh. I Teil II (8) | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | `npm run verify:reproducible` (Linux & Windows in CI) + `sha256sum -c` / `sha512sum -c` im CI-Job `supply-chain-audit` |
| **Deterministische & schema-validierte SBOM (CycloneDX 1.6 & SPDX 2.3)** | EU CRA Anh. I Teil II (1) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | `SOURCE_DATE_EPOCH=... npm run sbom`, Byte-Vergleich (`cmp -s`) & `npm run sbom:validate` gegen SHA-256-gepinnte Offline-Schemas (`schemas/`) im CI-Job `supply-chain-audit` |

---

## 5. Kryptografie-Inventar, Schlüssellängen & bewusste Einschränkungen

### 5.1 Direkt in `ChargyGUI.TS` eingesetzte kryptografische Primitive & Visualisierungsverfahren

`ChargyGUI.TS` implementiert **keine eigenen Signaturalgorithmen oder Kurvenarithmetik**. Direkt aufgerufen werden ausschließlich die folgenden Primitive:

| Primitiv / Verfahren | Standard | Schlüssel- / Ausgabelänge | Implementierung | Einsatz in `ChargyGUI.TS` |
|---|---|---|---|---|
| **HMAC-SHA-256** | RFC 2104 / FIPS 180-4 | 256-Bit Key (frischer 32-Byte-Salt pro Eintrag) → 256-Bit MAC | `@noble/hashes/hmac.js` + `@noble/hashes/sha2.js` in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L134-L207) | OpenSSH-analoges Hashing gespeicherter LiveLink-Origins (Schutz gegen Bewegungsprofile & Harvesting; zeitkonstanter Byte-Vergleich) |
| **SHA-256 (Content-Adressierung & Integrität)** | FIPS 180-4 (+ RFC 8785 Canonical JSON bzw. deterministisches `JSON.stringify` bei festen Schlüsseln) | 256 Bit (32 B / 64 Hex-Zeichen) | `hash("sha256", ...)` & `canonicalJSONBytes` aus `@open-charging-cloud/wwcp-poi` | Deterministische Speicher-IDs, Policy-/Netzwerk-Identitäten & Integritäts-Prüfsummen in [`src/trustStore.ts`](../src/trustStore.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (`JSON.stringify` mit fester Schlüsselreihenfolge; `savedAt` bewusst außerhalb der Content-ID), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts) |
| **CSPRNG (`getRandomValues`, `randomUUID`)** | W3C Web Crypto API | 256 Bit (Salt) / 122 Bit Entropie (UUIDv4) | Laufzeit-`crypto.getRandomValues` & `crypto.randomUUID` | Frische 32-Byte-Salts in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L246), Revisions-/Generations-IDs gegen Race-Conditions in [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts#L48) und [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts#L36) |
| **Drunken Bishop (`drunken-bishop-v1`)** | Kompatibel zu OpenSSH / Styx | Eingabe: 1–64 Bytes (8–512 Bit) → 17×9-Besuchsraster | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts) | **Nicht-kryptografische visuelle Darstellung** von Hex-Fingerprints (reine Wiedererkennungshilfe, kein Identifikator) |

### 5.2 Delegierte Kryptografie in Abhängigkeiten

Alle asymmetrischen Signaturprüfungen, ASN.1-DER-/COSE-/CBOR-Dekodierungen und Merkle-Beweise werden strikt an die spezialisierten Kernbibliotheken delegiert:

| Abhängigkeit | Kryptografischer Verantwortungsbereich | Referenziertes Detail-Inventar |
|---|---|---|
| **`@open-charging-cloud/chargy-core`** (re-exportiert über [`src/index.ts`](../src/index.ts)) | Eichrechtliche Messwert-Verifikation (`ECDSA secp192r1/secp224k1/secp256r1/secp256k1/secp384r1/secp521r1`, `Ed25519`/`Ed448`, `ML-DSA-44/65/87`, `SHA-256/384/512`, striktes ASN.1-DER, RFC 8785 Canonical JSON, LiveLink-Dokument-Signaturen, Zählerschlüssel-Bindung) | Siehe `ChargyCore.TS/documentation/AUDIT.md`, Abschnitt 5 |
| **`@open-charging-cloud/wwcp-poi`** (Single-Instance via [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), nutzt `@vanaheimr/cose` & `@vanaheimr/metrological-cbor`) | Verifikation von WWCP-POI Trust Anchors, KeyStatements, ChargingStationProofs, Checkpoints, Merkle-Inklusionsbeweisen, PriceStatements, Witness-Publication-Receipts, Trust-Transitions & `observedVersionsChecksum` | Paket `@open-charging-cloud/wwcp-poi@0.2.0` (`@noble/curves`, `@noble/hashes`, `@noble/ciphers`, `@noble/post-quantum`, `@vanaheimr/cose`, `@vanaheimr/metrological-cbor`) |

### 5.3 Bewusste Einschränkungen, Architektur-Invarianten & Fail-Closed-Entscheidungen

1. **Keine eigene Eichrechts-Kryptografie im GUI-Layer:**
   - `ChargyGUI.TS` prüft niemals selbst Signaturen von Messwerten; es zeigt ausschließlich die von `ChargyCore.TS` gelieferten Verifikationsmodelle an. Ein Fehler im GUI-Layer kann daher kein mathematisches Prüfergebnis in `ChargyCore.TS` verfälschen.
2. **Keine persistierten „Green Flags" oder Autorisierungs-Caches:**
   - Weder `TrustStore` noch `SessionEvidenceStore` oder `POIObservedHistoryStore` speichern ein wiederverwendbares „Vertrauenswürdig"-Flag. Jeder Prüfaufruf über `POITrustService` liest den aktuellen lokalen Zustand transaktional neu ein und verifiziert die Original-Dokumente ab den lokalen Wurzeln erneut (inklusive Re-Check nach Netzwerk-I/O gegen TOCTOU-Races).
3. **Policy-gebundene Isolation statt globaler Vertrauens-Union:**
   - Manuell akzeptierte Schlüssel gelten strikt für genau eine Anchor-Policy (`trustAnchorStorageId(anchor)`). Unverifizierte oder fremde Policies werden in [`src/roamingNetworks.ts`](../src/roamingNetworks.ts) isoliert gehalten, selbst wenn sie denselben Netzwerk-Identifikator beanspruchen. Empfehlungen aus Dokumenten (z. B. Witness-Vorschläge oder Trust-Transitions) ändern niemals automatisch lokales Vertrauen.
4. **Explizite Grenzen des gehashten LiveLink-Origin-Stores (`src/liveLinkTrust.ts`):**
   - Wie bei OpenSSH `HashKnownHosts` verhindert der 32-Byte-Per-Entry-Salt vorberechnete Tabellen und die Korrelation zweier Installationen und macht einen lokalen Snapshot als Harvesting-Quelle unbrauchbar. **Bewusste Grenze:** Öffentlich bekannte Endpunkt-URLs können bei lokalem Zugriff weiterhin per Einzel-Rateversuch gegen einen Eintrag getestet werden. Unbekannte Algorithmus-Bezeichner werden erhalten, matchen aber niemals (Fail-Closed).
5. **Drunken Bishop ist keine kryptografische Hash-Funktion:**
   - `drunken-bishop-v1` (17×9-Raster) dient ausschließlich der visuellen Mustererkennung durch Menschen; verschiedene Fingerprints können ähnliche Raster ergeben. Daher stellt [`renderSecurityFingerprint`](../src/securityFingerprintView.ts) stets zusätzlich den vollständigen Hex-Fingerprint zum exakten Vergleich bereit.
6. **Strikte Transport- & SSRF-Policy (Fail-Closed):**
   - Externe POI-/LiveLink-Abrufe sind standardmäßig ausschließlich über `https:` an öffentliche Internet-Hosts zulässig (`credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, Ablehnung eingebetteter URL-Zugangsdaten). Ausnahmen für lokale Entwicklung (`ITransportAllowances`) sind ausschließlich über explizite Aufruf-/Build-Parameter möglich — niemals über Dokument-Inhalte oder Nutzereingaben.
7. **Keine privaten Schlüssel im GUI-Layer:**
   - `ChargyGUI.TS` verwaltet, speichert und verwendet keine privaten Signierschlüssel.
8. **Grenzen der IndexedDB-Integritätsprüfung:**
   - Die SHA-256-Content-IDs und Checksummen in `ChargyTrustManagement`, `ChargySessionEvidence` und `ChargyPOIObservedHistory` schützen zuverlässig vor zufälliger Datenkorruption, Schema-Drift und naiven Manipulationen, bieten aber naturgemäß keinen Hardware-Schutz gegen einen vollständig kompromittierten Browser-Prozess oder Angreifer mit Schreibzugriff auf die Browser-Datenbank.

---

## 6. SBOM, Checksummen & Reproducible-Build-Prüfung

Für eine lückenlose Nachvollziehbarkeit sowohl im PTB-Einfrierprozess (Software-Identifikation über SHA-512) als auch für EU CRA Anhang I Teil II (maschinenlesbare SBOM & Lieferkettenintegrität) stehen reproduzierbare, Zero-Dependency-Skripte direkt im Repository bereit und laufen automatisch in GitHub Actions.

### 6.1 Lokale & CI-Befehle

| Befehl | Skript | Zweck |
|---|---|---|
| `npm run verify` | `typecheck && lint && build && test` | Vollständige statische Analyse (`tsc --noEmit`, `eslint . --max-warnings=0`), Build (`dist/` + `dist/core/*`) und Vitest-Suite (inkl. XSS-/SSRF-/Integritäts-Audit gegen `src/` **und** `dist/`) |
| `npm run verify:reproducible` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) | Führt **zwei saubere Clean-Builds** nacheinander aus, vergleicht die SHA-512-Digests beider Tarballs, erfasst die gepackten Dateien und schreibt `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, `artifacts/build-manifest.json` sowie das verifizierte `artifacts/*.tgz` |
| `npm run checksums` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) (`--checksums-only`) | Erzeugt die Prüfsummendateien über den aktuellen Build-Stand ohne zweiten Build-Durchlauf |
| `npm run sbom` | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs) | Erzeugt deterministische SBOMs in **CycloneDX 1.6** (`artifacts/sbom.cdx.json`) und **SPDX 2.3** (`artifacts/sbom.spdx.json`) direkt aus `package.json` und `package-lock.json` (aktuell **41 Runtime-/Optional-Komponenten** inkl. vollständigem transitivem Abhängigkeitsgraph von `@open-charging-cloud/chargy-core@0.19.2`, SHA-512-Integrity-Hashes sowie `SOURCE_DATE_EPOCH`-Unterstützung) |
| `npm run sbom:validate` | [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | Validiert `artifacts/sbom.cdx.json` und `artifacts/sbom.spdx.json` **vollständig offline** gegen die SHA-256-gepinnten offiziellen Schemas in `schemas/` (optional `--remote` für Hash-geprüften Online-Abgleich) |
| `node scripts/test-archive.mjs` | [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) | Führt IndexedDB-v1→v2-Migrations-, Paginierungs-, Integritäts- und Löschtests in Headless Chromium gegen das kompilierte `dist/sessionEvidenceStore.js` aus |

### 6.2 CI-Verankerung ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

Alle Workflows laufen mit minimalen Rechten (`permissions: { contents: read }`) und **Commit-SHA-gepinnten GitHub Actions**. Neben der Multi-OS-/Multi-Node-Testmatrix (`ubuntu-latest` Node 22.18 & 26, `windows-latest` Node 24 inkl. `npm run verify:reproducible` unter Windows) führt der Job **`supply-chain-audit`** bei jedem Push und Pull Request aus:

1. `npm ci` (strikte Lockfile-Installation mit SHA-512-Integrity-Prüfung über alle gepinnten Registry-Pakete)
2. `npm run verify:reproducible` (Zwei-Pass-Build-Determinismus über das gepackte npm-Tarball sowie alle enthaltenen Dateien)
3. Unabhängige Gegenprüfung via GNU coreutils: `sha256sum -c artifacts/SHA256SUMS.txt && sha512sum -c artifacts/SHA512SUMS.txt`
4. `node scripts/test-archive.mjs` (IndexedDB-v1→v2-Migration, Paginierung & Integrität in Headless Chromium gegen kompiliertes `dist/`)
5. Deterministische SBOM-Generierung mit `SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom`, Byte-Vergleich (`cmp -s`) über eine zweite Generierung sowie Offline-Schema-Validierung mit `npm run sbom:validate`
6. `npm audit --omit=dev --audit-level=high` zur Prüfung der Produktions-Abhängigkeiten auf bekannte Schwachstellen
7. Upload aller Audit-Artefakte (`sbom.cdx.json`, `sbom.spdx.json`, `SHA256SUMS.txt`, `SHA512SUMS.txt`, `build-manifest.json`, `*.tgz`) als Workflow-Artifact `audit-supply-chain-artifacts`

### 6.3 Schritt-für-Schritt-Prüfablauf für Auditoren (PTB / Benannte Stelle)

Ein externer Prüfer kann einen Release-Stand auf einer sauberen Maschine (vollständig offline nach einmaligem `npm ci`) wie folgt unabhängig nachprüfen:

```bash
# 1. Exakten Git-Commit auschecken und Integrität prüfen
git checkout <release-tag-or-commit>
git status

# 2. Gepinnte Abhängigkeiten exakt gemäß package-lock.json installieren
npm ci

# 3. Vollständige Verifikation (Typprüfung, ESLint --max-warnings=0, Build, Vitest-Suite inkl. Security-Audit auf src/ & dist/)
npm run verify

# 4. Zwei-Pass-Reproduzierbarkeit prüfen und SHA-256/SHA-512-Prüfsummen inkl. .tgz erzeugen
npm run verify:reproducible

# 5. Prüfsummen mit Systemwerkzeugen gegenprüfen
sha256sum -c artifacts/SHA256SUMS.txt
sha512sum -c artifacts/SHA512SUMS.txt

# 6. Deterministische SBOMs (CycloneDX 1.6 & SPDX 2.3) erzeugen und offline gegen SHA-256-gepinnte Schemas validieren
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom
npm run sbom:validate
```

Die resultierenden SHA-512-Werte von `dist/index.js`, `dist/measurementDetailsRenderer.js`, `dist/domHelpers.js`, `dist/sessionUIState.js` sowie der gesamten `artifacts/SHA512SUMS.txt` können direkt gegen die im Release-Protokoll bzw. in der Baumusterprüfbescheinigung dokumentierten Hashes abgeglichen werden.

---

## 7. Schwachstellenbehandlung & Freeze-Prozess

- **Meldeweg:** Ausschließlich vertraulich über GitHub Private Vulnerability Reporting oder PGP-verschlüsselt an `info@graphdefined.com` (Key ID `0xC6CBE6A4`, Fingerprint `3CD0 09F4 0008 616A 91D0 7646 2DD3 B48B C6CB E6A4`, Details siehe [`SECURITY.md`](../SECURITY.md)).
- **Eingefrorene Prüfständer (PTB-Freeze):** Da die Prüfsummen einer zugelassenen Transparenzsoftware — einschließlich der eichrechtlich relevanten Anzeigeschicht (Schicht A) — Bestandteil der eichrechtlichen Dokumentation sind, erfolgen **keine stillen automatischen Updates**. Sicherheitskorrekturen führen stets zu einer neuen, eindeutig versionierten Freigabe mit aktualisierter SBOM und neuer `SHA512SUMS.txt`, sodass Änderungen zwischen Baumuster-Versionen über `git diff`, SBOM-Diff und Traceability Matrix vollständig nachvollziehbar bleiben.
