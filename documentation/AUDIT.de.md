# Audit-Leitfaden für ChargyGUI.TS (EU MID / PTB, EU CRA & EU NIS2)

> **Sprache / Language:** [English (`AUDIT.md`)](AUDIT.md) | **Deutsch (`AUDIT.de.md`)**

Dieses Dokument ist der zentrale technische Audit-Leitfaden für die Bibliothek **`@open-charging-cloud/chargy-gui`** (`ChargyGUI.TS`). Es richtet sich sowohl an Prüfstellen im gesetzlichen Mess- und Eichrecht (**Physikalisch-Technische Bundesanstalt (PTB)**, insb. AG 8.51 Metrologiesoftware / FB 2.3) als auch an **Benannte Stellen nach EU CRA** sowie an **NIS2-regulierte Ladeinfrastrukturbetreiber (CPOs, Stadtwerke, eMSPs)** und deren Prüfer im Umfeld des **BSI**.

> **Regulatorischer Hinweis (Multi-Regime-Abgrenzung):** In der Praxis fallen **EU MID**, **EU CRA** und **EU NIS2** in die Zuständigkeit **unterschiedlicher Prüfstellen und Aufsichtsbehörden** — die PTB prüft ausschließlich Mess- und Eichrecht, nicht Produkt-Cybersicherheit nach CRA oder Betreiberpflichten nach NIS2. Dieser Leitfaden dokumentiert alle drei Perspektiven bewusst in **einem konsistenten, widerspruchsfreien Referenzdokument**, damit Hersteller, Prüfstellen und Betreiber auf derselben technischen Evidenzbasis arbeiten können (ergänzend zum Audit-Leitfaden der Schicht 1 in `ChargyCore.TS/documentation/AUDIT.de.md`).

---

## 1. Prüfgegenstand, Normativer Rahmen & Zuständigkeiten

| Merkmal | Wert |
|---|---|
| Paketname | `@open-charging-cloud/chargy-gui` |
| Aktuelle Version | `0.10.0` (siehe [`package.json`](../package.json)) |
| Lizenz | `AGPL-3.0-only` ([`LICENSE`](../LICENSE)) |
| Ziel-Laufzeiten | Browser-DOM (WebApp, Electron Renderer, Cordova WebView) & Node.js `>= 24.11.0` (Build & Tests) |
| Sprache / Build | TypeScript 7.1.2 (`strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`), `tsc` (ESM + `.d.ts` + Inline-Source-Maps), ESLint `strictTypeChecked` (TypeScript 6.0.3, `--max-warnings=0`) |
| Kern-Abhängigkeiten | `@open-charging-cloud/chargy-core@^0.28.0` (Schicht 1 — 100 % DOM-freier eichrechtlicher Prüfkern), `@open-charging-cloud/wwcp-poi@^0.10.0` (Single-Instance POI-Verifikation), `@noble/hashes@^2.5.1` (HMAC-SHA-256) |
| Sicherheitsrichtlinie | [`SECURITY.md`](../SECURITY.md) (GitHub Private Vulnerability Reporting + PGP `0xC6CBE6A4`) |

### 1.1 Abgrenzung der Regelwerke & Prüfstellen

| Regelwerk | Prüfebene | Zuständige Stelle (DE / EU) | Rolle von `ChargyGUI.TS` & Prüfungsfokus |
|---|---|---|---|
| **EU MID (RL 2014/32/EU)**, MessEG / MessEV, **WELMEC 7.2**, **PTB-A 50.7** | **Produkt** (Metrologie & Eichrecht) | **PTB** / Benannte Stelle nach MID (Modul B/D/F) | **Prüfgegenstand (Schicht A)**: unverfälschte, XSS- und Race-Condition-freie Anzeige geprüfter Messwerte, Zähleridentitäten, öffentlicher Schlüssel, Hashes und Prüfergebnisse (PTB-A 50.7 Abschn. 3.1.1.3 B); strikte Softwaretrennung von `ChargyCore.TS` (`SessionElementRegistry`, keine DOM-Kontamination metrologischer Datenstrukturen); Software-Identifikation & Freeze |
| **EU CRA (VO (EU) 2024/2847)** | **Produkt** (Cybersicherheit „Product with Digital Elements“) | **Benannte Stelle nach CRA** (Art. 39 ff.) / Marktüberwachungsbehörde | **Software-Komponente** (Abgrenzung Open-Source-Bibliothek `AGPL-3.0-only` / Open-Source-Steward nach **Art. 24** vs. kommerzieller Hersteller/Inverkehrbringer nach **Art. 13**): Security-by-Design (XSS-/SSRF-/DoS-Schutz), Risikobewertung, maschinenlesbare & schema-validierte SBOM, Reproducible Builds, Schwachstellenmanagement (Anhang I & VII) |
| **EU NIS2 (RL (EU) 2022/2555)** & deutsches BSIG | **Einrichtung / Betreiber** *(keine Benannte Stelle)* | **BSI** (nationale Aufsichtsbehörde) & Betreiber-Auditoren | **Lieferketten-, Client-Sicherheits- & Krypto-Nachweis** für regulierte Betreiber im Sektor Energie (Anhang I Sektor 1 Elektrizität, inkl. Betreiber von Ladepunkten nach RL (EU) 2019/944 Art. 2 Nr. 33): Art. 21 Abs. 2 lit. d/e/f/h & Art. 23 |
| **EU AFIR (VO (EU) 2023/1804)** & **DSGVO (VO (EU) 2016/679)** *(Kontext)* | **Ladeinfrastruktur / Preistransparenz & Privacy-by-Design** | Nationale Markt-/Regulierungs- & Datenschutzbehörden | Kontextbezug für Schicht-C-Preistransparenz ([`src/sessionPricePanel.ts`](../src/sessionPricePanel.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts)) sowie datensparsame Speicherung ohne Bewegungsprofile ([`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), `credentials: "omit"`, `referrerPolicy: "no-referrer"`) |

---

## 2. Softwaretrennung & Schichtenmodell (WELMEC 7.2 / PTB-A 50.7)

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
- **Keine eigene Eichrechts-Signaturprüfung in `ChargyGUI.TS`:** Sämtliche mathematischen Messwert-, Hash- und Signaturprüfungen erfolgen ausschließlich im 100 % DOM-freien `@open-charging-cloud/chargy-core` (siehe `ChargyCore.TS/documentation/AUDIT.de.md`).
- **Datengetriebene Darstellung statt HTML-Generierung im Core:** `ChargyGUI.TS` konsumiert ausschließlich die unveränderlichen, DOM-freien `IMeasurementDetailModel`-Strukturen von `ChargyCore.TS` und erzeugt daraus DOM-Knoten über sichere APIs (`createElement`, `createTextNode`, `textContent`, `createElementNS`).
- **Keine Mutation von `ChargyCore`-Sitzungsobjekten:** Die Zuordnung zwischen geprüften `IChargingSession`-Objekten und ihren UI-Containern erfolgt extern über [`SessionElementRegistry`](../src/sessionUIState.ts) (`WeakMap<IChargingSession, HTMLDivElement>`).
- **Null unsichere HTML-/Code-Injektions-Sinks (`src/` & `dist/`):** Keine Datei unter `src/` und kein kompiliertes Modul unter `dist/` verwendet `.innerHTML`, `.outerHTML`, `.insertAdjacentHTML`, `.setHTMLUnsafe`, `.createContextualFragment`, `new DOMParser`, `.srcdoc`, `document.write`/`writeln`, `eval()`, `new Function()` oder String-`setTimeout`/`setInterval`. Diese Invariante wird automatisch in [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) gegen `src/*.ts` **und** `dist/*.js` geprüft.
- **Kein gecachtes „Green Flag“ im Trust-/POI-Layer:** Lokale IndexedDB-Speicher (`TrustStore`, `SessionEvidenceStore`, `POIObservedHistoryStore`, `POIWitnessTrustStore`) speichern ausschließlich Original-Evidenz und explizite lokale Benutzerentscheidungen — niemals zwischengespeicherte Verifikationsurteile.

### 2.2 Interne Abgrenzung innerhalb von `ChargyGUI.TS`

Alle **59 Quelldateien** unter `src/` (sowie das Build-Hilfsskript [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs)) sind eindeutig genau einer der folgenden drei Klassen zugeordnet:

#### Schicht A — Legally Relevant Presentation Core (eichrechtlich relevante Anzeige- & Trennungsschicht)
Diese Module bilden den für PTB-A 50.7 / WELMEC 7.2 relevanten Präsentationskern. Sie gewährleisten, dass Messwerte, Zähleridentitäten, Hashes, öffentliche Schlüssel, erwartete Signaturen und das Prüfergebnis (`valid`/`invalid`) unverfälscht, deterministisch und ohne XSS-, Spoofing- oder Race-Condition-Risiko angezeigt werden. Jede Änderung in dieser Schicht erfordert eine Änderungsbewertung gemäß Abschnitt 8.1.

| Bereich | Quelldateien | Verantwortung |
|---|---|---|
| **Messwert-Detail-Renderer** | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) | XSS-freies Rendering von `IMeasurementDetailModel` (`renderMeasurementDetails`, `renderMeasurementValueDetails`): vollständiger Reset zwischen Aufrufen, Verwerfen überholter paralleler Renders (`pendingMeasurements`), Single-Pass-Substitution in `renderIntro`, Klartext-Felder mit Hex-Markierung, OCMF-Kompakt-/Pretty-Ansicht, Hash, Public Key (`plain`, `leadingFour`, `derXY`), erwartete Signatur (`plain`, `rs`, `derRS`) und `data-state`-Verifikations-Badge |
| **Sichere DOM-Bausteine** | [`src/domHelpers.ts`](../src/domHelpers.ts) | Zentrale XSS-freie DOM-Helfer (`escapeHTML`, `clearElement`, `createDiv`, `createDiv2`, `createIcon`, `setIconContent`, `appendRelevanceBadge`, `createSafeExternalLink`, `createTextPopup`, `setLocalizedContent`, `renderPrettyJSON`, Fullscreen-Helfer); strikte URL-Schema-Prüfung (`http:`/`https:` + `rel="noopener noreferrer"`); lokalisierte Texte erlauben ausschließlich `<span class="important">` |
| **Externe Sitzungs-UI-Zuordnung** | [`src/sessionUIState.ts`](../src/sessionUIState.ts) | `SessionElementRegistry` (`WeakMap<IChargingSession, HTMLDivElement>`) zur strikten WELMEC-7.2-Trennung von DOM-Zustand und metrologischen Core-Objekten |
| **Kontrollierter Einstieg & Core-Asset-Sync** | [`src/index.ts`](../src/index.ts), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | Re-Export von `@open-charging-cloud/chargy-core` und Byte-für-Byte-geprüfte Übernahme von `i18n.json`, `validationRules.json` und `package.json` nach `dist/core/` |

#### Schicht B — Container-, Transport-, Eingabe- & Convenience-Layer (nicht-metrologische Vorverarbeitung & Sicherheitsgrenzen)
Diese Module übernehmen Datei-Vorverarbeitung, Transport- und SSRF-Härtung, URL-/EVSE-ID-Validierung, datenschutzfreundliches Origin-Pinning sowie rein visuelle Fingerprint-Darstellung. Sie beeinflussen das mathematische Prüfergebnis von `ChargyCore.TS` **nicht**, bilden jedoch wegen ihrer unmittelbaren Exponiertheit gegenüber unkontrollierten Eingaben und Netzwerkantworten einen zentralen Schwerpunkt der **EU-CRA-** und **EU-NIS2-Prüfung**.

| Bereich | Quelldateien | Verantwortung & Sicherheitsgrenzen |
|---|---|---|
| **Transport-Abstraktion & Payload-Limits** | [`src/poiTransport.ts`](../src/poiTransport.ts) | Austauschbare Fetch-Brücke (`getDefaultPOIFetch`, `setDefaultPOIFetch` für Electron-IPC); Streaming-Größenbegrenzung (`readResponseWithinLimit` prüft `Content-Length` und bricht Streams oberhalb von `maxPayloadBytes` hart ab) |
| **SSRF-Schutz, Transport-Policy & LiveLink TOFU-Store** | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) | Blockiert Klartext-Protokolle (`http:`/`ws:`) sowie Loopback-, RFC-1918-, Link-Local- und IPv6-gekapselte IPv4-Ziele (`isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`); begrenzt Refresh-Intervalle (`5 s – 24 h`) und Payloads (`1 MiB` Default); speichert Origin-Zustimmungen OpenSSH-analog gehasht mit `HMAC-SHA-256` + 32-Byte-Salt (`upsertTrustedOrigin`, `matchesTrustedOrigin`), Idle-Expiry (`6 Monate` Default, `[1, 120]`), Label-Sanitizing und Hostname-Schmuggel-Schutz |
| **EVSE-ID- & Endpunkt-Validierung** | [`src/poiURLs.ts`](../src/poiURLs.ts) | Strikte Validierung von EVSE-IDs (`stationEVSEId`: 1–256 Zeichen, keine Steuerzeichen, kein Whitespace, keine `/`, `\`, `?`, `#`, `.`, `..`) und sichere URL-Konstruktion (`stationProofURL`, `stationPriceStatementsURL`) ohne Path-Traversal |
| **Browser-Dateierkennung & SVG-Normalisierung** | [`src/browserFiles.ts`](../src/browserFiles.ts) | MIME-/Endungserkennung (`browserFileTypeFromName`, `browserFileTypeFromNameOrData`), Dateinamensnormalisierung und Pixel-scharfe SVG-QR-Normalisierung (`normalizeDroppedSVGImageData`) |
| **Visuelle Sicherheits-Fingerprints** | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) | Deterministische `drunken-bishop-v1`-Darstellung (17×9-Raster, 1–64 Byte Hex) als SVG + Volltext-Anzeige/Copy-Button; explizit **reine Darstellung, keine Vertrauensentscheidung** |
| **Single-Instance-Brücke & Konfigurationsparser** | [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/roamingNetworks.ts`](../src/roamingNetworks.ts) | Single-Instance-Export von `@open-charging-cloud/wwcp-poi`; Fail-Closed-JSONL-Parser für gebündelte Schlüssel (`parseTrustedPublicKeysJSONL`: lehnt UTF-8-BOM, Syntaxfehler und doppelte Key-IDs ab); Gruppierung authentifizierter vs. unverifizierter Roaming-Netzwerke |

#### Schicht C — Experimental / Extensions (WWCP-POI Trust-UI, CTR-EV- & PTB-DCC-Views, Live-Transparenz, Preisbindung, historische Evidenz, Langzeitprüfung & Prüfberichte)
Diese **46 Module** realisieren die UI-Panels, Datenlader und IndexedDB-Speicher für WWCP Proof-of-Integrity (POI), CTR-EV-Fahrzeugprüfung, Darstellung Digitaler Kalibrierscheine der PTB (DCC v3.4.0 / `mCBOR-DCC`) & Dual-Custody-Abgleich, LiveLink-Sitzungen, Stationsnachweise, Policy-Succession, lokale Equivocation-Erkennung, Tarif-/Preisprüfung, Langzeitprüfung sowie Prüfberichte mit ihren Signaturen und dem Ablauf des Prüfdienstes. Für diese Erweiterungen wird **noch keine abschließende PTB-Baumusterprüfbescheinigung** vorausgesetzt; sie greifen **niemals** in die klassischen Eichrechts-Prüfpfade ein.

| Bereich | Quelldateien | Status & Sicherheitsabgrenzung |
|---|---|---|
| **Trust-Anchor-Import, Vorschau & KeyStatement-Verifikation** | [`src/trustAnchorImport.ts`](../src/trustAnchorImport.ts), [`src/trustAnchorPreview.ts`](../src/trustAnchorPreview.ts), [`src/trustAnchorData.ts`](../src/trustAnchorData.ts), [`src/trustAnchorDataView.ts`](../src/trustAnchorDataView.ts), [`src/anchorKeyTrust.ts`](../src/anchorKeyTrust.ts), [`src/anchorKeyTrustView.ts`](../src/anchorKeyTrustView.ts) | Preflight-Erkennung (QR/Text), Vorschau ohne automatischen Download, Download nur über explizite Anchor-URLs (`/keyStatement`, max. `1 MiB`, `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`), Policy-gebundene Schlüsselautorisierung |
| **Trust-Store, Trust-Context, Policy-Lineage & UI-Verwaltung** | [`src/trustStore.ts`](../src/trustStore.ts), [`src/trustManagement.ts`](../src/trustManagement.ts), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/trustTransitionView.ts`](../src/trustTransitionView.ts), [`src/rejectedEntryView.ts`](../src/rejectedEntryView.ts) | IndexedDB `ChargyTrustManagement` (transaktionale Snapshots ohne Vermischung von Anchor & gelöschten Schlüsseln; max. 32 Transitions / `8 MiB`; Integritätsprüfung gegen `trustAnchorStorageId` & `stationProofStorageId`), vollständige Lineage-Reverifikation ab Bootstrap-Root (`derivePOITrustLineage`), keine gespeicherten Vertrauens-Tokens. Ein gespeicherter Anker oder Nachweis, den das installierte WWCP/POI ablehnt, begründet kein Vertrauen, verdeckt keinen anderen Eintrag, erscheint mit Grund als ungültig und wird nur auf Wunsch gelöscht |
| **Lokale Versionshistorie (Equivocation-Schutz) & Witness-Policies** | [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`src/poiConsistencyView.ts`](../src/poiConsistencyView.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/poiWitnessManagement.ts`](../src/poiWitnessManagement.ts) | IndexedDB `ChargyPOIObservedHistory` (max. `16 MiB`, versiegelt via `observedVersionsChecksum`, Tab-übergreifende Invalidierung über `BroadcastChannel` ohne Übergabe vertrauenswürdiger Zustände; eine beschädigte Historie hält die Prüfungen geschlossen, die sie brauchen, erscheint mit Grund neben den intakten und wird erst nach einer Warnung und einem zweiten Klick zurückgesetzt) & `ChargyPOIWitnessTrust` (max. `1 MiB`, Optimistic Concurrency über UUID-Revisionen; Empfehlungen erteilen keine Autorität). Eine gespeicherte Richtlinie, die das installierte WWCP/POI ablehnt, hält die Prüfung geschlossen und erscheint mit Grund |
| **Stationsnachweise & Zählerschlüssel-Ansicht** | [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/stationProofView.ts`](../src/stationProofView.ts), [`src/stationProofPanel.ts`](../src/stationProofPanel.ts), [`src/sessionMeterKeyView.ts`](../src/sessionMeterKeyView.ts), [`src/meterKeyProvenance.ts`](../src/meterKeyProvenance.ts) | Download nur von autorisierten Anchor-Spiegeln (`stationProofMaxBytes = 2 MiB`, Timeouts `15 s` / `30 s`, erneute Snapshot-Prüfung nach I/O), Abbruch veralteter UI-Writes bei Navigation |
| **Live-POI-Sitzungen, Sitzungsevidenz & historische Prüfung** | [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts), [`src/sessionPOIPanel.ts`](../src/sessionPOIPanel.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) | LiveLink-Kontinuität & Equivocation-Aufzeichnung (`observeRejectedLiveCandidate`), Preis-Pinning, Größenlimits (`8 MiB` POI-Input, `4 MiB` Live-/Historical-/Price-Evidenz, `16 MiB` Archiv / `2 MiB` UTF-8-Snapshot in `ChargySessionEvidence` v2), paginiertes Archiv (`listPage`), Content-Hash-Identität (`sessionEvidenceId`), strikte EVSE-Konflikterkennung (`sessionEVSEId`) |
| **Preis- & Tarifbindung (inkl. Witness-Receipts)** | [`src/sessionPriceData.ts`](../src/sessionPriceData.ts), [`src/sessionPricePanel.ts`](../src/sessionPricePanel.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts) | Beschränkter Abruf von `/priceStatements` (`2 MiB`) und Witness-Publication-Receipts (max. `16` Abfragen, `64` Receipts, `4 MiB` Gesamtbudget, `referrerPolicy: "no-referrer"`, keine Übertragung von Kunden- oder Startdokumenten) |
| **CTR-EV-Fahrzeugprüfung & Dual-Custody-Merge-UI** | [`src/evLocalization.ts`](../src/evLocalization.ts), [`src/evVerificationViews.ts`](../src/evVerificationViews.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) | XSS-freie DOM-Darstellung der CTR-EV-Verifikationsmodelle aus `ChargyCore.TS` (`EVSessionPanel`, `renderDualCTRMergeView`, `resolveI18NString`); unterscheidet bewiesene (`invalid`) vs. unbewiesene (`warning`) unterschlagene Ablehnungen, Stationswert- und Bestätigungskonflikte; bleibt bei reinen Stations-CTRs leer |
| **CTR-EV-Bilanz-, PTB-DCC- & Sitzungsprüfansichten** | [`src/evBalanceView.ts`](../src/evBalanceView.ts), [`src/dccVerificationView.ts`](../src/dccVerificationView.ts), [`src/sessionVerificationView.ts`](../src/sessionVerificationView.ts), [`src/sessionNotices.ts`](../src/sessionNotices.ts) | XSS-freie Darstellung der messtechnischen Energiebilanzen von Core je Richtung (`renderEVBalanceView`, `renderReportEnergyBalances`), der PTB-DCC-v3.4.0- / `mCBOR-DCC`-Zähler-, GUM-Bilanz- & 4-Leiter-HPC-Steckerprüfungen (`renderDCCVerificationView`, `renderReportDCCVerification`) sowie der unabhängigen Prüfdimensionen einer Sitzung (`sessionDimensions`, `renderSessionVerificationView`), ohne daraus ein Gesamturteil abzuleiten, gefolgt von den Fehlern und Hinweisen, die Core zu Datensatz, Sitzung, Messreihe und Messwerten nennt (`sessionNotices`, `renderSessionNotices`) und die nie ein Ergebnis ändern; Kalibrierscheine, die ein Datensatz nennt, die Core mangels DCC-Vertrauensrichtlinie aber nicht geprüft hat, erscheinen als ungeprüft und nicht authentifiziert (`declaredDCCs`, `renderUnverifiedDCCNotice`) |
| **POI-Prüfadapter & Fehleransicht** | [`src/poiVerification.ts`](../src/poiVerification.ts), [`src/poiVerificationView.ts`](../src/poiVerificationView.ts) | Ruft die dedizierten WWCP-POI-APIs innerhalb eines `VerificationBudget` auf (`runPOICheck`, `assertMeterProfile`, `assertHistoricalTime`, `snapshotCheckpoints`); Abbrüche klassifiziert der installierte Verifier, sie erscheinen als unvollständig (`POIIncompleteError`, `renderPOIFailure`), nie als bestanden; `canPinPrice` pinnt einen Preis nur bei gültigen Signaturen, Bindung, Veröffentlichung, Vereinbarung und Zustimmung, ohne Kettenlücken und bei erfüllter Checkpoint-Policy |
| **Langzeitprüfung, Evidenzarchiv & Messwertnachweise** | [`src/longTermReview.ts`](../src/longTermReview.ts), [`src/longTermView.ts`](../src/longTermView.ts), [`src/evidenceArchiveStore.ts`](../src/evidenceArchiveStore.ts), [`src/measurementTrace.ts`](../src/measurementTrace.ts) | Aufrufe der Langzeit-API von Core nur nach Fähigkeitsprüfung (`supportsLongTermReview`, `reviewTrustedArchive`, `inspectArchiveCoverage`); die Ansichten halten Schutzlücken, fehlende Commits und noch nicht abgeschlossene Zeitrunden (`NOT_YET_SETTLED`) sichtbar; IndexedDB `ChargyVerificationArchives` legt VEP-/VEPL-Bytes unter `kind:SHA-256` ab, ein Hash bezeichnet Bytes und nie eine Vertrauensentscheidung; Messwertnachweise behalten Berichts-Hash, JSON Pointer und die einzelnen Entscheidungen von Core |
| **Prüfberichte, Endorsements, Signaturvorschau & Prüfdienst** | [`src/verificationEvidence.ts`](../src/verificationEvidence.ts), [`src/verificationReviewView.ts`](../src/verificationReviewView.ts), [`src/applicationCheckView.ts`](../src/applicationCheckView.ts), [`src/verificationTexts.ts`](../src/verificationTexts.ts), [`src/verificationService.ts`](../src/verificationService.ts), [`src/verificationServiceView.ts`](../src/verificationServiceView.ts) | Öffnet VEP/VEPL über Core (Eingaben max. `50 MiB`, Archive max. `64 MiB`); die Softwareidentität erscheint als Behauptung; Signaturen werden je Rolle nur gegen lokal ausgewählte Schlüssel geprüft; die Signaturvorschau ist die eingefrorene Nutzlast von Core. Der Dienstablauf öffnet selbst keine Verbindung: Transport (`ServiceTransport`), Betreiber, Zweck, hinterlegter Dienstschlüssel und Zeitdienste kommen vom Host. Eine Antwort wird nur übernommen, wenn Cores `chainExtends` bestätigt, dass sie genau die gesendeten Bytes erweitert, und ihr Endorsement wird gegen den hinterlegten Schlüssel geprüft, nie gegen einen Schlüssel aus der Antwort |

---

## 3. Bedrohungsmodell & Vertrauensgrenzen (Threat Model — EU CRA Anh. I & VII / WELMEC 7.2)

### 3.1 Vertrauensgrenzen (Trust Boundaries)

```mermaid
flowchart LR
    Untrusted["Nicht vertrauenswürdige Eingaben (Messdaten-Metadaten, QR-Codes, LiveLink-URLs, externe POI-Server, Antworten von Prüfdiensten, IndexedDB-Daten)"]
    TB1["Vertrauensgrenze 1: Schicht B (SSRF-/Protokoll-Filter, EVSE-ID-Validierung, Streaming-Payload-Limits, JSONL-Parser)"]
    TB2["Vertrauensgrenze 2: Schicht A (XSS-freier DOM-Renderer, Single-Pass-Substitution, Concurrency-Reset, WeakMap-Trennung)"]
    TB3["Vertrauensgrenze 3: Delegierte Kryptografie (ChargyCore.TS & @open-charging-cloud/wwcp-poi, keine gecachten Green Flags)"]
    Shell["Vertrauensgrenze 4: Plattform-Shell (CSP, Electron IPC/Preload, Browser-Sandbox, OS)"]

    Untrusted --> TB1 --> TB3 --> TB2 --> Shell
```

### 3.2 Angreifermodell & Schutzziele (Risikobewertung)

**Angenommener Angreifer:** Ein externer oder manipulativer Akteur (z. B. kompromittiertes CPO-/EMP-Backend, bösartiger QR-Code an einer Ladesäule, manipulierter POI-Spiegelserver oder gefälschte Rechnung), der beliebige Text-, JSON-, URL-, Bild- oder Netzwerkdaten an `ChargyGUI.TS` übergibt — **ohne** volle Kompromittierung des lokalen Betriebssystems oder Browsers des Endnutzers.

| Bedrohung / Angriffsvektor | Risiko ohne Gegenmaßnahme | Technische Kontrolle in `ChargyGUI.TS` | Automatisierter Nachweis |
|---|---|---|---|
| **DOM-XSS / HTML-Injection über Messwert- oder Signer-Felder** | Einschleusung von Skriptcode im Kontext der WebApp/Electron-App; Fälschung des angezeigten Prüfergebnisses | Striktes DOM-API-Rendering (`createTextNode`/`textContent`), 0 verbotene Sinks (11 geprüfte Muster in `src/*.ts` & `dist/*.js`), Single-Pass-Substitution in `renderIntro`, URL-Schema-Allowlist (`http:`/`https:`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **UI-Race-Condition / Stale-Render-Spoofing** | Langsame Prüfung eines alten ungültigen/gültigen Messwerts überschreibt verspätet den aktuell ausgewählten Dialog | Vollständiger DOM-Reset vor jedem Render (`resetMeasurementDetails`), `pendingMeasurements`-Token-Guard verwirft überholte Ergebnisse & Rejections; `generation`-Zähler & `AbortController` in Panels | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts), [`src/trustManagement.ts`](../src/trustManagement.ts) |
| **SSRF & lokales Netzwerk-Scanning über LiveLink/POI-URLs** | Bösartiger QR-Code zwingt Browser/Electron zum Auslesen interner Dienste (`127.0.0.1`, RFC 1918, Cloud-Metadata `169.254.169.254`) | Striktes `https:`/`wss:`-Default; Blockade von Loopback, RFC 1918, Link-Local, ULA & IPv4-in-IPv6 (`::ffff:`, `::/96`, NAT64 `64:ff9b::/96`); `credentials: "omit"`, `redirect: "error"`, Ablehnung von URL-Zugangsdaten | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) |
| **Path-Traversal / URL-Injection über EVSE-IDs** | Manipulierte `EVSEId` (`../admin`) lenkt Proof-/Preisabrufe auf falsche Endpunkte um | `stationEVSEId` verbietet Steuerzeichen, Whitespace, `/`, `\`, `?`, `#`, `.`, `..` und > 256 Zeichen; Query/Fragment werden gestrippt | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **DoS durch übergroße Antworten / Polling-Flut** | Speichererschöpfung (OOM) oder DDoS durch bösartigen QR-Code mit extremem Refresh-Intervall | Streaming-Abbruch in `readResponseWithinLimit`; harte Byte-Grenzen (`1–16 MiB`); Timeouts (`15 s` / `30 s`); Refresh-Clamping (`5 s – 24 h`); Receipt-Deckel (max. 16 Abfragen / 64 Receipts / 4 MiB) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Bewegungsprofil-Leckage aus lokalem Origin-Store (Privacy)** | Snapshot eines Browser-Profils verrät alle besuchten Ladebetreiber und interne Endpunkte | OpenSSH-analog gehashter Origin-Store (`HMAC-SHA-256` + 32-Byte-CSPRNG-Salt pro Eintrag), zeitkonstanter Vergleich, Anti-Hostname-Smuggling (`trustLabelForOrigin`), Idle-Expiry | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **TOCTOU / Cached-Green-Flag-Manipulation & Equivocation** | Veraltete oder zurückgerollte Schlüssel/Stationsnachweise bleiben fälschlich „grün“ | Kein Speichern von Vertrauensurteilen; jeder Abruf liest transaktional neu ein (inkl. Re-Check nach I/O); Content-Hash-Verifikation in `SessionEvidenceStore`/`TrustStore`; lokale Versionshistorie (`POIObservedHistoryStore`) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) |
| **DOM-Kontamination metrologischer Core-Daten** | UI-Knoten am `IChargingSession`-Objekt brechen WELMEC-7.2-Trennung oder Serialisierung | Externe Zuordnung über `WeakMap` (`SessionElementRegistry`), verifiziert durch `"GUI" in session === false` | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) |

### 3.3 Bewusste Scope-Grenzen (Was `ChargyGUI.TS` ausdrücklich NICHT löst)
- **Mathematische Messwert-Signaturprüfung:** Erfolgt ausschließlich in `@open-charging-cloud/chargy-core` (Schicht 1); `ChargyGUI.TS` zeigt das unveränderte Prüfergebnis an.
- **Host-Plattform-Härtung (Schicht 3):** Content-Security-Policy (CSP), Electron-`contextIsolation`/IPC-Bridge-Policies, Cordova-WebView-Berechtigungen und OS-Sandboxing liegen in der Verantwortung der jeweiligen Plattform-Shell (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`).
- **Kompromittierte lokale Laufzeitumgebung:** Angreifer mit vollem Schreibzugriff auf Browser-Prozess, Browser-Erweiterungen oder OS liegen außerhalb des Schutzbereichs einer clientseitigen JavaScript-Bibliothek.

---

## 4. Normative Konformitätsmatrizen (EU MID, EU CRA & EU NIS2)

### 4.1 EU MID (2014/32/EU), MessEG/MessEV, WELMEC 7.2 (Risikoklasse C) & PTB-A 50.7

| WELMEC-7.2- / PTB-Anforderung | Technische Umsetzung in `ChargyGUI.TS` | Nachweis / Verifikation |
|---|---|---|
| **P1 — Software-Identifikation** | Eindeutige Paketversion ([`package.json`](../package.json)), deterministische SHA-256-/SHA-512-Prüfsummen über alle 247 veröffentlichten Dateien & das gepackte `.tgz`-Tarball (`artifacts/SHA512SUMS.txt`, `artifacts/build-manifest.json`) | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), Abschnitt 7 & 8 |
| **P2 / PTB-A 50.7 Abschn. 3.1.1.3 B — Unverfälschte Anzeige** | Direkte, 1:1-datengetriebene Darstellung von Klartext-Feldern, Hex-Slices, Hash, Public Key, erwarteter Signatur und Prüfergebnis (`valid`/`invalid`) aus `IMeasurementDetailModel` ohne HTML-Interpretation; vollständiger Reset & Verwerfen überholter paralleler Renders | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) |
| **P3 / P4 — Schutz gegen unzulässige Beeinflussung & Spoofing** | 0 XSS-/Code-Injection-Sinks in `src/` & `dist/`; URL-Schema-Allowlist (`createSafeExternalLink`); strikte 3-Zustands-Trennung (`valid` / `warning` / `invalid`) in historischen Prüfansichten; kein gecachtes „Green Flag“ | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) |
| **Extension S — Softwaretrennung** | Dreistufige Trennung (Core vs. GUI vs. Shell) sowie interne Klassifizierung Schicht A / B / C; `SessionElementRegistry` (`WeakMap`) verhindert DOM-Felder an `ChargyCore`-Objekten; Byte-für-Byte-geprüfter Core-Asset-Sync (`dist/core/*`) | Abschnitt 2, [`src/sessionUIState.ts`](../src/sessionUIState.ts), [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Extension I — Langzeitarchivierung (Schicht C)** | Original-Evidenz wird im IndexedDB-Archiv (`SessionEvidenceStore` v2) unverändert aufbewahrt und bei jedem Öffnen, Exportieren oder Anzeigen gegen ihren SHA-256-Content-Digest neu geprüft; beschädigte Einträge werden isoliert markiert | [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) |

### 4.2 EU CRA (Verordnung (EU) 2024/2847 — Produkt-Cybersicherheit & Anhang VII)

> **Rollenabgrenzung (Art. 13 vs. Art. 24 EU CRA):** Als unter `AGPL-3.0-only` veröffentlichte Open-Source-Bibliothek unterstützt `ChargyGUI.TS` sowohl kommerzielle Hersteller, die die Bibliothek in ein Produkt mit digitalen Elementen (z. B. Desktop-/Mobile-Transparenzsoftware) integrieren (**Art. 13**), als auch Anforderungen an Open-Source-Software-Stewards (**Art. 24**). Die folgende Tabelle deckt **Anhang I Teil I & II** sowie die technische Dokumentation nach **Anhang VII** ab:

| EU-CRA-Anforderung | Technische Umsetzung in `ChargyGUI.TS` | Nachweis / Verifikation |
|---|---|---|
| **Anhang I Teil I (1) — Security-by-Design, keine bekannten ausnutzbaren Schwachstellen** | Minimaler Produktions-Abhängigkeitsbaum (`@open-charging-cloud/chargy-core`, `@open-charging-cloud/wwcp-poi`, auditiertes `@noble/hashes`); lockfile-gepinnte Installation; keine Legacy-Template-Engines oder unsicheren HTML-Sanitizer; 0 Vulnerabilities in `npm audit` | `npm audit --omit=dev --audit-level=high` in CI (`supply-chain-audit`); [`package-lock.json`](../package-lock.json) |
| **Anhang I Teil I (2)(a)/(b) — Sichere Standardkonfiguration** | Standardmäßig nur `https:`/`wss:` erlaubt (`ITransportAllowances` leer/strikt); `credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, `referrerPolicy: "no-referrer"`; keine impliziten Netzwerkzugriffe beim Import/Preview; keine voreingestellten Witness-Vertrauenslisten (`witnesses: []`) | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Anhang I Teil I (2)(e)/(f) — Integrität & Vertraulichkeit (Privacy-by-Design)** | OpenSSH-analog gehashter Origin-Store (`HMAC-SHA-256` + 32-Byte-CSPRNG-Salt, zeitkonstanter Vergleich, Anti-Hostname-Smuggling); SHA-256-Integritätsbindung in `TrustStore`, `SessionEvidenceStore` und `POIObservedHistoryStore`; keine gecachten Autorisierungs-Flags | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) |
| **Anhang I Teil I (2)(g)/(i) — Verfügbarkeit & DoS-Härtung** | Streaming-Payload-Abbruch via `readResponseWithinLimit`; harte UTF-8-Byte-Grenzen (`1–16 MiB`); feste Request-/Gesamt-Timeouts (`15 s` / `30 s`); Refresh-Clamping (`5 s – 86.400 s`); Receipt-Begrenzung | [`src/poiTransport.ts`](../src/poiTransport.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts), [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) |
| **Anhang I Teil I (2)(j) — Minimierung der Angriffsfläche** | 0 unsichere HTML-/Code-Injektions-Sinks in `src/*.ts` **und** `dist/*.js`; URL-Schema-Allowlisting; EVSE-ID-Pfad-Traversal-Schutz; SSRF-Filter (inkl. IPv4-in-IPv6); ESLint `strictTypeChecked` (`--max-warnings=0`) & TS 6; Commit-SHA-gepinnte GitHub Actions mit `permissions: { contents: read }` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`eslint.config.js`](../eslint.config.js), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |
| **Anhang I Teil II (1) — Maschinenlesbare & validierte SBOM** | Deterministische Erzeugung von **CycloneDX 1.6** (`sbom.cdx.json`) **und** **SPDX 2.3** (`sbom.spdx.json`) inkl. PURLs, Lizenzen, Abhängigkeitsgraph und SHA-512-Hashes sowie 100 % Offline-Schema-Validierung gegen SHA-256-gepinnte offizielle Schemas (`schemas/`) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs), CI-Job `supply-chain-audit` |
| **Anhang I Teil II (2)/(5) & Art. 14 — Schwachstellenbehandlung & Meldefähigkeit** | Vertrauliche Meldung über GitHub Private Vulnerability Reporting sowie PGP (`0xC6CBE6A4`); klare Support-Versionstabelle (`0.4.x`). Unterstützt kommerzielle Integratoren bei der **24h-Frühwarnung / 72h-Meldung** nach Art. 14 CRA gegenüber ENISA/CSIRT | [`SECURITY.md`](../SECURITY.md), [`CHANGELOG.md`](../CHANGELOG.md) |
| **Anhang I Teil II (8) & Anhang VII — Technische Dokumentation & Reproduzierbarkeit** | Zweckbestimmung, Architektur (Abschnitt 2), Threat Model (Abschnitt 3), Traceability Matrix (Abschnitt 5), Krypto-Inventar (Abschnitt 6), Zwei-Pass-Reproducible-Builds sowie automatisierter **Cross-OS-Byte-Vergleich (Linux vs. Windows vs. macOS)** über publizierte Dateien, unkomprimiertes `.tar` und `.tgz`-Archive | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |

### 4.3 EU NIS2 (Richtlinie (EU) 2022/2555 & BSIG) — Lieferketten-Nachweise für Betreiber (CPOs / Stadtwerke / eMSPs)

Ladeinfrastrukturbetreiber (CPOs), Stadtwerke und Energieversorger fallen im Sektor **Energie (Anhang I Sektor 1 Elektrizität)** unter die Risikomanagement- und Meldepflichten der **EU NIS2**. Obwohl NIS2 **keine Produktzertifizierung durch eine Benannte Stelle** vorsieht, müssen Betreiber im Rahmen von BSI-Prüfungen die Sicherheit ihrer Software-Lieferkette und der an Endkunden ausgelieferten Prüf-/Transparenzsoftware nachweisen. `ChargyGUI.TS` stellt hierfür folgende prüffähige Nachweise bereit:

| NIS2-Artikel (RL 2022/2555) | Anforderung an den Betreiber (CPO / eMSP) | Konkreter Nachweis durch `ChargyGUI.TS` |
|---|---|---|
| **Art. 21 Abs. 2 lit. d — Sicherheit der Lieferkette** | Nachvollziehbarkeit von Komponenten, Drittbibliotheken, Build-Integrität und CI-Härtung bei Zulieferern | Deterministische & **offline schema-validierte CycloneDX-1.6- & SPDX-2.3-SBOMs**, lockfile-gepinnte Abhängigkeiten (`package-lock.json`), Cross-OS byte-identische Builds über Linux, Windows und macOS (`SHA512SUMS.txt`, `TARBALL-SHA512SUMS.txt`, `.tgz`), Packed-Consumer-Verifikation (`npm run test:consumer`), Commit-SHA-gepinnte GitHub Actions mit `permissions: { contents: read }`, täglicher/CI-geprüfter `npm audit` |
| **Art. 21 Abs. 2 lit. e — Sicherheit bei Erwerb, Entwicklung & Wartung inkl. Schwachstellenmanagement** | Geordneter Prozess für Schwachstellenmeldungen, Patches und sichere Entwicklung | [`SECURITY.md`](../SECURITY.md) (Private Vulnerability Reporting + PGP `0xC6CBE6A4`), strikte statische Analyse (`tsc`, `eslint --max-warnings=0`), dokumentierte Änderungsklassifizierung & PTB-Freeze-Regeln (Abschnitt 8), lückenloses [`CHANGELOG.md`](../CHANGELOG.md) |
| **Art. 21 Abs. 2 lit. f — Bewertung der Wirksamkeit von Risikomanagementmaßnahmen** | Kontinuierliche, reproduzierbare technische Verifikation statt bloßer Papierkonzepte | Automatisierte CI-Prüfung über Ubuntu, Windows & macOS: 20 Vitest-Suites (208 Tests inkl. XSS-/SSRF-/Concurrency-/Integritäts-Audit auf `src/` & `dist/`), **34 erzwungene Per-File-Branch-Coverage-Gates** (`npm run test:coverage`), strikter Packed-Consumer-Test (`npm run test:consumer`), Headless-Chromium-Migrationstest gegen kompiliertes `dist/`, täglicher Nightly-Lauf mit Floating-Dependency-Check & Audit-Report |
| **Art. 21 Abs. 2 lit. h — Konzepte und Verfahren für Kryptografie und Verschlüsselung** | Transparenz über eingesetzte kryptografische Verfahren, Transportverschlüsselung und Post-Quantum-Readiness | Vollständiges Kryptografie-Inventar (Abschnitt 6): erzwungenes `https:`/`wss:` per Default, `HMAC-SHA-256` mit 256-Bit-CSPRNG-Salt im TOFU-Store, `SHA-256`-Content-Integrität; delegierte Verifikation an `@open-charging-cloud/chargy-core` (inkl. FIPS-204-ML-DSA-Migrationspfad) und `@open-charging-cloud/wwcp-poi` |
| **Art. 23 — Berichtspflichten bei Sicherheitsvorfällen (24h / 72h / 1 Monat)** | Betreiber müssen erhebliche Vorfälle fristgerecht an das BSI melden können | Vertrauliche Erstkoordination über [`SECURITY.md`](../SECURITY.md) und GitHub Security Advisories mit eindeutigen betroffenen Versionsbereichen (derzeit `< 0.8.0`, siehe [`SECURITY.md`](../SECURITY.md)), sodass integrierende Betreiber ihre Betroffenheitsanalyse innerhalb der 24h-/72h-Frist durchführen können |

---

## 5. Traceability Matrix (Anforderung / Modul → Code → Positive & Negative Tests)

### 5.1 Funktionsbereiche (Präsentation, Transport, Trust & POI)

| Bereich / Funktion | Schicht | Quelldatei(en) & zentrale Symbole | Positive Testfälle (erwartetes Verhalten) | Negative & Randfall-Testfälle (Angriff / Ablehnung) |
|---|---|---|---|---|
| **Eichrechtlicher Messwert-Detail-Renderer** | A | [`src/measurementDetailsRenderer.ts`](../src/measurementDetailsRenderer.ts) (`renderMeasurementDetails`, `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (Felder, Hex-Visualisierung, OCMF, `preformatted`, `text`, `leadingFour`/`derXY`/`plain`-Public-Key, `rs`/`derRS`/`plain`-Signatur, `data-state`-Badge, PKI-Callback, Header-Restore, async `renderMeasurementValueDetails`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (XSS-Neutralisierung in Status-Items/Signer-Namen, sichere Single-Pass-Substitution gegen `$&`/`{cryptoAlgorithm}`, Verwerfen überholter paralleler Renders & Rejections, fehlende Methode, zurückgegebener `Error`) |
| **XSS-freie DOM-Helfer & Pretty-JSON** | A | [`src/domHelpers.ts`](../src/domHelpers.ts) (`escapeHTML`, `createDiv`, `createDiv2`, `setIconContent`, `setLocalizedContent`, `createSafeExternalLink`, `renderPrettyJSON`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Encoding, Textknoten, `https://`-Links mit `rel="noopener noreferrer"`, erlaubtes `span.important`, dekoratives `aria-hidden`-Icon) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts), [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (XSS in JSON-Keys/Values/Label-Resolver, Ablehnung von `javascript:`- und `data:`-URLs als Textknoten, Neutralisierung injizierter `<img>`/`<b>`/`<script>`-Tags) |
| **WELMEC-7.2-Sitzungstrennung (`WeakMap`)** | A | [`src/sessionUIState.ts`](../src/sessionUIState.ts) (`SessionElementRegistry`) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (`set`/`get`/`delete` verknüpft DOM-Element extern) | [`tests/measurementDetailsRenderer.test.ts`](../tests/measurementDetailsRenderer.test.ts) (prüft explizit `"GUI" in session === false` — Core-Objekt bleibt unverändert) |
| **Visuelle Sicherheits-Fingerprints** | B | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts), [`src/securityFingerprintView.ts`](../src/securityFingerprintView.ts) (`fingerprintBytes`, `drunkenBishop`, `renderSecurityFingerprint`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (deterministisches 17×9-Raster `drunken-bishop-v1`, Schrittsumme = `bytes.length * 4`, SVG-`<rect>`-Rendering & Attribute) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Ablehnung leerer Strings, Nicht-Hex-Zeichen und Eingaben > 64 Bytes) |
| **EVSE-ID- & POI-URL-Validierung** | B | [`src/poiURLs.ts`](../src/poiURLs.ts) (`stationEVSEId`, `stationProofURL`, `stationPriceStatementsURL`) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Trimming, kanonischer Aufbau von `/EVSEs/<id>/proof` und `/priceStatements` unter Entfernen von Query/Fragment) | [`tests/sharedComponents.test.ts`](../tests/sharedComponents.test.ts) (Ablehnung von Path-Traversal `../escape` und Whitespace in EVSE-IDs) |
| **POI-Transport & Streaming-Limit** | B | [`src/poiTransport.ts`](../src/poiTransport.ts) (`getDefaultPOIFetch`, `setDefaultPOIFetch`, `readResponseWithinLimit`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (Override & Restore der Fetch-Brücke, gültige Antwort innerhalb des Byte-Limits) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts) (harter Abbruch bei Überschreitung von `maxPayloadBytes`) |
| **LiveLink-SSRF-Schutz & gehashter TOFU-Origin-Store** | B | [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts) (`upsertTrustedOrigin`, `matchesTrustedOrigin`, `isLoopbackHost`, `isPrivateNetworkHost`, `transportProtocolProblem`, `pollTargetProblem`, `sanitizeTrustLabel`, `trustLabelForOrigin`, `parseTrustedOriginsStore`, `pruneExpiredTrustedOrigins`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (HMAC-SHA-256 Matching, individuelle Random-Salts, kein Klartext-Origin im JSON, HTTPS/WSS zulässig, Loopback im Dev-Modus, Idle-Expiry-Pruning) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Ablehnung von `http:`, `javascript:`, `file:`, Loopback, RFC 1918, Link-Local, IPv4-mapped IPv6, `__proto__`/`toString`/unbekannten Algorithmen, defektem Base64, Hostname-Smuggling, Steuer-/Bidi-Zeichen, korruptem Store-JSON) |
| **Browser-Dateityp-Erkennung, SVG-Normalisierung & Live-Input-Vorfilter** | B / C | [`src/browserFiles.ts`](../src/browserFiles.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/sessionPOIData.ts`](../src/sessionPOIData.ts) (`browserFileTypeFromName`, `browserFileTypeFromNameOrData`, `browserFileNameFromNameAndType`, `normalizeDroppedSVGImageData`, `originalLiveInput`, `hasSessionPOIContext`, `readSessionPOIEvidence`, `evidenceForSession`, `replaceSessionPOIEvidence`, `exportSessionPOIEvidence`, `sessionEVSEId`, `liveEVSEId`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (alle Bild-MIME-Typen, XML-/SVG-Normalisierung, POI-Evidenz-Parse/Zuordnung/Replace/Export-Roundtrip, konsistente EVSE-IDs) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (Binär-PNG im Live-Input wirft nicht, fehlerhafte/konkurrierende/EVSE-fremde POI-Evidenz abgelehnt, ungültiger Export abgelehnt, widersprüchliche EVSE-IDs werfen Fehler) |
| **Gebündelte Public-Keys (JSONL), Evidenz-Archiv & Migration** | B / C | [`src/trustedPublicKeys.ts`](../src/trustedPublicKeys.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (`parseTrustedPublicKeysJSONL`, `sessionEvidenceId`, `readStoredSessionEvidence`, `SessionEvidenceStore`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (gültige COSE-Ed25519-JSONL-Schlüssel, gültige leere JSONL, gültiger SHA-256-Evidenz-Datensatz), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (IndexedDB v1→v2 Migration, Cursor-Pagination `listPage()`, Re-Verifikation via `get()`, Löschung auf kompiliertem `dist/`) | [`tests/poiIntegration.test.ts`](../tests/poiIntegration.test.ts), [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts), [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) (Ablehnung von UTF-8-BOM, doppelten Key-IDs, ungültigem JSONL mit Zeilennummer, manipulierten Archivierungs-Dokumenten via Digest-Mismatch, Multibyte-UTF-8 `policySnapshot` > 2 MiB, beschädigtem v1-Record in IndexedDB) |
| **Trust-Anchors, Roaming-Netzwerke, POI-Loader & Verifikations-Views** | B / C | [`src/roamingNetworks.ts`](../src/roamingNetworks.ts), [`src/anchorKeyTrust.ts`](../src/anchorKeyTrust.ts), [`src/trustAnchorPreview.ts`](../src/trustAnchorPreview.ts), [`src/trustAnchorData.ts`](../src/trustAnchorData.ts), [`src/stationProofData.ts`](../src/stationProofData.ts), [`src/sessionPriceData.ts`](../src/sessionPriceData.ts), [`src/pricePublicationData.ts`](../src/pricePublicationData.ts), [`src/sessionMeterKeyView.ts`](../src/sessionMeterKeyView.ts), [`src/meterKeyProvenance.ts`](../src/meterKeyProvenance.ts), [`src/poiConsistencyView.ts`](../src/poiConsistencyView.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts) | [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts) (Policy-gebundene Schlüsselzustände, Anzeigenamen-Fallback, QR-/JSON-/URL-Anchor-Parsing & Vorschau-Rendering, Mirror-Fallback bei HTTPS-StationProof- & SessionPrice-Loadern, alle Zählerschlüssel- & Konsistenzzustände, jede Messschlüssel-Quelle & jeder Zertifikats-Vertrauenszustand, `MemoryPOIObservedHistory`, `MemoryWitnessPolicy`) | [`tests/layerBCModules.test.ts`](../tests/layerBCModules.test.ts) (Isolation unverifizierter Roaming-Netzwerke, abgelaufene/gelöschte/unbekannte Schlüssel, ungültige Anchors, Transport-Policy- & HTTP-Fehler-Blockierung, Witness-Query-Grenzen & 1-MiB-Policy-Limit, ObservedHistory-Scope-/Generations-Mismatch & Abort) |
| **Historisches Sitzungs-Panel (3-Zustands-Anzeige)** | C | [`src/historicalSessionPanel.ts`](../src/historicalSessionPanel.ts) (`HistoricalSessionPanel`) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (vollständig verifizierte Sitzung mit `bindings`/Fingerprint-SVG über `ownerDocument`, `valid`-Zustand, Checkpoint- & Witness-Anzeige) | [`tests/historicalSessionPanel.test.ts`](../tests/historicalSessionPanel.test.ts) (`invalid-signature`, `unsupported`, `identity-conflict` & `record-conflict` mit ungültiger Signatur, fehlende Inklusion) |
| **CTR-EV-Verifikations-Views & Dual-Custody-Merge-UI** | C | [`src/evLocalization.ts`](../src/evLocalization.ts), [`src/evVerificationViews.ts`](../src/evVerificationViews.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) (`EVSessionPanel`, `renderDualCTRMergeView`, `resolveEVLabel`, `resolveI18NString`) | [`tests/evSessionPanel.test.ts`](../tests/evSessionPanel.test.ts) (vollständiges EV-Sitzungspanel mit Messreihen, Uhrensprüngen, Bestätigungen, Energieabgleich, CP-Ereignissen, konsistentem Dual-CTR-Merge, EN/DE-Lokalisierung, Leerzustand bei reinen Stations-CTRs) | [`tests/evSessionPanel.test.ts`](../tests/evSessionPanel.test.ts) (unbewiesene vs. bewiesene unterschlagene Fahrzeug-Ablehnung, `DUAL_CTR_STATION_READING_CONFLICT`, `DUAL_CTR_CONFIRMATION_CONFLICT`, XSS-Neutralisierung von `<script>`/`<img>` in Bestätigungs-IDs & Beschreibungen) |
| **PTB-DCC-v3.4.0- & Bericht-v5/v6-Prüfansichten** | C | [`src/dccVerificationView.ts`](../src/dccVerificationView.ts), [`src/measurementTrace.ts`](../src/measurementTrace.ts), [`src/verificationReviewView.ts`](../src/verificationReviewView.ts), [`src/evSessionPanel.ts`](../src/evSessionPanel.ts) (`renderDCCVerificationView`, `renderReportDCCVerification`) | [`tests/dccVerification.test.ts`](../tests/dccVerification.test.ts), [`tests/reportCompatibility.test.ts`](../tests/reportCompatibility.test.ts) (archivierter v5- und aktueller v6-Bericht JSON/mCBOR-Roundtrip, die fünf getrennten Antworten je Schein (`binding`, `schema`, `signature` einschließlich `notCheckable`, `signer`, `contentBasis`), nicht authentisierte Inhalte vor den Angaben gekennzeichnet, auf die sie sich beziehen, die vom Datensatz genannten Scheine (`declaredMeters`) getrennt von den Prüfergebnissen aufgeführt, ohne Laborschlüssel geprüfte Scheine als `not-evaluated` und nicht authentisiert angezeigt, `dccTrustSha256` mit Algorithmus-Präfix im Wert, Hybrid-ML-DSA+klassisch / PQC / klassisch / unsigniert, DCC-gestützte GUM-Bilanz, V2G-Bias, 4-Leiter-HPC-Steckerprüfung, Messwertnachweis-Link auf `/dccVerification/balances/<direction>`, synchronisiertes `dist/core/i18n.json` für alle 22 `DCC_*`-Codes, jeder Befund mit sichtbarem Code und Erläuterung über das `localize` des Hosts aus Cores `i18n.json`, Chromium-Darstellung mit echten `toggle`-Ereignissen in [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts), angegebene, aber ungeprüfte Scheine im EV-Panel (Stations- und Fahrzeugzähler, über Cores `collectSessionDeclaredDCCs`) und in der Berichtsansicht für Berichte bis v5 als ungeprüft benannt) | [`tests/dccVerification.test.ts`](../tests/dccVerification.test.ts) (nicht vertrauenswürdige Unterzeichner, unterschätzte Unsicherheit, Betriebsbereichsverletzungen, erhöhter Steckerwiderstand mit Wärme/Verlust, leerer Fallback für v1–v4, `RangeError` bei ungültigem Sitzungsindex, XSS-Neutralisierung von `<script>`/`<img>`/`<b>` in Zertifikats-IDs, Labornamen & Modellen sowie eines Labornamens mit `<img onerror>` in Chromium; eine angegebene Bezugsquelle bleibt Text und wird nie zum Link; fehlerhafte angegebene Digests erscheinen wie angegeben und werden nie in einen gültig wirkenden umgeformt) |
| **Abgelehnte oder beschädigte gespeicherte Einträge** | C | [`src/trustStore.ts`](../src/trustStore.ts), [`src/rejectedEntryView.ts`](../src/rejectedEntryView.ts), [`src/trustManagement.ts`](../src/trustManagement.ts), [`src/stationProofPanel.ts`](../src/stationProofPanel.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts) (`listTrustSnapshot`, `stationProofSnapshot`, `renderRejectedEntry`, `storedText`, `discard`), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts) (`snapshot`, `reset`) | [`tests/trustStore.browser.ts`](../tests/trustStore.browser.ts) (Datenbankeinträge, die die veröffentlichte GUI 0.9.0 in Chromium geschrieben hat; der brauchbare Anker und Nachweis funktionieren neben den abgelehnten weiter), [`tests/poiObservedHistory.browser.ts`](../tests/poiObservedHistory.browser.ts) (eine beschädigte Versionshistorie neben einer intakten; Zurücksetzen allein über die gespeicherte ID) | [`tests/trustStore.browser.ts`](../tests/trustStore.browser.ts) (Anker mit Benutzerangaben, einem Host außerhalb von ASCII oder einer mehrdeutigen IPv4-Adresse autorisieren nichts, auch nicht mit einem früher vertrauten Schlüssel; Lesen ändert keinen gespeicherten Eintrag; eine abgelehnte Zeugenrichtlinie ist ein Fehler, nie eine leere Richtlinie), [`tests/poiObservedHistory.browser.ts`](../tests/poiObservedHistory.browser.ts) (eine beschädigte Historie ist ein Fehler, nie eine leere; der erste Klick warnt nur; die intakte Historie erkennt einen Rollback weiterhin) |
| **Fehler und Hinweise von Core** | C | [`src/sessionNotices.ts`](../src/sessionNotices.ts) (`sessionNotices`, `renderSessionNotices`) | [`tests/sessionNotices.test.ts`](../tests/sessionNotices.test.ts) (im Test signierte und vom installierten Core geprüfte Datensätze: jede Sitzung einer OCMF-Datei mit eigenen Messwerten und eigenem Ergebnis, unlesbare Datensätze, veraltete Kryptografie und nicht beendete Transaktionen als Hinweis neben einem gültigen Ergebnis) | [`tests/sessionNotices.test.ts`](../tests/sessionNotices.test.ts) (geänderter Wert, geänderte Zeit und Einheit nennen den Grund; höchstens 50 Hinweise; fremder Text bleibt Text) |

### 5.2 Querschnitts-, Sicherheits- & WELMEC-/CRA-/NIS2-Anforderungen

| Anforderung | Normbezug | Quelldatei(en) | Automatisierte Verifikation |
|---|---|---|---|
| **Null HTML-/Script-Injektions-Sinks (`src/` & `dist/`) & Core-Asset-Treue** | WELMEC 7.2, PTB-A 50.7, EU CRA Anh. I Teil I (2)(j) | Gesamtes Verzeichnis `src/*.ts`, kompiliertes `dist/*.js` & `dist/core/*` | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (prüft `src/*.ts` **und** `dist/*.js` auf 11 verbotene Sinks inkl. `innerHTML`, `DOMParser`, `setHTMLUnsafe`, `createContextualFragment`, `srcdoc`, `eval`, String-`setTimeout`; Byte-Vergleich von `dist/core/*` gegen `@open-charging-cloud/chargy-core`) |
| **Kein Netzwerkzugriff außerhalb der Transportbrücke (`src/` & `dist/`)** | EU CRA Anh. I Teil I (2)(d)/(e), EU NIS2 Art. 21(2)(d) | Alle `src/*.ts` und kompilierten `dist/*.js` außer [`src/poiTransport.ts`](../src/poiTransport.ts) | [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) (schlägt fehl bei `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `RTCPeerConnection`, `importScripts` oder dynamischem `import()` in jedem anderen Modul und prüft, dass die Regel den einen `fetch` der Brücke erkennt) |
| **Strikte statische Typ-, Lint- & Packed-Consumer-Prüfung** | EU CRA Anh. I Teil I (1)/(2)(j), EU NIS2 Art. 21(2)(e)/(f) | [`tsconfig.json`](../tsconfig.json), [`tsconfig.build.json`](../tsconfig.build.json), [`eslint.config.js`](../eslint.config.js), [`scripts/test-packed-consumer.mjs`](../scripts/test-packed-consumer.mjs) | `npm run typecheck` (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`), `npm run lint` (`strictTypeChecked`, `--max-warnings=0`) & `npm run test:consumer` (striktes `NodeNext`, `skipLibCheck: false`, alle Paket-Exports inkl. CTR-EV & eingebettetes `sourcesContent` aus dem gepackten `.tgz` geprüft) |
| **Erzwungene Per-File-Branch-Coverage-Gates (34 Module)** | WELMEC 7.2, EU CRA Anh. I Teil I (1), EU NIS2 Art. 21(2)(f) | [`vitest.config.ts`](../vitest.config.ts) | `npm run test:coverage` (`@vitest/coverage-v8` erzwingt 34 dateispezifische Branch-Schwellwerte über alle 3 Schicht-A-Module, alle 8 Schicht-B-Module und 23 Schicht-C-/CTR-EV-/DCC-Module im CI-Job `supply-chain-audit`) |
| **Cross-OS reproduzierbare Build-Artefakte & Prüfsummen** | WELMEC 7.2 (Software-Identifikation), EU CRA Anh. I Teil II (8), EU NIS2 Art. 21(2)(d) | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs), [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs), [`scripts/sync-core-assets.mjs`](../scripts/sync-core-assets.mjs) | `npm run verify:reproducible` + `sha256sum -c` / `sha512sum -c` (`SHA*SUMS.txt` & `TARBALL-SHA*SUMS.txt`) + automatisierter Cross-OS-Vergleich (`reproducible-build-matrix` & `reproducible-build-compare` über Linux, Windows und macOS in CI) |
| **Deterministische & schema-validierte SBOM (CycloneDX 1.6 & SPDX 2.3)** | EU CRA Anh. I Teil II (1), EU NIS2 Art. 21(2)(d) | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs), [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | `SOURCE_DATE_EPOCH=... npm run sbom`, Byte-Vergleich (`cmp -s`) & `npm run sbom:validate` gegen SHA-256-gepinnte Offline-Schemas (`schemas/`) im CI-Job `supply-chain-audit` |

---

### 5.3 Regressionstests am gepackten GUI-Paket (21. Dezember 2026)

Der Pakettest kompiliert [21 öffentliche Typen](../scripts/consumer-contracts.mts) in beiden Zuweisungsrichtungen gegen ChargyCore und WWCP/POI. Die Prüfungen laufen mit TypeScript 6 und 7 bei aktivierten Optionen `strict`, `exactOptionalPropertyTypes` und `noUncheckedIndexedAccess` sowie deaktiviertem `skipLibCheck`. Die Live-Ansicht übernimmt den Abschluss ausschließlich aus der Vollständigkeitsprüfung von Core.

| Prüfkonfiguration | Nachweis und Grenzen |
|---|---|
| GUI 0.10.0, Core 0.28.0 und POI 0.10.0 aus dem Lockfile, @noble/hashes 2.5.1 | `npm run test:consumer -- --browser` prüft das entpackte Paket in Node und Chromium. Die Fälle umfassen fehlende Prüfdimensionen, Diagnoseausgaben als Text sowie zu kurze und zu lange Merkle-Pfade. Der Pakettest verlangt die Berichts-, DCC- und Langzeit-APIs unter TypeScript 6 und 7. |
| Core [dc8c3e35](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/dc8c3e35b36c7d5b8c2dbaef8a5ae1094ede1300/documentation/SoftwareAudit.md) und POI [b0bfe250](https://github.com/OpenChargingCloud/WWCP_POI.TS/blob/b0bfe250067e4296357b6f95c11db54f6e215929/docs/audit/requirements.md) | Die Links führen zum externen Softwareaudit und Anforderungskatalog. Die folgenden Tests belegen die GUI-Abdeckung. Beide Commits entsprechen den Release-Tags der npm-Pakete (`@open-charging-cloud/chargy-core@0.28.0`, `@open-charging-cloud/wwcp-poi@0.10.0`). Saubere Builds beider Tags ergeben die npm-Tarballs bytegleich (Core SHA-1 `3a07bcf7…`, 2.070.733 Bytes; POI SHA-1 `c33c09a3…`, 1.487.914 Bytes). |
| npm-Pakete und Quellbuilds mit denselben Testvektoren | Die [gemeinsamen Fälle](../scripts/test-release-cases.mjs) prüfen in beiden Laufzeiten doppelte JSON-Namen einschließlich Escape-Sequenzen, ungültige Merkle-Pfade, ein fremdes Checkpoint-Netz bei passender Preiswurzel, ungültige Tarifgrenzen sowie gemischte oder abgeschnittene OCPI/OCMF-Gruppen. Die deutsche und englische Ansicht zeigen die ursprünglichen Fehlercodes. Der Checkpoint-Fall prüft die Netzzugehörigkeit isoliert. Er authentifiziert den geänderten Checkpoint nicht. |
| Node mit festgelegten Commits | Die [signierten Vektoren](../scripts/test-poi-vectors.mjs) prüfen Composite-Schlüssel, Widerruf, Quelltrennung, Preis- und Checkpoint-Richtlinien, Berichte v1–v4 und v6 (v6 mit PTB-DCC-Vertrauen, Zählern und Bilanz, und ohne Laborschlüssel als nicht authentisiert), Entscheidungsreferenzen, mCBOR, VEP-Manipulationen, Zeitquorum und Erneuerung. Der Browser prüft ebenfalls einen VEP-Replay. Ein Replay allein belegt keine historische Berechtigung. |

Der signierte CTR-EV-Testfall ergibt eine Differenz von 0,1 kWh. Die Station gibt für die Messunsicherheit keinen signierten Nachweis. Die Verlustschätzung ist ebenfalls unsigniert. Node und Chromium prüfen das Ergebnis `unknown`, das fehlende berechnete Residuum und die Hinweise zur Laderichtung.

Die [Langzeittests](../scripts/test-long-term.mjs) verwenden signierte Testdaten
mit den festgelegten Paketständen in Node und Chromium. Sie unterscheiden
fehlende Rollenbindungen, einen widerrufenen Schlüssel, einen unberechtigten
EV-Signierer und eine abgelehnte Gegensignatur. Bei identischem Replay bleibt
die erste Zeitrunde geschützt, wenn die obere Zeitgrenze der Folgerunde eine
Millisekunde vor dem Ablauf liegt. Genau bei Fristablauf meldet Core
`PROTECTION_GAP`. Ein späteres Quorum schließt diese Lücke nicht.
Die Archivprüfung trennt fehlende Commit-Abdeckung von fehlenden Checkpoints
für Preis- oder Statusdaten. Die reine Integritätsprüfung erteilt keine
Signierberechtigung. Die [DOM-Tests](../tests/longTermReview.test.ts) prüfen
beide Sprachen. Die Branch-Schwelle von 90 % gilt für `longTermView.ts`.
Separate Pakettests prüfen die Adapter außerhalb der Vitest-Coverage.

Nach der Erzeugung beider SBOMs vergleicht `npm run sbom:tree` die
[Abhängigkeitsgraphen](../scripts/verify-installed-tree.mjs) mit `npm ls --omit=dev --all`.
Die Inventare zum Lockfile enthalten 43 Komponenten ohne die GUI. Unter Windows x64
waren davon 33 mit 56 Abhängigkeitsbeziehungen installiert, einschließlich TypeScript
6.0.3 als optionalem Peer. Zehn optionale Binärpakete anderer Plattformen fehlten.
Dieser Nachweis gilt nur für den Build mit Lockfile.

### 5.4 Kompatibilität der Prüfberichte und Messwertnachweise

Die [Kompatibilitätstests](../tests/reportCompatibility.test.ts) vergleichen
sechs feste Berichtshashes und prüfen den erneuten Import von JSON und mCBOR
mit demselben Entscheidungsprotokoll. Ein abweichendes Protokoll wird in
beiden Formaten abgewiesen. Ein Einzelbericht belegt weder seine Herkunft
noch enthält er die Originaldateien für eine erneute Prüfung.

| Bericht | Testdatei | Erwarteter Nachweis |
|---|---|---|
| v1 | `ptb.json`, `ptb.mcbor` | Identischer Hash beider archivierter Formate. Keine abgeleitete Schlüsselquelle. |
| v2 | `historical.report.json` | Historische Schlüsselbindung pro signiertem OCMF-Dokument. Abweichende Zähler und doppelte Dokumenthashes werden abgewiesen. |
| v3 | `historical.embedded.report.json` | Schlüsselquellen und geprüfte Nachweise derselben Sitzung über Commit-IDs verknüpft. |
| v4 | `ev.report.json` | Richtungsbezogene Bilanz mit ursprünglicher Entscheidung. Seit 0.23.0 weist Core unsignierte Stationsunsicherheiten, Verlustschätzungen und Hilfszähler in einem ausgefüllten Referenzbudget ab. |
| v5 | `DCC/dc-overbilling-60kwh.v5.report.json` | PTB-DCC-v3.4.0-Vertrauensdigest (`policy.dccTrustSha256`), geprüfte Stations-/Fahrzeug-DCC-Zähler und DCC-gestützte GUM-Energiebilanz, verknüpft mit den Messwertnachweisen über `/sessions/0/dccVerification/balances/charge`. Von Core 0.26.0 erzeugt und als Archiv unverändert aufbewahrt; [`SOURCE.json`](../tests/fixtures/DCC/SOURCE.json) legt seinen Digest fest. |
| v6 | `DCC/dc-overbilling-60kwh.report.json` | Dasselbe Szenario mit Core 0.28.0: die fünf Antworten je Schein (`binding`, `schema`, `signature`, `signer`, `contentBasis`) und die angegebenen Scheine (`declaredMeters`). Die Eingaben sind unverändert aus ChargyCore.TS `v0.28.0` kopiert ([`SOURCE.json`](../tests/fixtures/DCC/SOURCE.json)); [`tests/fixtureProvenance.test.ts`](../tests/fixtureProvenance.test.ts) erzeugt den Bericht daraus mit dem installierten Core neu und verlangt dieselben Bytes. |

Die [Messwertnachweise](../src/measurementTrace.ts) erhalten Berichtshash,
JSON-Pointer und einzelne Core-Entscheidungen. Die Stationsbilanz gilt für
Zähler und Richtung. Sie bescheinigt keinen einzelnen Messwert. Die Ansicht
lädt Details beim Aufklappen und trennt das Schlüsselvertrauen der Sitzung
vom Signaturergebnis.

`npm run test:coverage:combined` führt die V8-Abdeckung von 208 Node- und
18 Chromium-Tests zusammen. Zusätzlich zu den 34 Node-Schwellen gelten
Mindestwerte für die Zweigabdeckung von TrustStore (50 %), abgelehnten Einträgen (70 %), Versionshistorie (60 %), Live-POI (65 %),
Berichtsansicht (75 %), Messwertnachweisen (80 %) und der Evidenz-API
(90 %). Separate Pakettests
gehen nicht in die Messung ein. Das CI-Artefakt enthält
`combined-coverage/coverage-summary.json`.

Nach `npm run verify:reproducible` prüft `npm run test:installed` das Manifest
und SHA-512. Anschließend installiert npm das Paket außerhalb des Repos mit
deaktivierten Installationsskripten und strikter Peer-Auflösung. Der Test
prüft ESM-Importe, eine gemeinsame POI-Installation und die Typverträge mit
TypeScript 6 und 7. Die Registry kann andere zulässige Versionen auflösen
als das Lockfile des Builds.

Derselbe Job veröffentlicht unter `artifacts/consumer/` die Dateien
`sbom.cdx.json`, `sbom.spdx.json`, `installed-tree.json` und
`dependency-diff.json`. Beide Inventare müssen die Schemaprüfung bestehen
und dem installierten npm-Graphen entsprechen. Der Vergleich dokumentiert
SHA-512 des Tarballs, SHA-256 des Release-Lockfiles, Plattform, Architektur
und Node-Version. Er unterscheidet hinzugekommene und entfallene Pakete
und Kanten, fehlende optionale Pakete und parallele Versionen.
Abweichende Integritätshashes für dieselbe Paketidentität lassen die Prüfung
fehlschlagen. Siehe [Vergleichstests](../scripts/consumer-dependencies.test.mjs).

### 5.5 Softwareidentität, Signaturen und Zeitstempel

Seit ChargyCore 0.24.0 zeigt die [Berichtsansicht](../src/verificationReviewView.ts)
auch die Identität der prüfenden Anwendung, die Signaturen zu einem Paket und
seine Zeitstempel. Jedes Ergebnis entscheidet Core. Die GUI zeigt es nur an
und reicht Entscheidungen des Hosts weiter.

| Eigenschaft | Nachweis |
|---|---|
| Softwareidentität als Behauptung gekennzeichnet | [`tests/verificationEndorsements.test.ts`](../tests/verificationEndorsements.test.ts): Name, Version, Komponenten und ausgelieferte Dateien mit dem Hinweis, dass sie weder den Build noch seine Unversehrtheit belegen. |
| Behauptete und unabhängige Zeit getrennt | Derselbe Test: Die Erstellungszeit ist als behauptet gekennzeichnet. Ohne Zeitstempel sagt die Ansicht, dass kein unabhängiger Zeitnachweis vorliegt, mit Zeitstempel verweist sie auf die Langzeitprüfung. |
| Jede Signatur einzeln geprüft | Derselbe Test: `verified`, `roleMismatch`, `unknownSigner` und ungeprüft ohne lokale Schlüssel. Importierter Text wie `<img src=x>` bleibt Text. |
| Aussage folgt aus dem letzten Versuch | [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts) prüft, dass Fehler beim Abruf der Einstellungen oder bei der Nachrechnung alte Ergebnisse verwerfen. Nach abgeschlossener Nachrechnung ist auch bei Abweichungen `replayed` möglich. Sonst bleibt nur `acknowledged`. |
| Einwilligung und erneute Auswahl beim Prüfdienst | [Node](../tests/verificationService.test.ts) und [Chromium](../tests/verificationReview.browser.ts) prüfen, dass beide Aktionen während der Bearbeitung und nach Erfolg gesperrt bleiben. Host-Fehler, Abbruch und Zeitüberschreitung erlauben eine neue Entscheidung ohne automatischen Versand. |
| Fremde und kopierte Nachrechnungen abgewiesen | `tests/verificationEndorsements.test.ts`: Die Nachrechnung eines anderen Pakets oder eine Kopie kann nicht als `replayed` signiert werden. Einzelberichte sind nicht signierbar. |
| Nur Hashes verlassen das Gerät | Browser-Test: Der Host erhält die Zeitstempelanforderung und gibt ein Token zurück. Das Review hängt es strukturell an, `reviewLongTermArchive` authentisiert es. |
| Endorsements ändern die Prüfung nie | `withEndorsement` und `withTimestamp` liefern ein neues Review mit demselben Bericht und demselben VEP. Der VEPL-Export und -Import erhält Kette und Bericht. |
| Ein beantwortetes Paket bleibt offen | Derselbe Test: Ein Endorsement nach einer Zeitrunde wird angenommen, und die nächste Runde deckt es ab. |
| Ergebnis der Nachrechnung vollständig gezeigt | Derselbe Test: `reproduced`, `reportMatches`, `findingsMatch`, `policyMatches` mit Hash, `manifestSignature` und beide Berichts-Hashes aus Core 0.24.0 sowie die nachrechnende Implementierung und Anwendung. |
| Rolle `service` als Dritter benannt | Derselbe Test: „Prüfdienst, signiert für seinen Betreiber“ mit dem angegebenen Betreiber. |
| Die Anwendungsprüfung nennt das Release | [`tests/verificationService.test.ts`](../tests/verificationService.test.ts): das vom Unterzeichner zugeordnete Release mit Name, Version, Commit und Dateien, die Referenz mit ihrem Hash und der Hinweis, dass der Link allein nichts belegt. Cores `applicationBuildDigest` der Identität und des Releases zeigen bei einem bestätigten Paket denselben Wert. Endorsement, Vorschau und Dienstantwort nutzen ein Modul, [`applicationCheckView.ts`](../src/applicationCheckView.ts). |

Eine druckbare Fassung oder PDF/A-3 ist nicht Teil dieses Releases.

### 5.6 Signaturvorschau und Ablauf des Prüfdienstes

Eine Seite im Browser kann keinen Schlüssel halten, der ihren Betreiber
ausweist. Sie signiert deshalb nichts: Ein
[Prüfdienst](../src/verificationService.ts) rechnet das Paket mit einer eigenen
Implementierung nach und signiert ein Endorsement mit der Rolle `service`. Die
GUI liefert Hinweis, Prüfungen und Ergebnisansicht; Betreiber, Zweckformulierung,
Transport, hinterlegter Dienstschlüssel und Zeitdienste kommen vom Host.

| Eigenschaft | Nachweis |
|---|---|
| Die Vorschau ist das, was tatsächlich signiert wird | [`tests/verificationEndorsements.test.ts`](../tests/verificationEndorsements.test.ts): Die eingefrorene Nutzlast aus Cores `previewEvidenceEndorsement` wird mit der tatsächlich signierten Aussage verglichen, einschließlich Kontext; Vorschau und Signatur entstehen aus einer Eingabe. |
| Eine fehlende Nachrechnung wird gesagt, nicht verschwiegen | Derselbe Test und [`tests/verificationReview.browser.ts`](../tests/verificationReview.browser.ts): Ohne Nachrechnung sagen Vorschau und Signatur, dass keine stattfand; die Nachrechnung anderer Bytes oder eine Kopie wird abgewiesen. |
| Der Hinweis benennt, was das Gerät verlässt | [`tests/verificationService.test.ts`](../tests/verificationService.test.ts): die Original-Ladedatensätze, der Betreiber, der Zweck, die Speicherung ohne automatische Löschung, der Fingerabdruck und jede Originaldatei mit Hash, auf Deutsch und Englisch. |
| Es ist kein Einwilligungsdialog | Derselbe Test: Die zweite Schaltfläche behält das Paket hier, und die Ergebnisansicht kennzeichnet den Bericht dann als ohne Signatur des Dienstes. |
| Die Antwort wird nur gegen den hinterlegten Schlüssel geprüft | Derselbe Test: `verified` für den hinterlegten Schlüssel, `unknownSigner` für einen anderen, `missing` ohne `service`-Endorsement. Schlüssel werden nie der Antwort entnommen. |
| Eine ausgetauschte oder verkürzte Kette wird abgewiesen | Derselbe Test: Eine Kette um andere Bytes wird nicht übernommen, und eine Kette, die mitgesendete Signaturen verloren hat, wird abgelehnt. Das entscheidet Cores `chainExtends`, Zeitrunden eingeschlossen. |
| Die GUI öffnet keine Verbindung | Der Transport ist ein Callback des Hosts (`ServiceTransport`); die Tests treiben den Ablauf über einen Stub. [`tests/securityAudit.test.ts`](../tests/securityAudit.test.ts) schlägt fehl, wenn ein anderes Modul als die POI-Transportbrücke, in `src/` oder `dist/`, `fetch`, `XMLHttpRequest`, `WebSocket` oder eine andere Netzwerk-API aufruft. |
| Eine signierte Ablehnung erscheint nie als Bestätigung | Derselbe Test: Das Ergebnis wird aus der signierten Aussage gelesen, `findingsMatch: false` wird als Ablehnung mit dem Fingerabdruck des hinterlegten Schlüssels gekennzeichnet, importierter Text wie `<img src=x>` bleibt Text. |
| Die Abweichungen einer Ablehnung werden neu berechnet, nicht geglaubt | Derselbe Test: Sie stammen aus dem eigenen Bericht des Dienstes in der Kette, den die Signatur bindet; eine Ablehnung ohne diesen Bericht lässt sich nicht öffnen. |
| Die Zeitrunde wird geprüft, auch für ein unsigniertes Paket | Derselbe Test: Langzeitbericht v4 mit `manifest: null` und die Runde der Antwort; ohne konfigurierte Zeitdienste nennt die Ansicht den Zeitstempel ungeprüft. Eine frische Runde gilt als noch nicht abschließend belegt (`NOT_YET_SETTLED`), mit dem Hinweis, dass das ein Abwarten und kein Urteil ist. Scheitern die Zeitdienste, bleibt das Ergebnis der Signatur erhalten und der Grund wird angezeigt. |
| Die Anwendungsidentität bleibt eine Behauptung | Derselbe Test: Der Hinweis sagt, dass nichts daran geprüft ist und dass die unabhängige Nachrechnung dafür steht; ein `applicationCheck` des Dienstes wird als dessen Angabe gekennzeichnet. |
| Die Darstellung entspricht Cores eigenen Erwartungen | [`tests/verificationReportFlow.test.ts`](../tests/verificationReportFlow.test.ts): Export, ein ohne Zählerschlüssel-Vertrauen geprüfter Bericht, ein manipulierter Export und die vier Dienstantworten der Fixtures aus ChargyCore.TS `v0.28.0` werden gegen deren `expected.json` geprüft, einschließlich der v4-Zeitbewertung. Ein Export von Core 0.27.0 bleibt als Archiv erhalten: Heute nachgerechnet wird er als Versionsunterschied erklärt, und abweichende Befunde bleiben offen, statt als Fälschung zu gelten. Berichte von ChargyCore.RS und ChargyCore.NET zeigen den Namen ihrer Implementierung. [`tests/fixtureProvenance.test.ts`](../tests/fixtureProvenance.test.ts) schlägt fehl, wenn das installierte Core nicht der Build ist, der sie erzeugt hat. |

Offene Punkte des Ablaufs, auch die, die Core und die Dienst-API noch
beantworten müssen, sind in
[`2026-12-17-verification-report-gui.md`](2026-12-17-verification-report-gui.md)
festgehalten.

Seit Core 0.27.0 wird jeder angegebene Kalibrierschein geprüft, mit oder ohne
Laborschlüssel, und das Ergebnis beantwortet fünf Fragen getrennt: Passt er zum
angegebenen Digest (`binding`), ist er schemagültig (`schema`), ist die Signatur
intakt oder nicht prüfbar (`signature`), hat ein hinterlegter Laborschlüssel ihn
signiert (`signer`), und ist sein Inhalt damit authentisiert (`contentBasis`).
Die GUI zeigt alle fünf und kennzeichnet nicht authentisierte Inhalte vor den
Angaben, auf die sie sich beziehen; Kalibriervertrauen begründet nur `trusted`,
und die GUI leitet es nie selbst ab. Die vom Datensatz genannten Scheine
(`declaredMeters`) stehen getrennt von den Prüfergebnissen, als Text, nie als
Link. Der Hinweis auf ungeprüfte Scheine bleibt für Berichte bis v5 und für
Hosts, die die Prüfung abschalten (`dccTrust: null`). Die bei Core angefragte
und inzwischen umgesetzte Änderung steht in
[`2026-12-21-dcc-anzeige-ohne-laborschluessel.md`](2026-12-21-dcc-anzeige-ohne-laborschluessel.md).

## 6. Kryptografie-Inventar, Schlüssellängen & bewusste Einschränkungen

### 6.1 Direkt in `ChargyGUI.TS` eingesetzte kryptografische Primitive & Visualisierungsverfahren

`ChargyGUI.TS` implementiert **keine eigenen Signaturalgorithmen oder Kurvenarithmetik**. Direkt aufgerufen werden ausschließlich die folgenden Primitive:

| Primitiv / Verfahren | Standard | Schlüssel- / Ausgabelänge | Implementierung | Einsatz in `ChargyGUI.TS` |
|---|---|---|---|---|
| **HMAC-SHA-256** | RFC 2104 / FIPS 180-4 | 256-Bit Key (frischer 32-Byte-Salt pro Eintrag) → 256-Bit MAC | `@noble/hashes/hmac.js` + `@noble/hashes/sha2.js` in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L134-L207) | OpenSSH-analoges Hashing gespeicherter LiveLink-Origins (Schutz gegen Bewegungsprofile & Harvesting; zeitkonstanter Byte-Vergleich) |
| **SHA-256 (Content-Adressierung & Integrität)** | FIPS 180-4 (+ RFC 8785 Canonical JSON bzw. deterministisches `JSON.stringify` bei festen Schlüsseln) | 256 Bit (32 B / 64 Hex-Zeichen) | `hash("sha256", ...)` & `canonicalJSONBytes` aus `@open-charging-cloud/wwcp-poi` | Deterministische Speicher-IDs, Policy-/Netzwerk-Identitäten & Integritäts-Prüfsummen in [`src/trustStore.ts`](../src/trustStore.ts), [`src/sessionEvidenceStore.ts`](../src/sessionEvidenceStore.ts) (`JSON.stringify` mit fester Schlüsselreihenfolge; `savedAt` bewusst außerhalb der Content-ID), [`src/poiTrustContext.ts`](../src/poiTrustContext.ts), [`src/poiTrustLineage.ts`](../src/poiTrustLineage.ts), [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts), [`src/livePOISession.ts`](../src/livePOISession.ts), [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts) |
| **CSPRNG (`getRandomValues`, `randomUUID`)** | W3C Web Crypto API | 256 Bit (Salt) / 122 Bit Entropie (UUIDv4) | Laufzeit-`crypto.getRandomValues` & `crypto.randomUUID` | Frische 32-Byte-Salts in [`src/liveLinkTrust.ts`](../src/liveLinkTrust.ts#L246), Revisions-/Generations-IDs gegen Race-Conditions in [`src/poiWitnessTrust.ts`](../src/poiWitnessTrust.ts#L48) und [`src/poiObservedHistory.ts`](../src/poiObservedHistory.ts#L47) |
| **Drunken Bishop (`drunken-bishop-v1`)** | Kompatibel zu OpenSSH / Styx | Eingabe: 1–64 Bytes (8–512 Bit) → 17×9-Besuchsraster | [`src/securityFingerprint.ts`](../src/securityFingerprint.ts) | **Nicht-kryptografische visuelle Darstellung** von Hex-Fingerprints (reine Wiedererkennungshilfe, kein Identifikator) |

### 6.2 Delegierte Kryptografie in Abhängigkeiten

Alle asymmetrischen Signaturprüfungen, ASN.1-DER-/COSE-/CBOR-Dekodierungen und Merkle-Beweise werden strikt an die spezialisierten Kernbibliotheken delegiert:

| Abhängigkeit | Kryptografischer Verantwortungsbereich | Referenziertes Detail-Inventar |
|---|---|---|
| **`@open-charging-cloud/chargy-core@^0.28.0`** (re-exportiert über [`src/index.ts`](../src/index.ts), nutzt `@vanaheimr/dcc@0.7.0`) | Eichrechtliche Messwert-Verifikation (`ECDSA secp192r1/secp224k1/secp256r1/secp256k1/secp384r1/secp521r1`, `Ed25519`/`Ed448`, `ML-DSA-44/65/87`, `SHA-256/384/512`, striktes ASN.1-DER, RFC 8785 Canonical JSON, LiveLink-Dokument-Signaturen, Zählerschlüssel-Bindung, PTB-DCC-v3.4.0-XMLDSig- & `mCBOR-DCC`-COSE-Signaturen inkl. RFC-10073-Hybrid-PQC+klassisch) | Siehe `ChargyCore.TS/documentation/AUDIT.de.md`, Abschnitt 6 |
| **`@open-charging-cloud/wwcp-poi@^0.10.0`** (Single-Instance via [`src/wwcpPoi.ts`](../src/wwcpPoi.ts), nutzt `@vanaheimr/cose` & `@vanaheimr/metrological-cbor`) | Verifikation von WWCP-POI Trust Anchors, KeyStatements, ChargingStationProofs, Checkpoints, Merkle-Inklusionsbeweisen, PriceStatements, Witness-Publication-Receipts, Trust-Transitions, `observedVersionsChecksum`, X.509-Zertifikatsketten von Messschlüsseln, Checkpoint-Evidence-Records & Epoch-Recovery | Paket `@open-charging-cloud/wwcp-poi@0.10.0` (`@noble/hashes`, `@vanaheimr/cose@0.21.0`, `@vanaheimr/metrological-cbor@0.16.0`) |

### 6.3 Bewusste Einschränkungen, Architektur-Invarianten & Fail-Closed-Entscheidungen

1. **Keine eigene Eichrechts-Kryptografie im GUI-Layer:** `ChargyGUI.TS` prüft niemals selbst Signaturen von Messwerten; es zeigt ausschließlich die von `ChargyCore.TS` gelieferten Verifikationsmodelle an.
2. **Keine persistierten „Green Flags“ oder Autorisierungs-Caches:** Weder `TrustStore` noch `SessionEvidenceStore` oder `POIObservedHistoryStore` speichern ein wiederverwendbares „Vertrauenswürdig“-Flag. Jeder Prüfaufruf über `POITrustService` liest den aktuellen lokalen Zustand transaktional neu ein und verifiziert die Original-Dokumente ab den lokalen Wurzeln erneut (inkl. Re-Check nach Netzwerk-I/O gegen TOCTOU-Races).
3. **Policy-gebundene Isolation statt globaler Vertrauens-Union:** Manuell akzeptierte Schlüssel gelten strikt für genau eine Anchor-Policy (`trustAnchorStorageId(anchor)`). Unverifizierte oder fremde Policies werden in [`src/roamingNetworks.ts`](../src/roamingNetworks.ts) isoliert gehalten; Dokument-Empfehlungen (z. B. Witness-Vorschläge oder Trust-Transitions) ändern niemals automatisch lokales Vertrauen.
4. **Explizite Grenzen des gehashten LiveLink-Origin-Stores (`src/liveLinkTrust.ts`):** Wie bei OpenSSH `HashKnownHosts` verhindert der 32-Byte-Per-Entry-Salt vorberechnete Tabellen und die Korrelation zweier Installationen. **Bewusste Grenze:** Öffentlich bekannte Endpunkt-URLs können bei lokalem Zugriff weiterhin per Einzel-Rateversuch geprüft werden. Unbekannte Algorithmus-Bezeichner werden erhalten, matchen aber niemals (Fail-Closed).
5. **Drunken Bishop ist keine kryptografische Hash-Funktion:** `drunken-bishop-v1` (17×9-Raster) dient ausschließlich der visuellen Mustererkennung; [`renderSecurityFingerprint`](../src/securityFingerprintView.ts) stellt stets zusätzlich den vollständigen Hex-Fingerprint zum exakten Vergleich bereit.
6. **Strikte Transport- & SSRF-Policy (Fail-Closed):** Externe POI-/LiveLink-Abrufe sind standardmäßig ausschließlich über `https:` an öffentliche Internet-Hosts zulässig (`credentials: "omit"`, `redirect: "error"`, `cache: "no-store"`, Ablehnung eingebetteter URL-Zugangsdaten). Entwicklungs-Ausnahmen (`ITransportAllowances`) sind nur über explizite Aufruf-/Build-Parameter möglich — niemals über Dokument-Inhalte.
7. **Keine privaten Schlüssel im GUI-Layer:** `ChargyGUI.TS` verwaltet, speichert und verwendet keine privaten Signierschlüssel.
8. **Grenzen der IndexedDB-Integritätsprüfung:** Die SHA-256-Content-IDs und Checksummen schützen vor zufälliger Datenkorruption, Schema-Drift und naiven Manipulationen, bieten aber keinen Hardware-Schutz gegen einen vollständig kompromittierten Browser-Prozess oder Angreifer mit Schreibzugriff auf die Browser-Datenbank.

---

## 7. SBOM, Checksummen & Reproducible-Build-Prüfung

Für eine lückenlose Nachvollziehbarkeit im PTB-Einfrierprozess (Software-Identifikation über SHA-512), für **EU CRA Anhang I Teil II** (maschinenlesbare & validierte SBOM) sowie für **EU NIS2 Art. 21(2)(d)** stehen reproduzierbare Skripte direkt im Repository bereit und laufen automatisch in GitHub Actions.

### 7.1 Lokale & CI-Befehle

| Befehl | Skript | Zweck |
|---|---|---|
| `npm run verify` | `typecheck && lint && build && test` | Vollständige statische Analyse (`node scripts/tsc.mjs --noEmit`, `eslint . --max-warnings=0`), Build (`dist/` + `dist/core/*`) und Vitest-Suite (20 Suites / 208 Tests inkl. XSS-/SSRF-/Integritäts-Audit gegen `src/` **und** `dist/`). Die drei `tests/*.browser.ts`-Suiten gehören nicht dazu; `npm run test:coverage:combined` führt sie in Chromium aus |
| `npm run test:coverage` | `vitest run --coverage` ([`vitest.config.ts`](../vitest.config.ts)) | Erzwingt **34 Per-File-Branch-Coverage-Gates** (`@vitest/coverage-v8`) über alle 3 Schicht-A-Module (`80–100 %`), alle 8 Schicht-B-Module (`85–100 %`) und 23 Schicht-C-/CTR-EV-/DCC-Module (`60–100 %`) |
| `npm run test:consumer` | [`scripts/test-packed-consumer.mjs`](../scripts/test-packed-consumer.mjs) | Packt das reale `.tgz`, prüft eingebettetes `sourcesContent` in allen 59 `.js.map`-Dateien, kompiliert einen strikten `NodeNext`-Consumer (`skipLibCheck: false`) gegen alle Paket-Exports (`.`, `./wwcp-poi`, `./i18n.json`, `./validationRules.json`, `./core/package.json`, `./package.json`) und führt ihn aus |
| `npm run verify:reproducible` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) | Führt **zwei saubere Clean-Builds** nacheinander aus, vergleicht die SHA-512-Digests von unkomprimiertem `.tar` und komprimiertem `.tgz` Byte-für-Byte, erfasst alle 247 gepackten Dateien und schreibt `artifacts/SHA256SUMS.txt`, `artifacts/SHA512SUMS.txt`, `artifacts/TARBALL-SHA256SUMS.txt`, `artifacts/TARBALL-SHA512SUMS.txt`, `artifacts/build-manifest.json` sowie das verifizierte `artifacts/*.tgz` |
| `npm run verify:cross-os` | [`scripts/compare-cross-os-builds.mjs`](../scripts/compare-cross-os-builds.mjs) | Vergleicht `build-manifest.json`-Ausgaben über Linux, Windows und macOS (publizierte Dateien, unkomprimiertes `.tar` und `.tgz`-Digests) und erzeugt JSON- + Markdown-Berichte |
| `npm run checksums` | [`scripts/verify-reproducible-build.mjs`](../scripts/verify-reproducible-build.mjs) (`--checksums-only`) | Erzeugt die Prüfsummendateien über den aktuellen Build-Stand ohne zweiten Build-Durchlauf |
| `npm run sbom` | [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs) | Erzeugt deterministische SBOMs in **CycloneDX 1.6** (`artifacts/sbom.cdx.json`) und **SPDX 2.3** (`artifacts/sbom.spdx.json`) per Root-Graph-Traversierung aus `package.json` und `package-lock.json` (mit `--out-dir` & `SOURCE_DATE_EPOCH`, SHA-512-Integrity-Hashes sowie vollständigem transitivem Runtime-/Optional-Abhängigkeitsgraph von `@open-charging-cloud/chargy-core@0.28.0` und `@open-charging-cloud/wwcp-poi@0.10.0`) |
| `npm run sbom:validate` | [`scripts/validate-sboms.mjs`](../scripts/validate-sboms.mjs) | Validiert `artifacts/sbom.cdx.json` und `artifacts/sbom.spdx.json` **vollständig offline** gegen die SHA-256-gepinnten offiziellen Schemas in `schemas/` (optional `--remote` für Hash-geprüften Online-Abgleich) |
| `npm run test:coverage:combined` | [`vitest.combined.config.ts`](../vitest.combined.config.ts) | Führt die V8-Coverage des Node- und des Chromium-Projekts zusammen und erzwingt zusätzlich zu den 34 Node-Gates die Browser-Schwellen (`src/trustStore.ts`, `src/rejectedEntryView.ts`, `src/poiObservedHistory.ts`, `src/livePOISession.ts`, `src/verificationReviewView.ts`, `src/measurementTrace.ts`, `src/verificationEvidence.ts`); berücksichtigt `CHARGY_CHROMIUM_PATH` |
| `npm run test:installed` | [`scripts/test-installed-consumer.mjs`](../scripts/test-installed-consumer.mjs) | Prüft Manifest und SHA-512 des gepackten Releases, installiert das Tarball anschließend außerhalb des Arbeitsverzeichnisses mit deaktivierten Skripten und strikter Peer-Auflösung und verifiziert ESM-Importe, eine einzige gemeinsame POI-Installation sowie die Consumer-Verträge unter TypeScript 6 und 7 |
| `npm run test:integration` | [`scripts/test-core-poi.mjs`](../scripts/test-core-poi.mjs) | Baut die SHA-gepinnten Geschwister-Checkouts von `ChargyCore.TS` und `WWCP_POI.TS` in einen verwerfbaren Arbeitsbereich, ohne sie zu verändern, und führt Typecheck, Lint, Asset-Abgleich, Coverage und den gepackten Consumer gegen genau diese Stände aus |
| `npm run sbom:tree` | [`scripts/verify-installed-tree.mjs`](../scripts/verify-installed-tree.mjs) | Vergleicht beide SBOM-Abhängigkeitsgraphen mit dem installierten Produktivbaum (`npm ls --omit=dev --all`), einschließlich Abhängigkeitskanten und abwesender optionaler Plattform-Binärpakete (`artifacts/installed-tree.json`) |
| `node scripts/test-archive.mjs` | [`scripts/test-archive.mjs`](../scripts/test-archive.mjs) | Führt IndexedDB-v1→v2-Migrations-, Paginierungs-, Integritäts- und Löschtests in Headless Chromium gegen das kompilierte `dist/sessionEvidenceStore.js` aus sowie den expliziten Transaktionsabbruch von `TrustStore.importAnchor` bei beschädigtem Datensatz und fehlgeschlagenem Schreiben gegen das kompilierte `dist/trustStore.js` |

### 7.2 CI-Verankerung ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

Alle Workflows laufen mit minimalen Rechten (`permissions: { contents: read }`) und **Commit-SHA-gepinnten GitHub Actions**. Zwei Jobs brauchen mehr: `macos`, der keinen Code auscheckt, darf Workflow-Läufe starten und abbrechen (`actions: write`), und `reproducible-build-compare` darf deren Artefakte lesen (`actions: read`). Bei jedem Push und Pull Request laufen vier koordinierte CI-Jobs:

1. **`verify` (Multi-OS-/Multi-Node-Matrix):** `ubuntu-latest` (Node 24.11.0 als niedrigste unterstützte Version sowie Node 24 & 26) und `windows-latest` (Node 24) führen `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` (inkl. JUnit-XML-Upload) sowie `npm run test:consumer` aus.
2. **`supply-chain-audit` (`ubuntu-latest`, Node 24):**
   - `npm ci` (strikte Lockfile-Installation mit SHA-512-Integrity-Prüfung über alle gepinnten Registry-Pakete)
   - `npm run verify:reproducible` (Zwei-Pass-Build-Determinismus über publizierte Dateien, `.tar` und `.tgz`)
   - Unabhängige Gegenprüfung via GNU coreutils: `sha256sum -c` & `sha512sum -c` über `SHA256SUMS.txt`, `SHA512SUMS.txt`, `TARBALL-SHA256SUMS.txt` und `TARBALL-SHA512SUMS.txt`
   - `npm run test:installed` prüft das Paket in einem getrennten Projekt mit beiden TypeScript-Versionen.
   - `npm run test:coverage:combined` prüft 38 Schwellen in Node und Chromium.
   - `npm run test:coverage` (Durchsetzung aller 34 Per-File-Branch-Coverage-Gates)
   - `node scripts/test-archive.mjs` (IndexedDB-v1→v2-Migration, Paginierung & Integrität sowie expliziter Transaktionsabbruch von `TrustStore.importAnchor`, in Headless Chromium gegen kompiliertes `dist/`)
   - Deterministische SBOM-Generierung mit `SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom`, Byte-Vergleich (`cmp -s`) über eine zweite Generierung sowie Offline-Schema-Validierung mit `npm run sbom:validate`
   - `npm audit --omit=dev --audit-level=high` zur Prüfung der Produktions-Abhängigkeiten auf bekannte Schwachstellen
   - Upload aller Audit-Artefakte (`sbom.cdx.json`, `sbom.spdx.json`, `SHA*SUMS.txt`, `TARBALL-SHA*SUMS.txt`, `build-manifest.json`, `*.tgz`) als `audit-supply-chain-artifacts`
3. **`reproducible-build-matrix` (`ubuntu-latest`, `windows-latest`, `macos-latest`, Node 24, `TZ=UTC`):** Führt unabhängige Zwei-Pass-Builds (`npm run verify:reproducible`) auf allen drei Betriebssystemen aus und lädt Manifest und Prüfsummen pro OS hoch. Der Job `macos` startet den macOS-Build als eigenen Lauf ([`macos-if-available.yml`](../.github/workflows/macos-if-available.yml)) und wartet auf ihn. Hat GitHub keinen macOS-Runner frei, wird macOS mit einer Warnung übersprungen, und nur Linux und Windows werden verglichen; der Bericht nennt die erfassten Plattformen. Ein ausgeführter, fehlgeschlagener macOS-Build lässt den CI-Lauf fehlschlagen.
4. **`reproducible-build-compare`:** Lädt die Linux-, Windows- und macOS-Manifeste herunter, prüft Byte-Identität von `SHA256SUMS.txt`/`SHA512SUMS.txt` via `cmp -s`, führt `scripts/compare-cross-os-builds.mjs --out-dir artifacts/cross-os-report --github-summary` aus und lädt `cross-os-reproducibility-report` hoch.

Zusätzlich überwacht [`.github/workflows/nightly.yml`](../.github/workflows/nightly.yml) täglich die volle Matrix, Floating-Dependencies (`npm install --no-package-lock`) sowie `npm audit` (Produktions- und Entwicklungsabhängigkeiten).

### 7.3 Schritt-für-Schritt-Prüfablauf für Auditoren (PTB / CRA / NIS2)

Ein externer Prüfer kann einen Release-Stand auf einer sauberen Maschine (vollständig offline nach einmaligem `npm ci`) wie folgt unabhängig nachprüfen:

```bash
# 1. Exakten Git-Commit auschecken und Integrität prüfen
git checkout <release-tag-or-commit>
git status

# 2. Gepinnte Abhängigkeiten exakt gemäß package-lock.json installieren
npm ci

# 3. Vollständige Verifikation (Typprüfung, ESLint --max-warnings=0, Build, Vitest-Suite inkl. Security-Audit auf src/ & dist/)
npm run verify

# 4. Alle 34 Per-File-Branch-Coverage-Gates & gepackten Tarball-Consumer prüfen
npm run test:coverage
npm run test:consumer

# 5. Zwei-Pass-Reproduzierbarkeit prüfen und SHA-256/SHA-512-Prüfsummen inkl. .tar/.tgz erzeugen
npm run verify:reproducible

# 6. Prüfsummen mit Systemwerkzeugen gegenprüfen
sha256sum -c artifacts/SHA256SUMS.txt
sha512sum -c artifacts/SHA512SUMS.txt
sha256sum -c artifacts/TARBALL-SHA256SUMS.txt
sha512sum -c artifacts/TARBALL-SHA512SUMS.txt

# 7. Deterministische SBOMs (CycloneDX 1.6 & SPDX 2.3) erzeugen und offline gegen SHA-256-gepinnte Schemas validieren
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run sbom
npm run sbom:validate
npm run sbom:tree
```

Die resultierenden SHA-512-Werte von `dist/index.js`, `dist/measurementDetailsRenderer.js`, `dist/domHelpers.js`, `dist/sessionUIState.js` sowie dem gepackten `.tgz`-Tarball können direkt gegen die im Release-Protokoll bzw. in der Baumusterprüfbescheinigung dokumentierten Hashes abgeglichen werden.

---

## 8. Software-Identifikation, PTB-Freeze & Änderungsklassifizierung

### 8.1 Änderungsklassifizierung (WELMEC 7.2 / PTB-Freeze)

Da die kryptografischen Prüfsummen einer zugelassenen Transparenzsoftware — einschließlich der eichrechtlich relevanten Anzeigeschicht (Schicht A) — Bestandteil der eichrechtlichen Dokumentation sind, erfolgen **keine stillen automatischen Updates**. Jede Änderung wird anhand der Schichtenklassifizierung (Abschnitt 2.2) eindeutig bewertet:

| Änderungsart | Betroffene Pfade | Eichrechtliche Auswirkung | Erforderliche Maßnahme |
|---|---|---|---|
| **Typ 1 — Eichrechtlich relevante Anzeige / Trennung** | Quelldateien in **Schicht A** (`src/measurementDetailsRenderer.ts`, `src/domHelpers.ts`, `src/sessionUIState.ts`, `src/index.ts`, `scripts/sync-core-assets.mjs`) sowie Änderungen der gepinnten `@open-charging-cloud/chargy-core`-Version | Verändert die eichrechtlich relevante Präsentations- bzw. Trennungsschicht und damit die SHA-512-Prüfsumme der eingefrorenen Schicht-A-Artefakte | Neue eindeutig versionierte Freigabe, aktualisierte `SHA512SUMS.txt` + SBOM, Änderungsbewertung / Nachtragsanzeige bei der zuständigen Benannten Stelle (PTB) vor Einsatz in zertifizierter Transparenzsoftware |
| **Typ 2 — Transport-, Convenience-, Trust-UI- oder Sicherheits-Härtung** | **Schicht B** (`src/liveLinkTrust.ts`, `src/poiTransport.ts`, `src/poiURLs.ts`, `src/browserFiles.ts`, `src/securityFingerprint*.ts`, `src/trustedPublicKeys.ts`, `src/roamingNetworks.ts`) oder **Schicht C** (WWCP-POI / Live-Transparenz / Archiv / Preisbindung) | Verändert **nicht** die eichrechtliche Messwert-Anzeige oder Softwaretrennung (Schicht-A-Dateihashes bleiben unverändert!), ändert jedoch die Gesamtpaket-Prüfsumme | Neue versionierte Freigabe mit vollständigem `git diff`-Nachweis (unveränderte Schicht-A-Dateien nachweisbar via `git diff <old-tag>..<new-tag> -- src/measurementDetailsRenderer.ts src/domHelpers.ts src/sessionUIState.ts`), aktualisierte SBOM & `SHA512SUMS.txt` |
| **Typ 3 — Nicht-Laufzeit-Änderung** | `tests/**`, `scripts/**`, `schemas/**`, `.github/**`, `documentation/**` | Keine Änderung an `dist/*.js` oder `dist/*.d.ts` (identische Modul-Hashes; `documentation/AUDIT*.md` ändert nur die Doku-Einträge im Tarball) | Verifizierbar durch unveränderte SHA-512-Hashes aller `dist/*.js`-Dateien |

### 8.2 Koordinierte Schwachstellenbehandlung
- **Meldeweg:** Ausschließlich vertraulich über GitHub Private Vulnerability Reporting oder PGP-verschlüsselt an `info@graphdefined.com` (Key ID `0xC6CBE6A4`, Fingerprint `3CD0 09F4 0008 616A 91D0 7646 2DD3 B48B C6CB E6A4`, Details siehe [`SECURITY.md`](../SECURITY.md)).
- **Transparenz gegenüber Betreibern:** Sicherheitskorrekturen erscheinen als klar versionierte Releases mit dokumentiertem `git diff`, SBOM-Diff und aktualisierten Prüfsummen — unter ausdrücklicher Berücksichtigung eichrechtlicher Re-Zertifizierungszyklen.

---

## 9. Transparente Offenlegung: Bekannte Einschränkungen & Abgrenzungen

Für eine objektive Audit-Bewertung werden bekannte Abgrenzungen, offene Ausbaupunkte und bewusste Nicht-Ziele explizit dokumentiert:

| Punkt | Aktueller Stand | Bewertung & Begründung |
|---|---|---|
| **Abdeckung der Schicht C** | Die 23 Schwellen der Schicht C in [vitest.config.ts](../vitest.config.ts) betreffen ausgewählte Module. Der Chromium-Test prüft die Binärablage, Textmigration und Transaktionsabbrüche. Die Tests des gepackten Pakets erfassen weitere DOM-Fälle. | Die Coverage von Vitest enthält die separaten Node- und Browser-Läufe nicht. Interaktive Abläufe in Host-Anwendungen brauchen eigene Tests. |
| **`savedAt` außerhalb der Content-ID in `SessionEvidenceStore`** | `sessionEvidenceId()` hasht `anchorPolicyId`, `evseId`, `sessionId`, `document` und `policySnapshot` — bewusst nicht `savedAt` | Ermöglicht Content-Adressierung/Deduplizierung identischer Sitzungsevidenz unabhängig vom Archivierungszeitpunkt; die eigentlichen Messzeitpunkte stehen signiert im `document`. Eine lokale Manipulation von `savedAt` beeinflusst daher nur die lokale Anzeigesortierung, nicht die Verifikation. |
| **Unterschiedliche Klassifikation von `evidence-expired`** | `HistoricalSessionPanel` (historische Nachprüfung) stuft `evidence-expired` als `warning`, `SessionMeterKeyView` (aktuelle Live-Prüfung) als `invalid` ein | Bewusste fachliche Unterscheidung: Bei einer laufenden/aktuellen Prüfung ist abgelaufene Live-Evidenz unzulässig (`invalid`); bei einer historischen Nachprüfung älterer Ladevorgänge bleibt die kryptografische Signaturprüfung der Originalmesswerte relevant und wird als Warnung ausgewiesen. |
| **Abhängigkeit von der Host-Shell (Schicht 3)** | `ChargyGUI.TS` stellt keine eigene CSP, keinen HTTP-Server und keine Electron-Main-Process-Sandbox bereit | Diese Schutzmaßnahmen gehören architektonisch in Schicht 3 (`ChargyWebApp`, `ChargyDesktopApp`, `ChargyMobileApp`) und sind dort im Rahmen der jeweiligen Produktprüfung nachzuweisen. |
| **Kalibrierscheine ohne Laborschlüssel** | Core 0.27.0 prüft sie trotzdem und zeigt ihren Inhalt als nicht authentisiert an (`contentBasis`); die Sitzung steht auf `not-evaluated`, ein Schein mit intakter Signatur, aber unbekanntem Unterzeichner auf `warning`. Ein gefälschter Schein kann trotzdem jedes beliebige Labor nennen. | Die GUI kennzeichnet solche Inhalte als nicht authentisiert, bevor sie sie zeigt, und stellt sie nie als bestätigt dar. Sie liest und prüft Scheine nicht selbst, damit eichrechtliche Prüfungen in Core bleiben ([`2026-12-21-dcc-anzeige-ohne-laborschluessel.md`](2026-12-21-dcc-anzeige-ohne-laborschluessel.md)). |
