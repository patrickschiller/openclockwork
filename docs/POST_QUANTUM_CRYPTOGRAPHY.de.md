# Post-Quanten-Kryptografie in OpenClockwork

[English](POST_QUANTUM_CRYPTOGRAPHY.md) · [Installation](INSTALLATION.md) · [Umstieg von 2.9.0](../UPGRADING.md#required-for-2100)

**Technische Referenz für Open-Source-Projekte · Version 2.10.0**

Eine Mitarbeiterin übermittelt einen Nachweis an die Personalabteilung. Über
welche Verbindung läuft das Dokument? Wer kann eine kopierte Datei lesen?
Wie prüft ein Dritter Jahre später, ob ein archiviertes Protokoll verändert
wurde? Das sind drei verschiedene Aufgaben. Für jede braucht man andere
Schlüssel, andere Zugriffsrechte und einen eigenen Test.

OpenClockwork unterstützt zwei **optionale** Post-Quanten-Verfahren:
einen hybriden Schlüsselaustausch für TLS 1.3 und digitale Signaturen für
ausgewählte Terminal-Audit-Archive. Die Installation als Ganzes ist damit
nicht „quantensicher“. Die folgende Übersicht beschreibt den ausgelieferten
Code, keine Zertifizierung und keine Messung einer fremden Installation.

## 1. Entscheidungen auf einen Blick

| Prozess | Verfahren | Wofür es eingesetzt wird | Was nach dem Update gilt |
| --- | --- | --- | --- |
| HTTPS, WSS, ERP über HTTPS | X25519 + ML-KEM-768 | Gemeinsames Geheimnis für die TLS-Verbindung | Bestehender Proxy bleibt maßgeblich; pro Verbindung prüfen |
| Übertragene Inhalte | Ausgehandelte TLS-Verschlüsselung, z. B. AES-GCM | Vertraulichkeit und Integrität der TLS-Datensätze | Kein erzwungener Wechsel aller Cipher Suites |
| Hochgeladene Belege | AES-256-GCM und AES-256-KW | Datei schützen, Dateischlüssel getrennt verwalten | Eigene Aktivierung; Altbestand gesondert migrieren |
| Sicherung | Verschlüsseltes restic-Repository | PostgreSQL, Belege und Wiederherstellungsnachweis gemeinsam absichern | Betriebsverfahren, kein automatisch laufender Sicherungsauftrag |
| Passwörter und PINs | Argon2id; PIN zusätzlich mit HMAC-SHA-256 vorbereitet | Nicht umkehrbarer Prüfwert statt lesbarer Zugangsdaten | Neue Passwörter direkt, geeignete bcrypt-Bestände erst nach erfolgreicher Anmeldung |
| Persönliche Anmeldung | WebAuthn mit Nutzerverifikation | Besitz und Freigabe eines registrierten Passkeys prüfen | Optionaler zweiter Faktor zum Passwort |
| Sitzungen und Kiosk | HS256, Zufallstoken, zweckgebundene HMAC-Nachweise | Berechtigungen prüfen, erneuern und widerrufen | Geschütztes Browserprofil separat aktivieren |
| Terminalprotokoll | Verkettete HMAC-SHA-256-Werte und externer Anker | Reihenfolge und Übereinstimmung mit einem früheren Stand prüfen | Laufende Kette bleibt bestehen |
| Festgeschriebenes Archiv | ML-DSA-65 über ein exakt definiertes Manifest | Öffentliche Prüfung ohne Herausgabe des geheimen HMAC-Schlüssels | Optionaler, getrennter Offline-Schritt |
| API- und Web-Image | OCI-Digests, Cosign, Herkunftsnachweis und SPDX | Identität des Release-Prozesses und Inhalt des Paars prüfen | Klassische Lieferkettensicherheit, keine ML-DSA-Images |

Nur die erste und die vorletzte Zeile enthalten hier einen neuen
Post-Quanten-Baustein. Eine Signatur macht eine Datei nicht geheim. Ein
Passworthash ist kein Datenverschlüsselungsschlüssel.

## 2. Eine Verbindung aufbauen: X25519MLKEM768

### Warum diese Stelle zuerst?

Eine verschlüsselte Übertragung lässt sich heute aufzeichnen. Besonders bei
lange schutzbedürftigen Dokumenten möchte man verhindern, dass ein späterer
technischer Fortschritt aufgezeichnete Verbindungen lesbar macht. Deshalb
setzt das Referenzprofil am **Schlüsselaustausch** an. „ML“ steht für
*Module Lattice*, nicht für maschinelles Lernen. Ein *Key Encapsulation
Mechanism* (KEM) vereinbart ein gemeinsames Geheimnis. Er ist kein
Dateiformat und verschlüsselt nicht die PDF.

### Was passiert beim Verbindungsaufbau?

1. Ein geeigneter Client bietet die hybride Gruppe an. Für diese Gruppe
   enthält sein TLS-Schlüsselanteil einen temporären öffentlichen
   ML-KEM-Schlüssel und einen X25519-Anteil.
2. Wählt der TLS-Endpunkt die Gruppe aus, kapselt er ein Geheimnis für
   diesen öffentlichen Schlüssel und liefert Kapsel sowie eigenen
   X25519-Anteil. Der Client entkapselt mit seinem temporären privaten Schlüssel.
3. Die TLS-Implementierung kombiniert die beiden Beiträge nach dem Standard.
   Ihr Schlüsselplan leitet die Verkehrsschlüssel ab. Der Webserver
   authentisiert sich getrennt mit seinem Zertifikat. Die Anwendung
   implementiert weder KEM noch Kombinationsregel selbst.
4. Eine ausgehandelte symmetrische AEAD-Suite schützt die eigentlichen
   Daten. Der Proxy entschlüsselt sie für die Weiterleitung. Damit endet
   der Schutz dieses TLS-Abschnitts. Bei WSS gilt das auch für den
   WebSocket nach dem HTTP-Upgrade.

Das Profil nutzt die standardisierte Kombination aus klassischem X25519
und ML-KEM-768, statt ein eigenes Protokoll einzuführen. Die 768 ist die
Bezeichnung eines Parametersatzes, keine mit der AES-Schlüssellänge
vergleichbare Bitangabe. Der Wechsel schreibt keine neuen Zertifikate vor
und stellt ihre Signaturen nicht automatisch um.

[Hybridgruppen in RFC 10024](https://www.rfc-editor.org/rfc/rfc10024.html) ·
[TLS 1.3, RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html) ·
[ML-KEM, NIST FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)

### Wie lässt sich eine Behauptung über TLS belegen?

| Profil | Erlaubt | Zulässige Aussage |
| --- | --- | --- |
| Bestehende Installation | Konfiguration des Betreibers | Ohne Messung ist die Gruppe unbekannt. |
| Pilot | Hybrid, klassisches X25519 oder P-256; auch TLS 1.2 | Nur Verbindungen mit bestätigter Hybridgruppe zählen. |
| Strikt | TLS 1.3 und ausschließlich X25519MLKEM768 | Ein rein klassischer Client muss am geprüften Endpunkt abgewiesen werden. |

Im Pilotprofil sind Verantwortlichkeit und Ablaufzeit Pflicht, maximal 90
Tage. Nach Fristablauf stoppt der Pilot. Strikt erfordert die ausdrückliche
Freigabe der benötigten Clients. Die Vorlage deaktiviert Tickets,
Sitzungscache und frühe Daten. Nach einer Umstellung sind
Wiederverbindungen gesondert zu prüfen.

Für einen **eigenen, freigegebenen Testendpunkt** mit passender OpenSSL-Version
und vertrauenswürdigem Zertifikat, jeweils beim entsprechenden Profil:

```sh
node ops/tls-probe.mjs baseline time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs pilot    time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs strict   time.example.test 443 --owned-endpoint
```

Der Name ist ein Platzhalter. Als Beleg dienen erfolgreiche Identitätsprüfung,
TLS-Version, wirklich gewählte Gruppe, Verbindungsart und die erwartete
Ablehnung der klassischen Gegenprobe. Ein Schloss im Browser, ein bestimmter
AES-Name oder die OpenSSL-Versionsnummer genügen nicht. Das Messwerkzeug
repräsentiert seinen eigenen Client, nicht automatisch ein iPad.
CDN, Reverse Proxy, interne Web-/API-Verbindung und PostgreSQL müssen
getrennt bewertet werden. Auf einem einzelnen Host kann intern HTTP über
ein isoliertes Docker-Netz laufen. Dafür gibt es keinen TLS-Nachweis.

[Profilstart](../ops/tls/start.sh) · [Proxy](../ops/tls/edge.conf.template) ·
[Messprogramm](../ops/tls-probe.mjs) · [Betriebsanleitung und Rückweg](HYBRID_TLS.md)

## 3. Einen Beleg speichern: AES-256-GCM und AES-256-KW

Die Verbindung ist beendet, der Nachweis liegt noch auf dem Server. Wer
nur das Belegverzeichnis oder dessen Sicherung erhält, soll die Originaldatei
nicht lesen können. Der Anwendungsserver selbst kann berechtigte Downloads
entschlüsseln. Das ist **keine Ende-zu-Ende-Verschlüsselung** und kein
Schutz gegen einen Angreifer mit Kontrolle über den laufenden Server und
dessen Schlüssel.

```mermaid
flowchart LR
  A[Upload nach Rechteprüfung] --> B[AES-256-GCM]
  D[Zufälliger Dateischlüssel DEK] --> B
  M[Installations- und Belegdaten als AAD] --> B
  B --> F[Datei: Nonce, Chiffrat, Tag]
  D --> W[AES-256-KW]
  K[Separater Hauptschlüssel KEK] --> W
  W --> DB[Datenbank: geschützter DEK, KEK-Version, Format]
```

- **Daten:** Das Format `aes256gcm-kw-v1` nutzt pro Objekt einen neuen,
  zufälligen 32-Byte-Schlüssel (DEK), eine 12-Byte-Nonce und einen
  16-Byte-Authentifizierungstag. Eine Nonce darf unter demselben Schlüssel
  nie wiederverwendet werden. Die Datei wächst um 28 Byte. Das fachliche
  Limit von 10 MiB gilt für das Original.
- **Kontext:** Die zusätzlichen authentifizierten Daten (AAD) binden Zweck,
  Format, Installation, Antrag, Beleg, hochladendes Konto, Größe, MIME-Typ
  und Dateiname an das Objekt. Der Server rekonstruiert sie in fester
  Reihenfolge. Die AAD sind **nicht** verschlüsselt. Metadaten in PostgreSQL
  bleiben sichtbar. Ein anderer Antrag muss die Prüfung scheitern lassen.
- **Schlüssel:** Ein separat verwahrter 256-Bit-Schlüssel (KEK) schützt den
  DEK mit AES Key Wrap. Die Datenbank enthält den 40 Byte langen geschützten
  DEK, die KEK-Version und das Format. Der KEK gehört nicht daneben.
  ML-KEM ist für diesen lokalen Vorgang nicht nötig: Es gibt keinen
  entfernten Empfänger, mit dem erst ein Geheimnis vereinbart werden muss.
- **Lesen:** Die aktuelle Berechtigung und die Integrität des gesamten
  Objekts müssen stimmen, bevor der erste Bytebereich ausgegeben wird.
  Fehlt ein Schlüssel oder ist der Tag falsch, gibt es keinen Download.
  Klartext wird nur bei ausdrücklich als `plain-v1` geführten Altdateien
  akzeptiert, nicht als Ersatz nach einem Entschlüsselungsfehler.

Bei einem regulären KEK-Wechsel kann man den DEK neu verpacken, ohne die
Datei zu ändern. Bei möglicher Offenlegung des DEK reicht das nicht: Eine
neue Verschlüsselung mit frischem Schlüssel und frischer Nonce ist nötig.
Alte Kopien werden dadurch nicht zurückgerufen. Die Migration bestehender
Belege ist ein eigener, wiederanlaufbarer Wartungsschritt mit Inventur,
Platzprüfung, gesicherter Ausgangslage und Inhaltskontrolle.

[AES-GCM, NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final) ·
[Key Wrapping, NIST SP 800-38F](https://csrc.nist.gov/pubs/sp/800/38/f/final) ·
[Implementierung](../apps/api/src/app/security/envelope.ts) ·
[Migration](../ops/attachment-migration.ts) · [Betrieb](SECURITY_OPERATIONS.md)

## 4. Wiederherstellen: Verschlüsselung ist nur die halbe Arbeit

OpenClockwork verschlüsselt nicht automatisch die gesamte Datenbank.
Arbeitszeiten, Namen und Antragsmetadaten benötigen weiterhin geeignete
Zugriffskontrollen und geschützte Datenträger. Ein Datenbank-Dump kann
Vertrauliches enthalten, auch wenn jeder Beleg verschlüsselt ist.

Das Sicherungswerkzeug nutzt **restic 0.20.0** und die PostgreSQL-16-Clients.
Restic hat sein eigenes Repository-Format mit AES-256-CTR und Poly1305-AES
für die geschützten Daten. Es verwendet hier weder das Belegformat noch
ML-KEM. Der Betreiber verwahrt das Repository-Passwort, die historischen
Anwendungsschlüssel und die private Konfiguration getrennt.

1. Schreibzugriffe anhalten. Die Zuordnung von Datenbank, Belegbestand,
   Image-Digests, Schlüsselständen und externer Konfiguration festhalten.
2. Den PostgreSQL-Dump direkt in restic streamen, keine ungeschützte
   Dump-Datei erzeugen. Einen leeren Belegbestand ausdrücklich dokumentieren.
3. Die vollständigen Snapshot-IDs in einem verschlüsselten Manifest
   zusammenführen. Erst nach erfolgreicher Prüfung gilt der Nachweis für
   diese Generation. Einzelne Snapshots oder `latest` sind kein Ersatz.
4. In ein leeres isoliertes Ziel zurücksichern. Schlüsselzuordnung,
   Rechte, Beleginhalt, offene Timer und externe Audit-Anker prüfen.
   Vor Wiederfreigabe spätere Änderungen, Löschungen und Sperren abgleichen.

Das Verfahren plant selbst keine Sicherungen. Eine alte Sicherung ist nur
nutzbar, wenn die zugehörigen Schlüssel noch verfügbar sind. Der Wechsel
zurück auf alte Container stellt weder alte Dateiformate noch alte
Passwortprüfwerte wieder her.

[Restic-Format](https://restic.readthedocs.io/en/stable/100_references.html) ·
[Sicherungscode](../ops/security-backup.mjs) ·
[Probe mit zwei Generationen](../ops/security-backup-smoke.mjs) ·
[Wiederherstellungsanleitung](SECURITY_OPERATIONS.md#encrypted-generations-and-isolated-recovery)

## 5. Konten schützen: Prüfwerte, Passkeys und Sitzungen

### Passwort und Terminal-PIN

Für neue Passwörter speichert die Anwendung **Argon2id** mit einem
zufälligen 16-Byte-Salt, 19.456 KiB Speicher, zwei Durchläufen und
Parallelität eins. Der Salt ist nicht geheim. Solche Parameter sind eine
Ausgangskonfiguration, kein universeller Wert: Speicherbudget und Wartezeit
bei gleichzeitigen Anmeldungen im limitierten Container messen.
Die Anwendung begrenzt die gleichzeitig laufenden Berechnungen.

Ein alter bcrypt-Prüfwert wird erst nach einer vollständig erfolgreichen
Anmeldung einschließlich nötiger Faktoren bedingt ersetzt. Bei 72 oder
mehr UTF-8-Bytes und anderen mehrdeutigen Eingaben ist eine kontrollierte
Neuvergabe nötig. Die Anwendung schneidet kein Passwort still ab. Eine
gleichzeitige Sperre oder Passwortänderung darf nicht überschrieben werden.

Eine kurze PIN ist ein anderer Anwendungsfall. Die API bereitet die PIN
mit einem zweckgebundenen HMAC-SHA-256 und einem separaten, versionierten
Geheimnis (Pepper) auf. Erst dann erzeugt sie den Argon2id-Prüfwert.
Gerätebindung, Versuchsbegrenzung und Sperren bleiben nötig. Die PIN ist
kein Ersatz für ein Webpasswort.

[Argon2, RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html) ·
[OWASP: Passwortspeicherung](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) ·
[Passwörter](../apps/api/src/app/security/passwords.ts) ·
[PIN-Verarbeitung](../apps/api/src/app/terminals/terminal-pin.service.ts)

### Persönlicher Passkey

In 2.10.0 ist der Passkey **ein zweiter Faktor zum Passwort**. Eine Anmeldung
allein mit Passkey ist nicht enthalten. Im geschützten Browserprofil prüft
der Server die einmalige Challenge, den erwarteten Ursprung (Origin), die
Kennung der Website (RP-ID), das Konto und die Nutzerverifikation. Die
Anwendung erhält keinen Fingerabdruck. Der Authenticator bestätigt die
Freigabe, etwa per Touch ID, Gerätecode oder Sicherheitsschlüssel. Ein
Anbieter kann Passkeys zwischen persönlichen Geräten synchronisieren.

Die Registrierung wirkt sofort, beendet bestehende Sitzungen und ersetzt
frühere Ersatzcodes. Ein gültiges Passwort mit einem unbenutzten Ersatzcode
berechtigt nur zur Registrierung eines Ersatzfaktors. Vor einer Pflicht
für HR oder Solo-Inhaber den Ersatzweg prüfen. Auf gemeinsam genutzten
Demokonten keine persönlichen Faktoren registrieren.

[WebAuthn, W3C](https://www.w3.org/TR/webauthn-3/) ·
[Faktorprüfung](../apps/api/src/app/security/factors.service.ts) ·
[Wiederherstellung](ACCESS_OPERATIONS.md#passkeys-and-replacement-access)

### Browser, Geräte und QR

- Ein JWT mit **HS256** ist authentifiziert, nicht geheim. Keine vertraulichen
  Nutzdaten hineinlegen. Im geschützten Profil hält die Web-App das kurze
  Zugriffstoken im Arbeitsspeicher. Die Erneuerung nutzt ein rotierendes
  Secure-, HttpOnly- und SameSite=Strict-Cookie. Exakte Origin-Prüfung,
  aktionsgebundene CSRF-Nachweise und serverseitiger Widerruf ergänzen es.
- Der Kiosk besitzt eine eigene Geräteberechtigung. Bei der Übernahme
  bestätigt dieselbe installierte App zuerst den Empfang des Gerätecookies.
  Erst dann wird der alte lokale Wert entfernt. Ein Safari-Tab und eine
  installierte App können getrennte Speicher haben.
- Der QR-Inhalt trägt einen kurzlebigen Zufallswert, abgeleitet mit
  HMAC-SHA-256 aus einem terminal- und tagesgebundenen Schlüssel sowie
  frischem Zufall. Die API prüft die gespeicherte Challenge, ihre Gültigkeit
  und die Buchungsregeln. HMAC allein verhindert keine Wiederholung.

[HS256, RFC 7518](https://www.rfc-editor.org/rfc/rfc7518.html) ·
[Cookie-Vertrag](../apps/api/src/app/security/browser-cookies.ts) ·
[Geräteübernahme](../apps/web/src/api/terminal-device.ts) ·
[QR-Implementierung](../apps/api/src/app/terminals/terminals.service.ts)

## 6. Ein Terminal-Audit unabhängig prüfen: ML-DSA-65

Ein lokaler Dienst schreibt laufend Ereignisse. Eine externe Prüferin soll
später einen abgegrenzten Archivstand kontrollieren können, ohne die
geheimen Betriebsschlüssel zu erhalten. OpenClockwork trennt drei Aussagen:

| Nachweis | Was der Prüfer erfährt | Grenze |
| --- | --- | --- |
| HMAC-SHA-256-Kette | Sequenz, Vorgänger und kanonische Ereignisse passen mit den jeweiligen Schlüsselversionen zusammen. | Wer den geheimen Prüfschlüssel besitzt, kann auch MACs erzeugen. |
| Separat aufbewahrter Anker | Ein bestimmter Kettenkopf und Snapshot wurden extern festgehalten. | Ein alter, gültiger Anker belegt nicht das aktuelle Ende. |
| Abgetrennte ML-DSA-65-Signatur | Ein vertrauenswürdiger Signaturschlüssel hat genau das rekonstruierte Manifest signiert. | Die Signatur verschlüsselt nicht und beweist weder korrekte Arbeitszeiten noch eine amtliche Zeitmarke. |

Beim Export werden die ursprünglichen Bytes des Snapshots und des
passenden Ankers erhalten. Das separate Werkzeug prüft beim Signieren
die Kette und verlangt eine exakte Übereinstimmung. Das Manifest enthält
Format und Zweck, Installations- und Datenbankbezug, Algorithmus,
Schlüsselkennung, Zeitangabe, Sequenz und Kettenkopf sowie je einen
SHA-384-Digest der beiden Dateien. Der Signaturdienst signiert die
festgelegte Bytefolge des **Manifests** mit ML-DSA-65 über OpenSSL.
Die API benötigt den privaten Archivschlüssel nicht.

Zur Prüfung den öffentlichen Schlüssel und seine Gültigkeitsregeln aus
einer **unabhängigen Vertrauensquelle** beziehen. Das Werkzeug rekonstruiert
das Manifest aus den vorliegenden Dateien. Schon eine Änderung der
Serialisierung verändert den gebundenen Digest. Für historische Belege
Schlüsselwechsel, Widerrufe und vertrauenswürdige Aufbewahrungsnachweise
berücksichtigen. Archiv und Metadaten separat vor Einsicht schützen.

[ML-DSA, NIST FIPS 204](https://csrc.nist.gov/pubs/fips/204/final) ·
[HMAC-Kette](../apps/api/src/app/terminals/terminal-audit.service.ts) ·
[Archivwerkzeug](../ops/terminal-archive.mjs) ·
[Schlüssel und Betrieb](TERMINAL_AUTH_OPERATIONS.de.md)

## 7. Software verteilen: zwei Images, eine Freigabe

Der Release-Prozess baut für API und Web je einen OCI-Index und ein
Linux/AMD64-Manifest. Cosign nutzt eine kurzlebige GitHub-Actions-Identität.
Signatur, Herkunftsnachweis nach SLSA-Provenance v1 und eine SPDX-Stückliste
beziehen sich auf die konkreten Digests. Das ist eine **klassische**
Lieferkettenprüfung, kein Einsatz des ML-DSA-Archivschlüssels.

Ein Administrator bestimmt zuerst unabhängig den freigegebenen Commit.
Der Prüfer kontrolliert Repository, Workflow, Aussteller, Tag, Commit,
Plattform und Nachweise für **beide** Images. Erst nach erfolgreicher
Prüfung das Paar über die protokollierten Digests beziehen. Ein Versionsname
allein ist kein Integritätsnachweis. Ein gültiger Herkunftsnachweis ist
auch kein Versprechen, dass der Quellcode fehlerfrei ist.

[Release-Workflow](../.github/workflows/release.yml) ·
[Prüfer](../ops/verify-release-images.mjs) · [Anleitung](VERIFY_IMAGES.md) ·
[Sigstore](https://docs.sigstore.dev/cosign/verifying/verify/)

## 8. Was andere Projekte übernehmen können

**Schlüssel nach Zweck trennen.** Das [Schlüsselregister](../apps/api/src/app/security/keys.ts)
unterscheidet JWT, QR, ERP, Cron, PIN, Audit und Belege. Ein ERP-Schlüssel
darf keinen Cron-Job autorisieren. Der private Archivschlüssel und der
Repository-Zugang für Backups haben eigene Verwahrorte. Eine Kennung
bezeichnet eine bestimmte Schlüsselfassung, nicht das Geheimnis selbst.

**Migration und Rückweg gemeinsam planen.** Neue Formate explizit markieren.
Zunächst alte Formate lesen können, dann kontrolliert neu schreiben. Ein
geplanter Schlüsselwechsel darf einen begrenzten Übergang erlauben; nach
einem Vorfall sind Entzug und Wiederherstellung eigene Entscheidungen.
Historische Entschlüsselungsschlüssel nicht mit einem abgelaufenen
Web-Token gleichsetzen. Im Mehrinstanzbetrieb vor der Aktivierung
Übereinstimmung aller Prozesse nachweisen.

**Für jede Zusage eine Gegenprobe festlegen.** Zum Beispiel:

| Zusage | Nachweis in einer isolierten Testinstallation |
| --- | --- |
| Kein stiller klassischer Rückfall | Hybrider Client funktioniert, klassischer Client wird im strikten Profil abgewiesen. |
| Nur intakte, richtig zugeordnete Dateien | Geändertes Objekt oder andere Antrags-ID liefert keine Teilantwort. Ein regulärer KEK-Wechsel lässt die Dateibytes unverändert. |
| Verlorenes Gerät ist ersetzbar | Ersatzweg einmal verwenden, alte Sitzung und erneute Nutzung ablehnen. |
| Kiosk ist kein Mitarbeiterkonto | App schließen, neu starten, sperren, aufwecken, genau eine Buchung prüfen. Nach persönlicher Anmeldung in Safari erscheint im Kiosk wieder nur der Kiosk. |
| Archiv ist unabhängig prüfbar | Original mit vertrauenswürdigem öffentlichen Schlüssel bestätigen, abweichenden Anker oder gesperrten Schlüssel ablehnen. |
| Update ist wiederherstellbar | Zwei Generationen mit unterschiedlichen Schlüsseln getrennt wiederherstellen und mit dem erwarteten Stand vergleichen. |
| Release gehört zusammen | Fehlt einem Image der Herkunftsnachweis, darf auch das andere nicht freigegeben werden. |

Der übertragbare Teil ist der **Prüfvertrag**, nicht das Kopieren eines
Schlüssels, einer TLS-Konfiguration oder einer Parameterliste.
[Reproduzierbare Release-Prüfungen](../RELEASING.md) ·
[Schlüsselwechsel und Notfallverfahren](ACCESS_OPERATIONS.md)
