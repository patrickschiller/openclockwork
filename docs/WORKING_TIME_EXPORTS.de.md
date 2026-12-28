# Arbeitszeitnachweise als PDF

OpenClockwork bietet neben CSV einen PDF-Download für Arbeitszeitnachweise. HR kann einen Mitarbeiter, mehrere ausgewählte Mitarbeiter oder alle Mitarbeiter des gewählten Zeitraums gemeinsam exportieren. Jeder Mitarbeiter beginnt im Sammeldokument auf einer eigenen Seite; weitere Seiten bleiben diesem Mitarbeiter zugeordnet. Auch inaktive Mitarbeiter mit historischen Buchungen können ausgewählt werden. Anlass ist [Discussion #37](https://github.com/patrickschiller/openclockwork/discussions/37).

Der Nachweis verwendet die gewählte Sprache der Oberfläche: Deutsch, Englisch oder Schwedisch. Datumsangaben erscheinen auf Deutsch als `TT.MM.JJJJ`, auf Englisch und Schwedisch als `JJJJ-MM-TT`. Die Arbeitszeitzone bleibt unverändert.

Eine [Korrekturanfrage](TEAM_MODE.md#request-a-booking-correction) ändert den Arbeitszeitnachweis nicht. Weder der Grund noch der Zeitvorschlag erscheinen in PDF oder CSV. Erst die abschließende Genehmigung der eingereichten Zeitkorrektur ändert die zugrunde liegende Buchung.

## Genehmigte Fehlbuchung stornieren

Ab 2.10.1 können aktive HR-Administratoren unter **Arbeitszeiten** eine fremde,
abgeschlossene und genehmigte Team-Buchung stornieren. Zuerst offene
Korrekturen klären. Über **Buchung stornieren** die Person und beide
Originalzeitpunkte prüfen, einen sachlichen Grund angeben und die gesamte
Buchung bestätigen. Auch bei einem einzelnen sichtbaren Tag entfällt die
Wirkung für alle betroffenen Monate. Die Buchung und ihre Freigaben bleiben
im Verlauf erhalten. Der Grund gehört nur in den berechtigten Prüfverlauf.

Zeitkonten berücksichtigen auch bisherige Stornos und Ablehnungen rückwirkend.
Bei acht Stunden Soll und ausschließlich einer stornierten und einer
abgelehnten Stunde beträgt der Tagesbeitrag minus acht Stunden. Bleiben sechs
gültige Stunden bei einer Pause ab Minute 361, ergibt das sechs Nettostunden
und minus zwei Stunden Saldo. Eine gespeicherte Regel mit Abzug von 30 Minuten
bereits ab Minute 360 ergibt dagegen fünf Stunden und 30 Minuten netto.

Alle betroffenen Zeiträume erneut prüfen und CSV sowie PDF neu erzeugen.
Für ERP die vollständigen Zeiträume einschließlich des Starttags über alle
Seiten abrufen und Buchungs-IDs mit früheren Importen abgleichen. Bereits
ausgelieferte Dateien und Fremdsysteme werden nicht rückwirkend geändert.
Ausstehende geschlossene Buchungen bleiben im Bericht vorläufig sichtbar.
ERP liefert nur wirksame genehmigte Einträge.

## Rechtlicher Rahmen in Deutschland

Nach dem [Beschluss des Bundesarbeitsgerichts vom 13. September 2022, 1 ABR 22/21](https://www.bundesarbeitsgericht.de/entscheidung/1-abr-22-21/) müssen Arbeitgeber ein System zur Erfassung der Arbeitszeit vorhalten. Das [BMAS erläutert](https://www.bmas.de/DE/Arbeit/Arbeitsrecht/Arbeitnehmerrechte/Regelungen-zur-Arbeitszeit/Fragen-und-Antworten/faq-arbeitszeiterfassung.html), dass grundsätzlich die gesamte tägliche Arbeitszeit mit Beginn, Ende und Dauer aufzuzeichnen ist und derzeit keine allgemeine Formvorschrift besteht. Für diese Nachweise gibt es somit kein allgemein vorgeschriebenes PDF-Layout und keine allgemeine Pflicht zum PDF-Export.

Arbeitszeit umfasst nach [§ 2 Abs. 1 ArbZG](https://www.gesetze-im-internet.de/arbzg/__2.html) die Zeit vom Beginn bis zum Ende der Arbeit ohne Ruhepausen. Die [BMAS-Hinweise zur Mindestlohndokumentation](https://www.bmas.de/DE/Arbeit/Arbeitsrecht/Mindestlohn/Dokumentationspflicht/dokumentationspflicht.html) bestätigen, dass Unterschriften von Arbeitgeber oder Arbeitnehmer dafür nicht erforderlich sind und die konkrete Lage der Pausen nicht aufgezeichnet werden muss. Ein Unterschriftsfeld oder eine digitale Signatur ist daher keine Voraussetzung dieses Exports.

[§ 16 Abs. 2 ArbZG](https://www.gesetze-im-internet.de/arbzg/__16.html) verlangt die Aufzeichnung der über die werktägliche Arbeitszeit nach § 3 Satz 1 hinausgehenden Arbeitszeit und mindestens zwei Jahre Aufbewahrung dieser Nachweise. Zusätzlich verpflichtet [§ 17 Abs. 1 MiLoG](https://www.gesetze-im-internet.de/milog/__17.html) Arbeitgeber im dort genannten Anwendungsbereich, insbesondere bei geringfügiger Beschäftigung und bestimmten Branchen, Beginn, Ende und Dauer spätestens bis zum Ablauf des siebten folgenden Kalendertages aufzuzeichnen und die Aufzeichnungen mindestens zwei Jahre aufzubewahren. Haushalts-Minijobs nach § 8a SGB IV sind dort ausgenommen; weitere gesetzliche oder verordnete Ausnahmen können gelten. Die Sieben-Tage-Frist ist keine allgemeine Frist für alle Arbeitsverhältnisse. § 17 Abs. 2 MiLoG enthält außerdem Anforderungen an die Bereithaltung in deutscher Sprache.

Diese Quellen schreiben weder PDF/A noch eine Zertifizierung des Exports vor. Ein PDF allein erfüllt nicht sämtliche Pflichten des Arbeitgebers: Die zugrunde liegende Erfassung muss vollständig, richtig, zugänglich und ordnungsgemäß aufbewahrt sein. Branchenspezifische Regelungen und betriebliche Vereinbarungen sind gesondert zu berücksichtigen. Die Quellen wurden am 22. Oktober 2026 geprüft.

## Inhalt und Auswahl des Exports

Der Nachweis enthält:

- Name und Personalnummer, gewählten Zeitraum, Exportzeitpunkt sowie die konfigurierte IANA-Zeitzone der Installation.
- Vollständige Start- und Enddaten mit Uhrzeiten und UTC-Offsets, damit auch Nachtarbeit und Zeitumstellungen nachvollziehbar bleiben.
- Bruttodauer, nach der konfigurierten Regel abgezogene Pausen und resultierende Nettoarbeitszeit je Buchung sowie den Buchungsstatus.
- Tages- und Zeitraumssummen. Die Zuordnung zum Buchungstag richtet sich nach dem Arbeitsbeginn: Eine Schicht über Mitternacht bleibt vollständig beim Starttag und wird nicht in Kalendertage aufgeteilt. Die Tageswerte sind daher Buchungstagssummen, keine auf Mitternacht getrennten gesetzlichen Tagesprüfungen.

Nur abgeschlossene Buchungen gehen in die Summen ein. Abgelehnte und stornierte Buchungen werden ausgeschlossen. Noch nicht genehmigte, abgeschlossene Buchungen bleiben mit ihrem Status sichtbar; ihre Werte sind vorläufig. Offene Buchungen werden nicht hochgerechnet; der Nachweis weist auf ihre Anzahl hin. Ein leerer Zeitraum ersetzt keinen Nachweis, dass tatsächlich keine Arbeit geleistet wurde.

Der PDF-Nachweis wählt Buchungen anhand ihres lokalen Startdatums aus. Die Tabelle unter **Arbeitszeiten**, der CSV-Export und der Soll/Ist-Vergleich berücksichtigen die Zeitanteile im gewählten Zeitraum und teilen Buchungen an Mitternacht. Bei Buchungen über eine Zeitraumgrenze können daher unterschiedliche Summen entstehen.

Die Spalte Pausenabzug zeigt die bewertete Dauer. Bei Terminalpausen gibt der Nachweis zusätzlich die gestempelte Dauer sowie gegebenenfalls ein nachgetragenes oder fehlendes Ende an. Buchungen ohne Pausenstempel verwenden den für die Buchung gespeicherten automatischen Abzug, der im Nachweis als solcher gekennzeichnet ist. Die bewertete Zeit kann bei einer aktiven Terminalregel von den angezeigten Zeitpunkten abweichen. Im PDF werden Brutto und Netto auf Sekunden gerundet und der angezeigte Pausenabzug als Differenz daraus gebildet. Tages- und Zeitraumssummen addieren diese angezeigten Werte.

## Reguläre Arbeitstage in Tabelle und CSV

Seit 2.4.0 kann HR für feste Tagespläne unter **Arbeitszeitpläne** die Option
**Regulären Arbeitstag berechnen** aktivieren. Die Arbeitszeittabelle und der
CSV-Export weisen für diese Tage **Anrechenbares Brutto** und **Nach regulärem
Ende** aus. Die Anrechnung beginnt frühestens am geplanten Start. Die Originalstempel
bleiben sichtbar. Ein konfigurierter Pausenabzug wird einmal
pro geeignetem Arbeitstag berechnet. **Nach regulärem Ende** zeigt separat die
erfasste Dauer nach dem geplanten Ende, vor Abzügen. Die Spalten für
Genehmigungsstatus und Soll/Ist-Differenz behalten ihre eigene Bedeutung.
Der PDF-Nachweis behält seine eigene Berechnung und Spaltenstruktur.
Siehe [Team-Konfiguration](TEAM_MODE.md#scheduled-workday-calculation).

## Berechtigung und Grenzen

Der Download ist auf HR-Berechtigte und die berechtigte Organisation beschränkt. Ein Sammel-PDF enthält personenbezogene Arbeitszeitdaten mehrerer Mitarbeiter und muss entsprechend geschützt und gezielt weitergegeben werden. Standorte, Freitextnotizen und Projekte werden nicht exportiert.

Der PDF-Export unterstützt die Arbeitszeitdokumentation und ist keine Bescheinigung allgemeiner Rechtskonformität. Er ist insbesondere keine vollständige Lohnabrechnung: Abwesenheiten, Vergütung und eine vollständige Überstundenabrechnung sind nicht Bestandteil dieses Nachweises. Der Download ersetzt weder das Erfassungssystem noch eine Aufbewahrungsstrategie. Die Verantwortung für Richtigkeit, Vollständigkeit, zulässige Verarbeitung und erforderliche Aufbewahrung verbleibt beim Arbeitgeber.
