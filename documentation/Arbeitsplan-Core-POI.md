# Arbeitsplan für ChargyGUI.TS – ChargyCore und WWCP/POI

Stand 12. Dezember 2026 · Ausgangspunkt [ChargyGUI.TS 0.7.2, bb258da](https://github.com/OpenChargingCloud/ChargyGUI.TS/commit/bb258da347434a74f6749876c6972f78dd349958)

## Entscheidungsgrundlage

> **Historisches Dokument.** Die Tabellen und Versuche unten beschreiben den Stand *vor* 0.8.0.
> Der ausgelieferte Zustand steht in [CHANGELOG.md](../CHANGELOG.md) 0.8.0 und in den
> Abschnitten 5.3 und 5.4 von [AUDIT.md](AUDIT.md); bei Abweichungen gelten diese.

**Umsetzungsstand 14. Dezember 2026** — ChargyGUI 0.8.0 ist für die Freigabe vorbereitet. Die öffentlichen Berichtstypen, Langzeitprüfungen und POI-Ergebnisse beziehen ihre Typen aus den Bibliotheken. Für den Live-Abschluss ist die Vollständigkeitsentscheidung von Core maßgeblich. Das Lockfile verwendet ChargyCore 0.23.0
(`644cd348`), WWCP/POI 0.8.0 (`20fdabe2`), COSE 0.17.0 und Metrological CBOR 0.13.0.
Die Tabelle und die ursprünglichen Versuche dokumentieren den Ausgangspunkt vor dem Release.
P2.1 umfasst die optionale Berichtsansicht, Entscheidungsprotokolle,
binäre Speicherung und Offline-Replay. Die Anwendung übergibt die Originale
vor dem Import und legt die lokalen Vertrauensvorgaben fest.

| Bibliothek | GUI-Lockfile und Installation | Geprüfter GitHub-Stand | Differenz |
|---|---|---|---|
| ChargyCore.TS | 0.22.2, Tag bei `103e9af0` | [213634d8](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/213634d87ff4959af501d897b1f7ca0728b327f7) | [19 Commits](https://github.com/OpenChargingCloud/ChargyCore.TS/compare/103e9af0c30dbce4893449835225958c6ab84cf9...213634d87ff4959af501d897b1f7ca0728b327f7) |
| WWCP_POI.TS | 0.7.0, Tag bei `4470b546` | [02d9f656](https://github.com/OpenChargingCloud/WWCP_POI.TS/commit/02d9f65640b5dcd0dcf1515406d8829e2edc4946) | [19 Commits](https://github.com/OpenChargingCloud/WWCP_POI.TS/compare/4470b5461a74525a87aeca959c55f06f22b1c97e...02d9f65640b5dcd0dcf1515406d8829e2edc4946) |

Beim ursprünglichen Vergleich führten beide Changelogs die Änderungen als unveröffentlicht. Core meldete im damals getesteten Quellstand weiterhin 0.22.2. Der GUI-Bereich `^0.7.0` schließt POI 0.8.0 aus. Core erlaubt optional `^0.7.0 || ^0.8.0`, sein eigenes Lockfile enthält 0.7.0. Ein normaler GUI-Build mit dem bisherigen Lockfile übernimmt die Änderungen daher nicht.

Die öffentlichen Re-Exporte in [index.ts](../src/index.ts) und [wwcpPoi.ts](../src/wwcpPoi.ts) reichen neue Funktionen automatisch weiter. Die fachliche Integration erfordert explizite Aufrufe, lokale Richtlinien und neue Ansichten. Die GUI bleibt für Auswahl, Darstellung, Interaktion und Speicherung zuständig. Kryptographie, Messwertberechnung und fachliche Prüfentscheidungen bleiben in den Bibliotheken.

### Tatsächlich geprüfte Kompatibilität

Beide Bibliotheken aus den genannten Commits gebaut und in einer isolierten Kopie der GUI gemeinsam aufgelöst. Die GUI verwendete die lokal vorhandenen Entwicklungswerkzeuge. Keine Änderung an den installierten Paketen des Arbeitsverzeichnisses.

| Versuch | Ergebnis |
|---|---|
| TypeScript-Produktionsbuild und Synchronisation der Core-Assets | Erfolgreich. Die Versionsprüfung allein unterscheidet die beiden Core-Stände nicht. |
| Vollständiger Typecheck der unveränderten GUI | Drei TS2741 in [historicalSessionPanel.test.ts](../tests/historicalSessionPanel.test.ts), Zeilen 40, 87 und 130. Den Testdaten für `HistoricalMeterVerification` fehlt `checkpointPolicy`. |
| Vitest | 45 von 45 Tests in sieben Dateien erfolgreich. Vitest allein erkennt die Typfehler nicht. |
| Probeänderung nur in der Testkopie | Mit `{ required: false, requiredWitnesses: 0, satisfied: true }` in den drei Testobjekten bestehen Typecheck und alle 45 Tests. Diese Werte gelten für die simulierte optionale Policy. |
| [Fünf Composite-Vektoren](https://github.com/OpenChargingCloud/WWCP_POI.TS/tree/02d9f65640b5dcd0dcf1515406d8829e2edc4946/tests/vectors/composite) durch den gebauten GUI-Hauptexport in Node | Jeweils zwei Messwerte, erwartetes Profil und vollständiger SPKI-Digest, `signature=valid` und `keyTrust=verified`. Je eine Manipulation am Anfang und Ende der Signatur pro Profil ergab in 10 von 10 Fällen kein gültiges Signatururteil. |
| [OCMF-Beispiel](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/213634d87ff4959af501d897b1f7ca0728b327f7/tests/fixtures/POISession/completed-session-with-evse-proof.chargy) mit Regel `> 10 kWh` | OBIS `1-b:1.8.0`, 39 600 000 J = 11 kWh. Beide Messwerte gültig signiert, vollständig, Energie unplausibel, Schlüsselvertrauen ohne Policy ungeprüft. |

Die Zusatzversuche liefen über die öffentliche Report-API. Browser, vollständige DOM-Abläufe mit diesen Vektoren, Installation aus veröffentlichten Tarballs und die komplette Release-Pipeline sind noch offen.

## P0 – Kompatibilität und verbindliche Prüfentscheidungen

### P0.1 – Abhängigkeiten und öffentlicher Paketvertrag

- Für die Integration beide SHA-Stände als lokal gebaute Pakete verwenden. Für ein Release zuerst POI 0.8.x und eine eindeutig versionierte Core-Ausgabe mit den geprüften Funktionen auswählen. Dann [package.json](../package.json) und Lockfile gemeinsam aktualisieren. Die Mindestversionen müssen auch bei einer Neuinstallation alle verwendeten APIs enthalten.
- Die drei Testobjekte über einen typisierten Testdatenhelfer aktualisieren. Auch Pflicht-Policy, fehlende Veröffentlichung und nicht erfülltes Quorum abbilden.
- [sync-core-assets.mjs](../scripts/sync-core-assets.mjs) und [test-packed-consumer.mjs](../scripts/test-packed-consumer.mjs) um Nachweise für beide Abhängigkeiten ergänzen. Für Vorabstände Commit und Artefakt-Hash protokollieren. Schema-Dateien bei Bedarf über unterstützte Paketpfade beziehen. Ein Re-Export von TypeScript-Symbolen veröffentlicht keine JSON-Unterpfade.
- **Abnahme** — `npm run verify`, `npm run test:consumer` und ein Browser-Bundle bestehen. Die GUI und der dynamische Core-Adapter laden dieselbe POI-Instanz. Mindestens ein Composite-Report muss über das gepackte GUI-Paket funktionieren.

### P0.2 – Historische Autorisierung und Ausführungsgrenzen

- In [poiTrustContext.ts](../src/poiTrustContext.ts) und [poiTrustLineage.ts](../src/poiTrustLineage.ts) beide Erzeugungspfade berücksichtigen. POI prüft die aktuelle Uhr gegen das Halbintervall `[evaluatedAt, evaluatedAt + 60000 ms)`. Ein historisches `now` allein genügt beim Replay nicht. Für deterministische Offline-Prüfungen eine kontrollierte `clock` mitgeben. Live muss die Uhr weiterlaufen.
- Die zusätzlichen GUI-Vergleiche mit `>` bei historischen Tickets und [Live-Sitzungen](../src/livePOISession.ts) an die exklusive Obergrenze angleichen. Nach asynchronen Schritten auch Policy-Revision, Autorisierung und Abbruch prüfen. Abgelaufene Kontexte aus aktuellen Ankern und Übergängen neu aufbauen.
- `VerificationBudget` und `VerificationTrace` dort durchreichen, wo die eingesetzte API sie unterstützt. `POIError.reasonCode`, `reasonCodes` und `incomplete` getrennt auswerten. Abbruch, Ressourcenlimit und abgelaufene Autorisierung dürfen weder eine ungültige Signatur suggerieren noch eine neue Freigabe erzeugen.
- **Abnahme** — Fälle bei +59 999 ms, +60 000 ms, rückwärts laufender Uhr, Policy-Wechsel während einer Prüfung, Abbruch und ausgeschöpftem Budget. Feste Replay-Uhr mit und ohne Trust-Transition prüfen. Keine alte Freigabe nach erneutem Öffnen übernehmen.

### P0.3 – Checkpoints, Preisbindung und Veröffentlichung

- [Änderung der POI-Prüfverträge](https://github.com/OpenChargingCloud/WWCP_POI.TS/commit/34116066) in [poiTrustContext.ts](../src/poiTrustContext.ts), [historicalSessionPanel.ts](../src/historicalSessionPanel.ts), [sessionPricePanel.ts](../src/sessionPricePanel.ts) und [livePOISession.ts](../src/livePOISession.ts) umsetzen.
- Aktuell reicht die GUI eine `publicationPolicy` für Witness-Belege weiter. Sie setzt dabei keine ausdrückliche Checkpoint-Pflicht über `requirePublication` oder `requiredWitnesses`. Diese Einstellungen getrennt aus lokaler Policy ableiten. Schon `requiredWitnesses > 0` erzwingt die Veröffentlichung.
- Für Diagnose `assessSessionPriceEvidence` verwenden. Für eine verbindliche Übernahme `verifySessionPriceEvidence` mit derselben eingefrorenen Policy aufrufen. Bei fehlender, unvollständiger oder ungültiger Pflichtveröffentlichung kann diese Funktion werfen. Ein ausgewählter Tarif im Diagnosebericht reicht für `pricePinned` nicht aus.
- `checkpointPolicy.satisfied` kann bei optionaler, fehlender Veröffentlichung wahr sein. Inklusion, Anzahl der Zeugen, Nachweis vor signiertem Start, Preisbindung, Tarifvergleich, Zustimmung und Lücken getrennt anzeigen. Die GUI darf eine fehlende optionale Veröffentlichung weder als vorhandenen Nachweis darstellen noch pauschal zur Pflicht erklären.
- **Abnahme** — Optional/erforderlich × fehlend/unvollständig/ungültig/gültig testen, einschließlich positiver Zeugenschwelle ohne explizites Pflichtflag. Ein späterer Checkpoint beweist keine Veröffentlichung vor Start. Bei verletzter Pflicht keine Preisfixierung. Bestehende Konflikthinweise im Beobachtungsjournal erhalten.

## P1 – Korrekte Darstellung und eindeutige Zuordnung

### P1.1 – Sitzungsurteile und Live-Abschluss

- Gemeinsame DOM-Komponente für die [Core-Prüfdimensionen](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/3aaf3b8b) aus `verificationResult.dimensions` bzw. Report entwickeln. Format, Signaturumfang, Anzahl signierter Dokumente und Messwerte, Schlüsselverwendung, Schlüsselvertrauen, Zeitfolge, Vollständigkeit, Energieplausibilität und EV-Befunde getrennt darstellen. Ältere Eingaben ohne Dimensionen als solche kennzeichnen.
- [historicalSessionPanel.ts](../src/historicalSessionPanel.ts) interpretiert bei Identitäts- und Datensatzkonflikten `signaturesValid=false` als fehlgeschlagene Signatur. Core kann vor einer Signaturprüfung mit diesem Standardwert abbrechen. Konflikt anzeigen und ohne expliziten Negativbefund die Signatur als ungeprüft behandeln. Den bestehenden Test für Konflikte fachlich korrigieren.
- [livePOISession.ts](../src/livePOISession.ts) verwendet `transactions.includes('E')`. Core prüft je Messreihe ein erstes B und einen letzten Stopp E/L/R/A/P. Der separate Core-Pfad `MeterKeyVerification.readingPhase` prüft weiterhin die Anwesenheit von B und E. Die formale Vollständigkeit aus den Core-Dimensionen beziehen. Falls bei Live-Teildaten nötig, den Klassifikator in Core öffentlich zugänglich machen.
- **Abnahme** — Gültig signierte 11 kWh bei 10-kWh-Grenze, fehlende Autorisierung, echter Signaturfehler, vorzeitiger Identitätskonflikt, B→L, B→E→B, mehrere Messreihen und mehrere Werte in einem signierten Dokument als DOM-Fälle prüfen.

### P1.2 – Quellenbindung und Composite-Zählerschlüssel

- [Quellenisolation im Core](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/5d985e64) in [sessionPOIData.ts](../src/sessionPOIData.ts) fortsetzen. `evidenceForSession` prüft derzeit Fehler im gesamten übergebenen Bestand und filtert danach nach EVSE und Session-ID. Vor Auswahl und Ersetzung auf die konkrete Eingabe eingrenzen. `getSessionSourceFile` für expandierte Originaldaten nutzen, Quellbezug vor Objektkopien sichern, Mehrdeutigkeiten explizit melden.
- Die optionale exakte Vorgabe `keyAlgorithm` aus der lokalen Policy in aktuelle, historische und Live-Anfragen sowie in die Core-Prüfung übernehmen. Die fünf [Composite-Profile](https://github.com/OpenChargingCloud/WWCP_POI.TS/commit/9a34ab33) nutzen weiterhin DER-SPKI. Ein Profilfilter darf keine mehrdeutige Zuordnung auflösen.
- [meterKeyProvenance.ts](../src/meterKeyProvenance.ts) und [sessionMeterKeyView.ts](../src/sessionMeterKeyView.ts) um Profil, vollständigen SPKI-SHA-256, Herkunft, Gültigkeitsintervall, Commit und Belege ergänzen, soweit verfügbar. Einzelkomponenten nur bei explizitem Prüfergebnis bewerten.
- **Abnahme** — Die fünf unabhängigen Testhistorien isoliert ausführen. Alle zehn Manipulationen, unpassendes Profil, Rotation, Widerruf, kollidierende IDs in zwei CTRs und ein fehlerhaftes Fremddokument testen. Kein Übertrag von Schlüsseln oder Vertrauensurteilen zwischen Dateien.

### P1.3 – EV-Bilanz und Messunsicherheit

- In [evVerificationViews.ts](../src/evVerificationViews.ts) wird aktuell `declaredResidual ?? difference` als Residuum ausgegeben. `difference` ist die rohe Differenz Station minus Fahrzeug. Bei Rückspeisung, Nebenverbrauch und Verlusten kann sie vom berechneten `residual` abweichen. Deklaration, Differenz, berechnetes Residuum, Unsicherheitsgrenze und Urteil separat beschriften. Fehlende Ergebnisse nicht durch andere Größen ersetzen.
- In [evSessionPanel.ts](../src/evSessionPanel.ts) die optionale [Report-v4-Bilanz](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/c96b5c01) für `validationRules.chargingSession.energyBalance` darstellen. Intervall, Toleranz, Erweiterungsfaktor, Standard- und erweiterte Unsicherheit, Entscheidung und Begründung aus Core übernehmen. Kalibrierangabe und tatsächlichen Prüfstatus trennen.
- **Abnahme** — Laden und V2G, Nebenverbrauch, Verlustterm, abweichende Deklaration, unbekannte Unsicherheit und alle vier Entscheidungen `conforming`, `nonConforming`, `indeterminate`, `notEvaluated`. Ohne Policy bleibt die bisherige Bilanzansicht nutzbar.

## P2 – Export, Offline-Prüfung und Langzeitnachweise

### P2.1 – Prüfbericht, Entscheidungsprotokoll und VEP

- Report-Ansicht und Export für v1 (Standard), v2 (Schlüsselbindungen), v3 (Verifikatoren für eingebettete Belege) und v4 (Energiebilanz, gegebenenfalls mit Schlüsselbelegen) ergänzen. Einen Befund über Regel-ID und JSON Pointer im [Entscheidungsprotokoll](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/2940f138) auffindbar machen.
- Die ursprünglichen Eingabebytes samt Namen und Reihenfolge bereits beim Import bewahren. Expandierte Sitzungsdateien allein rekonstruieren kein Originalarchiv. [sessionEvidenceStore.ts](../src/sessionEvidenceStore.ts) um eine versionierte binäre Ablage oder einen separaten Store erweitern. Bestehende Textdokumente migrierbar halten. Für VEP und VEPL Größenlimits und einen expliziten Export der enthaltenen Originaldaten vorsehen.
- **Abnahme** — Offline-Rundlauf mit den Originalbytes, reproduzierbaren Digests, dokumentierter Policy und kontrolliertem Prüfzeitpunkt. Geänderte Quelle, Policy oder Bericht erkennen. Importierte Policy-Snapshots bleiben Auditdaten. Neue Vertrauensanker nur durch lokale Auswahl.

### P2.2 – Langzeitprüfung

**Lokal abgenommen** — Die [signierten Pakettests](../scripts/test-long-term.mjs)
prüfen in Node und Chromium einen unberechtigten EV-Signierer, die davon
abhängige Gegensignatur, fehlende Rollenbindungen, Widerruf, Zeitunsicherheit,
veraltete Schlüsselhistorien, den Fristübergang bei der Erneuerung sowie
fehlende Commit- und Checkpoint-Abdeckung. Die [POI-Vektoren](../scripts/test-poi-vectors.mjs)
prüfen zusätzlich Lücken in der Belegfolge, falsche Beobachtungsdigests und
fehlende Quoren. Die [DOM-Tests](../tests/longTermReview.test.ts) sichern die
deutsche und englische Darstellung ab. Die veröffentlichten Pakete im Lockfile enthalten jetzt die Langzeit-APIs.

- [Core-Langzeitprüfung v3](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/65cd228f) und [POI-Checkpoint-Langzeitprüfung](https://github.com/OpenChargingCloud/WWCP_POI.TS/commit/d6759f9c) als getrennte, optionale Prüfungen anbieten. VEPL enthält das ursprüngliche VEP. Historische Rollen und Quoren, Zeitbelege samt Unsicherheit, Erneuerungskette, Archivabdeckung und heutiges Replay einzeln darstellen.
- **Abnahme** — Fehlendes Zeitquorum, nicht autorisierter historischer Signierer, unterbrochene Erneuerung und lückenhaftes Archiv getrennt diagnostizieren. Ein erfolgreicher Bericht-Replay allein bestätigt keine historische Berechtigung.

## P3 – Regression und Release

**Lokal geprüft am 14. Dezember 2026** — 101 Node-Tests in 13 Dateien und 25 dateispezifische Branch-Schwellen mit dem Release-Lockfile. Die [Pakettests](../scripts/test-release-cases.mjs) liefen in Node und Chromium mit den signierten Testvektoren der Release-Commits. Die zusätzliche Prüfung der Quellbuilds ist in CI konfiguriert. Siehe [AUDIT.de.md](AUDIT.de.md) und [AUDIT.md](AUDIT.md), Abschnitt 5.3.

Für den Lockfile-Build waren auf Windows x64 zwei Paket-Builds bytegleich.
Der kombinierte Lauf umfasst zusätzlich sechs Chromium-Tests und vier weitere
Branch-Schwellen. Abschnitt 5.4 der Audit-Dokumentation beschreibt die
Kompatibilitätsmatrix für v1 bis v4 und die isolierte Paketinstallation.
Die unabhängige Prüfung umfasst die Build-Dateien und das Paketarchiv mit SHA-256
und SHA-512. CycloneDX und SPDX enthalten 42 Komponenten ohne die GUI.
Der Abgleich ergab 32 installierte Pakete und 51 Beziehungen. Zehn optionale
Plattformpakete waren nicht installiert. Der plattformübergreifende Vergleich
läuft in CI. Die Prüfung umfasst keine Veröffentlichung.

- Ab P0 in jeder Änderung deutsch- und englischsprachige Texte, DOM-Tests und Negativfälle mitliefern. Für die strengeren Parser und Prüfer Fälle mit doppelten JSON-Namen, ungültigen Merkle-Pfaden, fremden Netzen im Checkpoint, ungültigen Tarifintervallen sowie gemischten OCPI/OCMF-Gruppen ergänzen. Vorhandene Fehlercodes sichtbar erhalten.
- Vor Freigabe Node und Browser mit gepackten Bibliotheken prüfen, Coverage-Schwellen, SBOM, reproduzierbaren Build und den tatsächlichen Abhängigkeitsbaum kontrollieren. Die [deutsche](AUDIT.de.md) und [englische](AUDIT.md) Audit-Dokumentation auf die verwendeten Versionen und nachgewiesenen GUI-Fälle aktualisieren. [Core-Softwareaudit](https://github.com/OpenChargingCloud/ChargyCore.TS/commit/213634d8) und [POI-Anforderungskatalog](https://github.com/OpenChargingCloud/WWCP_POI.TS/commit/02d9f656) als externe Nachweise verlinken. Sie belegen für sich keine GUI-Testabdeckung.

**Empfohlener Zuschnitt** — Zuerst P0.1 als reproduzierbare Integrationsbasis, dann P0.2 und P0.3. P1.1 bis P1.3 bilden die erste fachliche GUI-Freigabe mit P3 als Abschlussprüfung. P2.1 und danach P2.2 können separat ausgeliefert werden. Die Korrekturen an Konfliktanzeige und Residuum lassen sich vorziehen. Core 0.22.2 liefert bereits die nötigen Statuswerte und Felder.
