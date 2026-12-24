# QR/PIN-Terminal betreiben

OpenClockwork 2.1.0 enthält Inkrement A von Issue #33: Team-Terminals können
Personalnummer und einen separaten achtstelligen PIN verwenden. RFID ist nicht
Bestandteil dieses Releases. Bestehende QR-Terminals bleiben beim Upgrade
QR-only. Solo erlaubt keine Terminalfunktionen. Die Leseberechtigungen für
Personaldaten aus 2.0.1 bleiben erhalten.

Das Upgrade von 2.0.1 ergänzt die Migration
`20260930090000_terminal_pin_credentials`. Bestehende Daten und angewandte
Migrationen bleiben erhalten; kein Seed, Reset oder Umschreiben früherer
Migrationen ist erforderlich. Die PIN-Aktivierung erfolgt erst nach Einrichtung
der getrennten Datenbankrollen und des unten beschriebenen Audit-Betriebs.
Siehe [Upgrade-Anleitung](../UPGRADING.md).

## Einrichtung und täglicher Ablauf

1. Für alle API-Instanzen dieselben unabhängigen Secrets bereitstellen:
   `TERMINAL_PIN_PEPPER` und `TERMINAL_AUDIT_KEY`, jeweils mindestens 32 Zeichen.
   Sie dürfen weder untereinander noch mit JWT-/QR-Secrets identisch sein.
   Für Produktion zuvor Rollen, Archiv und Aufbewahrung gemäß den folgenden
   Abschnitten einrichten und prüfen.
2. Unter Administration → Einstellungen → Terminals QR und/oder PIN aktivieren.
   Ein aktives Terminal benötigt mindestens eine Methode. Das Gerät wie bisher
   per kurzlebigem Pairing-Code unter `/kiosk/pair` koppeln.
3. Am Desktop oder auf einem breiten Tablet **Mitarbeiter → Name der Person →
   Konto & Zugang → Terminal-PIN verwalten** öffnen und **Neuen PIN erzeugen**
   wählen. HR sieht den PIN einmalig und übergibt ihn persönlich. Das Webpasswort
   wird im selben Profil separat verwaltet. Wird der PIN erneut erzeugt,
   verliert der vorherige seine Gültigkeit. Ein Direktlink zum Profil bietet auf
   einem kleinen Touchscreen **Am Desktop öffnen** und **Link kopieren** an.
4. Am Kiosk Personalnummer exakt einschließlich führender Nullen und PIN
   eingeben. Erst die anschließende ausdrückliche Bestätigung bucht.
   Bei aktiviertem Geofence muss der Kiosk eine frische gültige Position liefern.

Nach fünf Fehlversuchen innerhalb 15 Minuten wird der PIN für 15 Minuten
gesperrt. QR/Weblogin bleiben verfügbar. HR kann entsperren oder den PIN
deaktivieren. Reset, Deaktivierung, Gerätewiderruf und Methodenänderung
invalidieren noch nicht eingelöste Freigaben. Fehlermeldungen verraten keine
Mitarbeiteridentität. Eine falsche PIN entfernt die Gerätekopplung nicht.

Kiosk-Daten liegen nur kurz im Speicher. Nach Erfolg, Abbruch, Hintergrundwechsel
oder Timeout werden PIN, Name und Freigabe gelöscht. Bei unklarer Netzwerkantwort
zeigt der Kiosk einen unbestätigten Zustand: nur dieselbe Aktion mit derselben
Freigabe wiederholen. Eine Wiederholung erzeugt keine zweite Buchung. Nach Abbruch
zuerst den Buchungsstand prüfen; die fehlende Antwort beweist keine Nichtbuchung.
Es gibt kein Offline-Stempeln.

## Gestempelte Pausen und Zeitraster

HR aktiviert **Pausen am Terminal stempeln** im Arbeitszeitplan und weist ihn
den betreffenden Mitarbeiter:innen zu. Der Plan kann Sollstarts, feste
Pausenfenster und eine Kurzpause mit Toleranzen enthalten. In **Mitarbeiter →
Name der Person → Arbeitszeit** lässt sich ein Sollstart auswählen oder
**Arbeitsbeginn minutengenau übernehmen** aktivieren. Mit **Arbeitszeit speichern**
bestätigen. Die Einstellungen gelten ab der nächsten begonnenen Schicht.

Während einer offenen Schicht bietet die PIN-Anmeldung die passende
Pausenaktion neben dem Feierabend an. Beim QR-Ablauf wird die Aktion vor dem
Scannen gewählt. Unter **Buchen** zeigt **Terminalstempel** die erfassten und
bewerteten Zeiten. Zugeordnete Führungskräfte und HR finden die Nachprüfung
unter **Arbeitszeiten**. Dort können sie einen bewerteten Beginn bestätigen,
frühere Zeit anrechnen oder ein fehlendes Pausenende begründet ergänzen.

### Warum bietet der Kiosk keine Pausenaktion?

Ein fehlender automatischer Pausenabzug schaltet die Pausenaktion nicht frei.
Für flexible Pausen ohne automatischen Abzug die Abzugsregeln leer lassen und
im zugeordneten Arbeitszeitplan **Pausen am Terminal stempeln** separat
aktivieren. Wenn keine festen Pausenzeiten gewünscht sind, keine festen
Pausenfenster eintragen. Im Mitarbeiterprofil unter **Arbeitszeit** siehst du,
ob die Funktion im ausgewählten Plan (bei fehlender Zuordnung im Standardplan)
konfiguriert ist. Das ist keine Aussage über die aktuelle Schicht.

Nach dem Speichern mit einer frisch **am Terminal** begonnenen Schicht testen:
Eine schon offene Schicht erhält die dafür nötige Terminalaufnahme nicht
nachträglich. Tagesberechnung und Terminalregeln können nicht gleichzeitig
aktiv sein. Beim Wechsel zwischen diesen Modi gilt die neue Einstellung erst
ab dem nächsten lokalen Kalendertag; erst dann eine neue Schicht zum Testen
beginnen. Siehe [Gestempelte Pausen und Zeitraster](#gestempelte-pausen-und-zeitraster).

## Projekttätigkeiten am PIN-Terminal

Seit 2.4.0 kann HR unter **Terminals** für ein PIN-fähiges Gerät
**Tätigkeitsauswahl am Terminal erlauben** aktivieren. Aktive Projekte brauchen
eine Zuweisung zum Mitarbeiter, mindestens eine aktive Tätigkeit und dürfen
keinen Service-Auftrag enthalten. Zugeordnete Kunden müssen aktiv sein. Die
Projektliste zeigt nicht buchbare Projekte mit einem Grund an. Die Einstellung
ist standardmäßig ausgeschaltet.

1. Am Kiosk mit Personalnummer und PIN anmelden. Ein Projekt und die
   gewünschte Tätigkeit wählen. **Jetzt einstempeln** speichert die Buchung.
   Mit **Ohne Tätigkeit** ist das Einstempeln ohne Zuordnung möglich.
2. Während der Schicht erneut mit PIN anmelden, ein Projekt und eine Tätigkeit
   wählen und **Tätigkeit wechseln** bestätigen. Der bisherige Abschnitt
   endet zum Beginn des neuen. **Jetzt ausstempeln** bleibt direkt verfügbar.
   Während einer offenen gestempelten Pause steht der Wechsel nicht zur Verfügung.
3. Ohne offene Buchung speichert **Tätigkeitswahl übernehmen** die Auswahl.
   Beim nächsten Öffnen des Projekts schlägt der Kiosk die Tätigkeit vor,
   sofern sie noch buchbar ist. Eine Zeitbuchung entsteht erst mit der
   Bestätigung des Einstempelns.

Unter **Arbeitszeiten** sind die Buchungsabschnitte sichtbar. Die
Projektauswertung und ihr CSV enthalten die Tätigkeit für den jeweiligen
Abschnitt. Mit synthetischen Mitarbeitern lässt sich der Ablauf anhand der
[lokalen PIN-Testanleitung](LOCAL_PIN_DOCKER_TEST.de.md#projekt-und-tätigkeit-am-pin-terminal)
prüfen.

### Freiwillige Menge nach dem Wechsel oder Ausstempeln (2.9.0)

Standardmäßig aus. Vor der Aktivierung Zweck, Mitbestimmung, Zugriff und
Aufbewahrung klären: Mengen je Person können Leistungsdaten sein. Manager
oder HR aktivieren die Erfassung unter **Projekte** und hinterlegen eine
Einheit bei der Tätigkeit. Die Tätigkeitsauswahl am Kiosk muss aktiv sein.

Die bisherige Zeitbuchung steht **vor** der Mengeneingabe fest. Ein Wechsel
startet den nächsten Abschnitt ohne Lücke, **Jetzt ausstempeln** beendet
die Anwesenheit mit einem Tippen. Erst danach zeigt das Zahlenfeld für
maximal 30 Sekunden die beendete Tätigkeit, den Zeitraum und die Einheit.
Eine positive ganze Zahl bestätigen oder **Überspringen** wählen. Das
Terminal nicht mit offener Abfrage an die nächste Person übergeben.

Die einmalige Freigabe gehört nur zu diesem Gerät und Abschnitt. Ein neuer
PIN-Vorgang verwirft sie. Abbruch, Ablauf oder ein Netzwerkproblem machen
die Zeitbuchung nicht rückgängig. Im Zweifel die Menge im Eintragseditor
prüfen, **nicht erneut stempeln**. Anfragen und Antworten des Kiosks nicht
protokollieren. Auch exportierte Kundendateien zugriffsgeschützt behandeln.

## Datenbankrechte und Audit

Migrationen mit einer eigenen Owner-Rolle ausführen. Die API verwendet eine
getrennte Runtime-Rolle ohne Objektbesitz, Rollenmitgliedschaften oder
Superuser-Rechte. Das Rollenwerkzeug benötigt einen ausreichend privilegierten
Administrationszugang für `CREATE/ALTER ROLE` einschließlich der gesetzten
Rollenattribute; Tabellenbesitz oder `CREATEROLE` allein genügt dafür nicht in
jeder PostgreSQL-Umgebung. Dieser Zugang gehört ausschließlich in den
Migrations-/Administrationsjob, niemals in die API. Nach jeder Migration
die Tabellenrechte erneut einrichten. Das Runtime-Passwort muss mindestens
20 Zeichen enthalten. Die Werte als geschützte Umgebungsvariablen bereitstellen:

```sh
DATABASE_URL="${MIGRATION_DATABASE_URL:?Migrationszugang bereitstellen}" \
TERMINAL_RUNTIME_DB_PASSWORD="${TERMINAL_RUNTIME_DB_PASSWORD:?Runtime-Passwort bereitstellen}" \
node ops/configure-terminal-runtime.mjs
```

Das Werkzeug erzeugt standardmäßig `openclockwork_runtime`, gibt normale
Anwendungs-CRUD-Rechte und beschränkt `TerminalAuditEvent` auf SELECT/INSERT.
Die API-Verbindung muss danach den Runtime-Benutzer verwenden. Vor Produktions-
einführung die tatsächlichen Rechte einschließlich PUBLIC-Grants prüfen.
Die Produktions-API verweigert den Start mit aktiven PIN-Secrets, wenn die
Audit-Rechte oder Rollentrennung unsicher sind. Das optionale
`docker-compose.terminal-pin.yml` trennt Migrationsjob und API-Start; es setzt
`MIGRATION_DATABASE_URL`, Runtime-Passwort und unabhängige PIN-/Audit-Secrets
voraus. Die aktuelle Fassung nur mit passender Produktions-Compose-Datei und
`OPENCLOCKWORK_VERSION=2.10.0` kombinieren. Vor dem Start
[Upgrade und Rückkehr](../UPGRADING.md#required-for-2100) lesen. Für die
[Neuinstallation](INSTALLATION.md#production-installation-step-by-step) das PIN-Overlay
**anstelle** des reinen Runtime-Overlays wählen. Bei bestehenden Installationen
keine neuen Profilwerte übernehmen. Schlüsselrotation und Notfallverfahren
stehen im [Betriebshandbuch](ACCESS_OPERATIONS.md). Das Overlay
ersetzt den Migrationsstart in der API durch den getrennten Job. `DATABASE_URL`
verwendet danach den Runtime-Benutzer mit demselben Passwort, das
`TERMINAL_RUNTIME_DB_PASSWORD` für die Rolleneinrichtung bereitstellt.
Der Basisstack bleibt bei QR-Authentifizierung. Die PIN-Anmeldung wird mit dem
Overlay und der dazugehörigen Einrichtung aktiviert.
UPDATE/DELETE werden zusätzlich durch einen Trigger verweigert. Owner, Backup-
und Wartungszugriff müssen organisatorisch getrennt bleiben.

HR kann den gefilterten Verlauf in der Terminalverwaltung lesen. Ereignisse
enthalten Methode, Ergebnis, Serverzeit, bekannte Mitarbeiter-/Aktor-IDs und
Terminal-/Gerätebezug. Sie enthalten keine PINs, Personalnummern, JWTs oder Grants.
Historische Audit-Ereignisse bleiben beim Löschen eines Terminals erhalten.

Die Ereignisse bilden eine fortlaufende HMAC-SHA-256-Kette mit eigenem Key und
kanonischem Payload. Export und Prüfung benötigen alle historischen Audit-Keys:

```sh
node ops/terminal-audit.mjs export /secure-export/audit-2026-09-30.json
node ops/terminal-audit.mjs anchor /secure-export/audit-2026-09-30.json /independent-archive/anchor-2026-09-30.json
node ops/terminal-audit.mjs verify /secure-export/audit-2026-09-30.json /independent-archive/anchor-2026-09-30.json
```

`DATABASE_URL`, `TERMINAL_AUDIT_KEY`, `TERMINAL_AUDIT_KEY_VERSION` und optional
`TERMINAL_AUDIT_PREVIOUS_KEYS` über geschützte Umgebungsvariablen bereitstellen.
Exporte enthalten personenbezogene Verweise und benötigen Zugriffsschutz.
Dateien werden nie überschrieben. Die Prüfung erkennt geänderte Felder,
Kettenlücken, falsche Signaturen und Kürzungen gegenüber dem unabhängigen Anker.

Ein externer Anker muss außerhalb von App/DB unveränderlich aufbewahrt werden,
etwa in einem getrennt administrierten Retention-Archiv. Das lokale Dateiverfahren
ist ein Prüfadapter; Dateirechte allein bieten keine WORM-Garantie. Betreiber
legen Speicherziel, Key-Zugriff, regelmäßigen Export, Überwachung, Aufbewahrung
und Wiederherstellungsprüfung vor dem produktiven PIN-Einsatz fest. Die lokale
Nutzerabnahme und die Veröffentlichung von 2.1.0 ersetzen diese
installationsbezogene Konfiguration und Prüfung nicht. Ereignisse seit dem
letzten externen Anker sind ein verbleibendes Manipulationsfenster. Kein
automatischer Audit-Purge ist konfiguriert. Eine Löschung erfordert separate
Wartungsrechte und eine dokumentierte Archivgrenze.

## Schlüsselwechsel, Backup und Rückfall

PIN-Pepper versionieren über `TERMINAL_PIN_PEPPER_VERSION`. Bei Rotation den
alten Pepper zeitweise in `TERMINAL_PIN_PREVIOUS_PEPPERS` als JSON-Map halten;
alle API-Instanzen müssen dasselbe Keyset haben. PIN-Hashes lassen sich ohne
Klartext nicht offline auf einen neuen Pepper umrechnen: HR muss PINs neu vergeben,
bevor alte Keys entfernt werden. Ein verlorener Pepper erfordert Neuvergabe.
Fehlender Audit-Key oder Pepper verhindert PIN-Aktivierung; Legacy-QR bleibt
ohne neue Secrets nutzbar.

Audit-Key versionieren über `TERMINAL_AUDIT_KEY_VERSION`; alte Audit-Keys für
Verifikation in geschütztem Schlüsselarchiv behalten. `TERMINAL_AUDIT_PREVIOUS_KEYS`
wird nur vom Export-/Prüfwerkzeug gelesen. PIN-/Audit-Keys getrennt von DB-Backups
sichern und Wiederherstellung zusammen mit dem letzten unabhängigen Anker testen.
TLS und ein gehärteter Kiosk bleiben notwendig; ein gestohlenes Gerätetoken kann
ein Gerät imitieren. Browser-GPS ist kein fälschungssicherer Anwesenheitsnachweis.

Rückfall: in HR PIN deaktivieren, QR ausdrücklich aktivieren und Kiosk prüfen.
Schema und Audit bleiben erhalten. Keine destruktive Down-Migration und kein
ungeprüfter Rücksprung auf alte Binaries. Tablet/Safari/PWA, Sleep/Resume,
Netzverlust, GPS und schnelle Mitarbeiterwechsel müssen auf der Zielhardware
abgenommen werden; lokale Chromium-Tests ersetzen diese Betriebsabnahme nicht.

## Optional ab 2.10: Archivsignatur mit ML-DSA-65

Die HMAC-v1-Kette und der unabhängig aufbewahrte Anker bleiben verpflichtend,
wo das PIN-Audit eingesetzt wird. Die zusätzliche Signatur ist ein separater
Offline-Nachweis für **genau einen** Archivstand. Sie verschlüsselt nichts,
belegt weder den tatsächlichen Signaturzeitpunkt noch die Richtigkeit einer
Buchung und ist keine qualifizierte Signatur. Bei Ausfall des Signierers bleibt
der PIN-Betrieb mit funktionsfähigem Pflichtaudit unabhängig; ein Archiv im
Pflichtprofil ist dann **nicht freigegeben**.

1. Auf einem abgetrennten Archivsystem Node 20+ und OpenSSL ab 3.5 mit
   ML-DSA-65 bereitstellen. Optional `OCW_OPENSSL` auf den geprüften absoluten
   Binärpfad setzen. `node ops/terminal-archive.mjs provider` prüft die
   Anbieterangabe, eine echte Signatur und Gegenprüfung die Funktion.
   Grundprinzip: [FIPS 204](https://csrc.nist.gov/pubs/fips/204/final),
   [OpenSSL ML-DSA](https://docs.openssl.org/3.5/man7/EVP_SIGNATURE-ML-DSA/).
2. Den Archivschlüssel **nicht** in API, DB, CI oder Archiv erzeugen oder
   ablegen. Ein Beispiel für einen getrennten, verschlüsselten Offline-Schlüssel
   mit interaktiver Passphrase (in einem neuen privaten Verzeichnis):

```sh
umask 077
openssl genpkey -algorithm ML-DSA-65 -aes-256-cbc -out signing.pem
openssl pkey -in signing.pem -pubout -out verification.pem
openssl dgst -sha384 verification.pem
```

3. Die Installations-UUID aus dem bestätigten Betriebsinventar bzw.
   `SELECT "installationId" FROM "SecurityPolicy" WHERE id=1` unabhängig
   bestätigen. Vor dem Archivtransfer `OCW_EXPECTED_INSTALLATION` und
   `OCW_ARCHIVE_TRUST` (absoluter Pfad zu einer getrennt verwalteten,
   schreibgeschützten JSON-Datei) auf dem Prüfgerät festlegen. Das Vertrauen
   niemals aus dem zu prüfenden Paket übernehmen. Das Feld `sha384` ist der
   hexadezimale SHA-384-Wert der **exakten** öffentlichen PEM-Datei.
   Platzhalter ersetzen:

```json
{
  "format": 1,
  "installation": "<installations-uuid>",
  "database": "<ursprungsdatenbank>",
  "minimumSequence": "1",
  "keys": [{
    "id": "signer-1",
    "state": "active",
    "notBefore": "2026-01-01T00:00:00Z",
    "notAfter": "2028-01-01T00:00:00Z",
    "publicKey": "/trust/verification.pem",
    "sha384": "<96-kleinbuchstaben-hexzeichen>"
  }]
}
```

4. Den bestehenden Audit-Export und den zugehörigen extern gesicherten
   Anker **bytegenau** übertragen. Vor dem Signieren vollständige HMAC-Schlüssel
   getrennt bereitstellen (`TERMINAL_AUDIT_KEY`, Version, bei Bedarf
   `TERMINAL_AUDIT_PREVIOUS_KEYS`, hierfür auch `_FILE`, oder den verwalteten
   Ring). Auf dem Signiersystem `OCW_ARCHIVE_PRIVATE_KEY` und für einen
   verschlüsselten Schlüssel `OCW_ARCHIVE_PASSPHRASE_FILE` als absolute Pfade
   auf getrennte 0600-Dateien setzen. Den Signierschlüssel separat sichern.
   Ein Ausgabeordner darf noch nicht existieren.

```sh
node ops/terminal-archive.mjs sign snapshot.json anchor.json proof signer-1
node ops/terminal-archive.mjs verify snapshot.json anchor.json proof
node ops/terminal-archive.mjs audit snapshot.json anchor.json proof
node ops/terminal-archive.mjs legacy snapshot.json anchor.json
```

- `sign` prüft Kette und exakte Bindung, signiert ein kanonisches,
  versioniertes Manifest und prüft das Ergebnis mit dem unabhängigen
  öffentlichen Schlüssel. Nur `manifest.json` und `signature.bin` gehören
  in `proof`. Export und Anker sind sensible Daten. Export, Signatur,
  Vertrauensbasis, unabhängigen Anker und Prüfprotokoll getrennt geschützt,
  unveränderlich und mit angemessener Aufbewahrung sichern.
- `verify` verwendet **kein HMAC-Geheimnis**. Es bestätigt nur Signatur
  und genaue Bindung von Format, Installation, Zweck, Datenbank, Sequenz,
  Kopf und beiden Dateidigesten. `chain: not-checked` und
  `requiredProfile: false` sind dabei beabsichtigt.
- `audit` ist die Gesamtprüfung inklusive HMAC-Historie. Bei Pflichtprofil
  ausschließlich deren Erfolg mit `requiredProfile: true` akzeptieren.
  `legacy` dokumentiert ältere unsignierte Bestände als `signature: absent`.
  Ein älterer gültiger Anker kann ein Präfix einer längeren Kette belegen,
  aber keine Signatur der Fortsetzung. Fehlende Signatur, unbekannter
  Anbieter, falscher Kontext, gesperrter Schlüssel oder ein geändertes Byte
  stoppen die Pflichtprüfung. Keine automatische Rückstufung.
- Beim Wechsel eine zweite unabhängig bestätigte Schlüssel-ID verwenden.
  Pro gültigem Stand die von `audit` ausgegebenen SHA-384-Werte
  `retention.manifest` und `retention.signature` unabhängig archivieren.
  Alte Schlüssel auf `state: retired` stellen und nur die bestätigten
  Wertepaare als `retained: [{"manifest":"…","signature":"…"}]` der
  Vertrauensdatei hinzufügen. Für abgelaufene Schlüssel gilt dieselbe
  Nachweispflicht. `revoked` blockiert die Verifikation; Vorfälle gesondert
  bewerten. Eine selbst angegebene Uhrzeit ersetzt keinen Zeitstempel.
  Den Mindeststand pro Prüfauftrag extern vorgeben, um alte, ansonsten
  gültige Stände nicht mit der aktuellen Historie zu verwechseln.
- Wiederherstellung im isolierten Prüfnetz: zuerst die alte Generation mit
  unabhängiger alter Zuordnung und ihren HMAC-Versionen prüfen, anschließend
  den neuen Export mit neuem Anker und neuer ID. Nur öffentliche Daten zur
  reinen Signaturprüfung herausgeben. Prüfende brauchen den privaten
  Signierschlüssel nie.
