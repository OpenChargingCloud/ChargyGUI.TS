# Kalibrierscheine auch ohne Laborschlüssel anzeigen: Änderungsvorschlag an ChargyCore.TS

Stand: 21. Dezember 2026, ChargyGUI.TS gegen ChargyCore.TS 0.26.0 (Tag `v0.26.0`,
`f5b34cd5`; der npm-Tarball entsteht bytegleich aus einem sauberen Build des Tags,
SHA-1 `72d56e82…`). Alle Verweise auf Core beziehen sich auf diesen Commit.

> **Umgesetzt mit ChargyCore.TS 0.27.0** (Tag `v0.27.0`, `87fa74f`, 22. Dezember 2026; der
> npm-Tarball entsteht bytegleich aus einem sauberen Build des Tags, SHA-1 `a4f212a8…`).
> Core hat C1 bis C7 übernommen. C2 hat ein fünftes Feld bekommen: `signature` kennt auch
> `notCheckable` (offene Frage 2), und `contentBasis` aus C3 steht als eigenes Feld daneben.
> Erklärte Scheine nennt Core in `declaredMeters` und über `collectSessionDeclaredDCCs`
> (C6). Ohne Richtlinie entstehen Bericht v6 und Entscheidungsprotokoll v2 (C7); nur
> `dccTrust: null` schaltet die Prüfung ab.
>
> Die GUI zeigt seitdem je Schein die fünf Antworten, kennzeichnet nicht authentisierte
> Inhalte vor den Angaben, auf die sie sich beziehen, und listet die erklärten Scheine
> getrennt von den Prüfergebnissen. Der Übergangshinweis aus Abschnitt 5 bleibt nur für
> Berichte bis v5 und für Hosts, die die Prüfung abschalten; im Live-Panel nennt er mit
> `collectSessionDeclaredDCCs` jetzt auch Stationszähler. Der Text unten ist der Stand vom
> 21. Dezember und bleibt als Begründung stehen.

## 1. Anlass

Ein Digitaler Kalibrierschein (PTB DCC v3.4.0 oder `mCBOR-DCC`) sollte immer so weit
angezeigt werden, wie es die Daten erlauben. Fehlen die Schlüssel der Kalibrierlabore,
gehört das als Grund dazu, warum der Schein in dieser Hinsicht nicht geprüft werden
konnte. Mit Core 0.26.0 geht das nicht. Die GUI kann es auch nicht nachholen, ohne den
Schein selbst einzulesen und Signaturen zu prüfen, und das verbietet die Schichtentrennung
(`AGENTS.md`, Abschnitt 1: keine eichrechtliche Prüfung in der GUI).

## 2. Befund in Core 0.26.0

| # | Stelle | Verhalten | Folge für die Anzeige |
|---|---|---|---|
| B1 | `src/chargy.ts`, Prüfung je Sitzung | `dccTrust !== undefined ? await verifySessionDCCs(...) : undefined` | Ohne `dccTrust` prüft Core keinen Schein. `IEVSessionVerificationResult.dccVerification` fehlt, die GUI hat nichts anzuzeigen. |
| B2 | `src/VerificationReport.ts`, `describeSession` und Wahl des `@context` | Der DCC-Teil und Bericht v5 entstehen nur mit `dccTrust`. | Ein ohne Richtlinie erstellter Bericht erwähnt die Scheine nicht. |
| B3 | `src/DCCVerification.ts`, `verifyDigitalCalibrationCertificate` | Bei leerer Schlüsselmenge (`DCC_NO_TRUST_ANCHORS`) und bei unbekanntem Unterzeichner (`DCC_UNTRUSTED_SIGNER`) kehrt die Funktion über `baseFailure` zurück. | Zertifikatskennung, Labor, Kalibrierdatum, Gültigkeit, Gerätebindung, Bereiche und Unsicherheiten sind `null`, obwohl der Schein zu diesem Zeitpunkt bereits eingelesen und gegen das Schema geprüft ist. |
| B4 | ebenda, Integritätsprobe mit eingebettetem Schlüssel | Core stellt fest, dass die Signatur intakt ist und nur der Unterzeichner fehlt. | Die Feststellung steht nur im Text des Befunds, nicht als Feld. Die GUI kann „intakt, Unterzeichner unbekannt“ nicht von „Signatur ungültig“ unterscheiden, ohne Texte zu parsen. |
| B5 | Schweregrade | `DCC_NO_TRUST_ANCHORS` und `DCC_UNTRUSTED_SIGNER` sind `error`. | Der Sitzungsstatus wird `invalid`, obwohl der Schein nur nicht prüfbar ist. Für Nutzer ist das das falsche Signal. |
| B6 | erklärte Stationsscheine | `dccHash`/`dccUrl` eines Stationszählers liest Core nur innerhalb von `verifySessionDCCs` aus dem Datensatz (`collectStationMeters`). | Ohne Richtlinie erfährt die GUI nicht einmal, dass für den eichrechtlich maßgeblichen Stationszähler ein Schein angegeben ist. Für Fahrzeugzähler liefert Core `dccHash`/`dccUrl` in `IEVMeasurementSeriesVerificationResult` und in `IMetrologicalBalance.calibration`. |

## 3. Vorschlag

### C1: Erklärte Scheine immer auswerten

Core wertet jeden Schein aus, den ein Datensatz nennt (`dccHash`, `dccUrl`, `dccXml`) oder
der als Begleitdatei vorliegt, auch ohne `dccTrust`. Eine fehlende Richtlinie zählt als
leere Schlüsselmenge. Es bleibt bei „kein Trust on First Use“: Ohne hinterlegten
Laborschlüssel wird ein Schein nie vertrauenswürdig.

### C2: Die Prüffragen getrennt beantworten

`IDCCVerificationResult` (und entsprechend `IVerificationReportDCCMeter`) beantwortet vier
Fragen getrennt, statt sie in `status` zu vermengen:

| Frage | Vorgeschlagenes Feld | Werte |
|---|---|---|
| Passt der Schein zur Angabe im Datensatz? | `binding` | `match`, `mismatch`, `undeclared` |
| Ist der Schein lesbar und schemagültig? | `schema` | `valid`, `invalid` |
| Ist die Signatur intakt? | `signature` | `intact`, `invalid`, `unsigned` |
| Stammt sie von einem hinterlegten Laborschlüssel? | `signer` | `trusted`, `unknown`, `noTrustAnchors` |

`trusted` bleibt das einzige Feld, das eine Kalibrierung als belegt ausweist, und ist nur
`true`, wenn alle vier Fragen positiv beantwortet sind und die weiteren Prüfungen
(Gültigkeit, Gerätebindung, Bereiche, Unsicherheit) bestehen.

### C3: Inhalte immer füllen, Herkunft kennzeichnen

Ist der Schein schemagültig, füllt Core die beschreibenden Felder immer (Kennung, Labor,
Daten, Gerätebindung, Bereiche, Unsicherheiten, Algorithmen), auch bei `signer: unknown`
oder `noTrustAnchors`. Ein zusätzliches Feld `contentBasis: "authenticated" | "unauthenticated"`
macht für jede Anzeige und jeden Bericht klar, ob diese Angaben belegt sind.

Ob Gültigkeit, Gerätebindung und Bereiche auf ungeprüften Inhalten berechnet werden, ist
zu entscheiden. Vorschlag: berechnen und mit `contentBasis` ausweisen, damit ein
abgelaufener oder fremder Schein auch ohne Schlüssel auffällt; in Entscheidungen fließen
sie nicht ein.

### C4: Schweregrade nach Bedeutung

| Fall | Schwere | Sitzungsstatus |
|---|---|---|
| keine Laborschlüssel (`signer: noTrustAnchors`) | `informational` | `not-evaluated` |
| Signatur intakt, Unterzeichner unbekannt | `warning` | `warning` |
| Signatur ungültig, Hash passt nicht, Schema ungültig | `error` | `invalid` |

### C5: Nur vertrauenswürdige Scheine in die Bilanz

Unverändert: Die DCC-gestützte GUM-Energiebilanz verwendet nur Scheine mit
`trusted: true`. `parseVerificationReport` weist eine Bilanz mit nicht vertrauenswürdigem
Schein heute schon ab ("without trusted DCC"); das bleibt so.

### C6: Erklärte Stationsscheine ausweisen

Core weist die erklärten Scheine aller Zähler einer Sitzung aus, also auch die der
Stationszähler (Zählerkennung, `dccHash`, `dccUrl`), unabhängig von C1. Damit kann eine
GUI zumindest sagen, dass ein Schein angegeben ist, selbst wenn ein Host C1 bewusst
abschaltet.

### C7: Berichtsversion bewusst wählen

Enthielte jeder Bericht mit erklärten Scheinen künftig einen DCC-Teil, würden aus heutigen
v4-Berichten v5-Berichte. Ein archiviertes Paket, mit dem neuen Core nachgerechnet, ergäbe
dann abweichende Befunde (`findingsMatch: false`), obwohl sich an den Messdaten nichts
geändert hat. Vorschlag:

- Die getrennten Felder aus C2 und C3 erscheinen in einer neuen Berichtsversion v6.
- v6 entsteht, sobald eine Sitzung erklärte Scheine hat, mit oder ohne Richtlinie.
  `policy.dccTrustSha256` ist bei fehlender Richtlinie der Hash der leeren Richtlinie,
  damit die Nachrechnung dieselbe Entscheidung reproduziert.
- Die Nachrechnung eines archivierten Pakets wählt die Version aus dem archivierten
  Bericht, sodass v1 bis v5 unverändert reproduzierbar bleiben.
- Das Entscheidungsprotokoll bekommt eine eigene Regel für die DCC-Prüfung je Zähler, mit
  Verweisen auf die vier Felder aus C2.

## 4. Was die GUI danach ändert

- Ist ein Schein nicht vertrauenswürdig, heißt der Block „Angaben des Kalibrierscheins,
  nicht authentifiziert“. Darunter steht der Grund aus `signer`/`signature` und, ob die
  Signatur selbst intakt ist.
- Die Gestaltung hebt sich klar vom geprüften Fall ab. Ein gefälschter Schein kann
  „Physikalisch-Technische Bundesanstalt“ als Labor eintragen; das darf nie wie eine
  Bestätigung aussehen. Die GUI kennzeichnet die Softwareidentität heute schon auf
  dieselbe Weise als Behauptung.
- Der Übergangshinweis aus Abschnitt 5 entfällt, sobald Core C1 und C6 liefert.

## 5. Übergang in ChargyGUI.TS 0.9.0

Bis Core das liefert, zeigt die GUI erklärte, aber ungeprüfte Scheine an, ausschließlich
aus dem, was Core 0.26.0 schon ausgibt, ohne den Schein selbst zu lesen:

- `declaredDCCs` sammelt `dccHash`/`dccUrl` der Fahrzeugzähler aus
  `IEVSessionVerificationResult` (Messreihen und Bilanz), `reportDeclaredDCCs` dasselbe aus
  den Bilanzen eines gespeicherten Berichts.
- `renderUnverifiedDCCNotice` sagt, dass die Scheine nicht geprüft wurden, weil keine
  Laborschlüssel hinterlegt waren, und dass die Angaben aus dem Datensatz stammen und nicht
  authentifiziert sind. Die Bezugsquelle erscheint als Text, nicht als Link.
- `EVSessionPanel` und `renderVerificationReview` zeigen diesen Hinweis, wenn Core keine
  DCC-Prüfung geliefert hat.

Grenze des Übergangs: Stationszähler fehlen, weil Core ihre erklärten Scheine ohne
Richtlinie nicht ausgibt (B6). Ein Datensatz mit Schein nur für den Stationszähler bleibt
deshalb bis C6 ohne Hinweis.

## 6. Offene Fragen an Core

1. Sollen ungeprüfte Inhalte (C3) im Bericht stehen, oder nur in der Live-Prüfung? Der
   Bericht ist ein Nachweis; mit `contentBasis` gekennzeichnet halte ich beides für
   vertretbar, aber es muss entschieden werden.
2. Reicht die Integritätsprobe mit eingebettetem Schlüssel für `signature: intact`, oder
   braucht es für XMLDSig ohne eingebetteten Schlüssel einen eigenen Wert
   (`notCheckable`)?
3. `dccUrl` bleibt ein Hinweis. Core lädt nichts nach; ob ein Host einen Schein von dort
   holt, entscheidet der Host mit seiner eigenen Transport-Richtlinie.
