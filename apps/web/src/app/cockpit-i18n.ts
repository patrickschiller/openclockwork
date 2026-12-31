export const cockpitDe: Record<string, string> = {
  'direct.label': 'Freigabe von Arbeitszeiten',
  'direct.hr': 'HR direkt',
  'direct.standard': 'Vorgesetzte, bei Bedarf danach HR',
  'direct.hint':
    'Gilt nur für neue Freigaben von Buchungen und Zeitkorrekturen. Offene Vorgänge und Abwesenheiten behalten ihren Ablauf.',
  'direct.review':
    'HR entscheidet abschließend ohne vorherige Freigabe durch Vorgesetzte.',
  'direct.error': 'Einstellung nicht gespeichert.',
  'frameApproval.event.FrameHrDirectApproved': 'Direkt von HR genehmigt',
  'frameApproval.event.FrameHrDirectRejected': 'Direkt von HR abgelehnt',
  'cockpit.status.NotStarted': 'Zeiterfassung noch nicht begonnen',
  'cockpit.expectation.NotStarted': 'Noch keine Buchungspflicht.',
  'tracking.label': 'Starttag der Zeiterfassung',
  'tracking.hint':
    'Ab diesem Tag zählen Arbeitszeiten für den Soll-Ist-Vergleich und das Überstundenkonto. Eintrittsdatum und Eröffnungssaldo bleiben unverändert. Leer lassen für die bisherige Berechnung.',
  'tracking.save': 'Speichern',
  'tracking.settings': 'Team-Einstellungen',
  'tracking.failed':
    'Nicht gespeichert. Prüfe das Datum: Erfasste Zeit darf nicht ausgeblendet werden.',
  'tracking.start': 'Zeiterfassung beginnt am {date}',
  'tracking.preview': 'Vertragsabdeckung bis {date}',
  'tracking.gap': 'Vertragslücke',
  'tracking.covered': 'Vollständige Abdeckung bestätigt',
  'cockpit.expectation.CoreWindow':
    'Buchung während einer belegten Kernzeitpflicht.',
  'cockpit.expectation.OutsideCore':
    'Derzeit außerhalb der belegten Kernzeit – keine daraus abgeleitete Buchungspflicht.',
  'cockpit.expectation.Flexible': 'Keine aktuelle Kernzeitpflicht festgelegt.',
  'cockpit.expectation.Holiday':
    'Feiertag laut bestätigtem Vertragskalender – keine Buchungspflicht.',
  'cockpit.expectation.NonWorkingDay':
    'Vertraglich freier Wochentag – keine Buchungspflicht.',
  'cockpit.expectation.ApprovedAbsence':
    'Genehmigte oder erfasste Abwesenheit – von der Buchungspflicht befreit.',
  'cockpit.expectation.PartialDayTimingUnknown':
    'Halbtägige Abwesenheit ohne belegte Uhrzeit – die aktuelle Pflicht ist unbestimmbar.',
  'cockpit.expectation.UnknownContract':
    'Buchungspflicht ohne bekannte bestätigte Vertrags-/Kalenderdaten unbestimmbar.',
  'cockpit.expectation.UnknownSchedule':
    'Buchungspflicht wegen eines fehlenden oder uneindeutigen Arbeitszeitplans unbestimmbar.',
  'cockpit.expectation.OutsideEmployment':
    'Außerhalb des bestätigten Beschäftigungszeitraums – keine Buchungspflicht.',

  'nav.teamCockpit': 'Team-Cockpit',
  'cockpit.title': 'Team-Cockpit',
  'cockpit.description':
    'Tagesstatus, Genehmigungen und Vertretungsbuchungen für dein aktuelles Team.',
  'cockpit.scope.Team': 'Aktuelles direkt zugeordnetes Team',
  'cockpit.scope.Organisation': 'Aktive Personen der Organisation',
  'cockpit.allEmployees': 'Alle im Zuständigkeitsbereich',
  'cockpit.bookingApprovals': 'Offene Zeitbuchungen',
  'cockpit.absenceRequests': 'Offene Abwesenheitsanträge',
  'cockpit.noAbsenceRequests':
    'Keine offenen Abwesenheitsanträge für diese Person.',
  'cockpit.accounts': 'Zeit- und Urlaubskonten',
  'cockpit.accountsFailed': 'Die Kontodaten konnten nicht geladen werden.',
  'cockpit.editAccounts': 'Kontoeinstellungen bearbeiten',
  'cockpit.remainingLeave': 'Resturlaub {year}',
  'cockpit.approvedLeave': 'Genehmigter Urlaub',
  'cockpit.pendingLeave': 'Beantragter Urlaub',
  'cockpit.accountAsOf': 'Zeitkonto berechnet am {at}',
  'cockpit.annualAllowance': 'Urlaubsanspruch {year}',
  'cockpit.carryOverExpiresOn': 'Übertrag verfällt am',
  'cockpit.adjustmentReason': 'Grund der Anpassung',
  'cockpit.saveOpeningBalance': 'Anfangssaldo speichern',
  'cockpit.saveAllowance': 'Urlaubsanspruch speichern',
  'cockpit.accountSaved': 'Kontoeinstellungen gespeichert.',
  'cockpit.status': 'Heutiger Buchungsstatus',
  'cockpit.editRunningBooking': 'Laufende Buchung zuordnen',
  'cockpit.editRunningBookingDescription':
    'Bearbeite Projekt, Auftrag oder Tätigkeit. Die Stempelzeit bleibt erhalten.',
  'cockpit.runningBookingUnavailable':
    'Die Buchung ist abgelaufen, wurde geändert oder ist nicht mehr verfügbar. Schließe das Fenster und prüfe den Buchungsstatus.',
  'cockpit.generated': 'Stand: {at} · Zeitzone: {zone}',
  'cockpit.bookingOnly':
    'Eine laufende Buchung ist kein Nachweis physischer Anwesenheit.',
  'cockpit.stale':
    'Der Tagesstatus ist nicht aktuell bestätigt. Bis zur erfolgreichen Aktualisierung ist keine aktuelle Fehlend-Aussage möglich.',
  'cockpit.loadFailed': 'Das Team-Cockpit konnte nicht aktualisiert werden.',
  'cockpit.noEmployees': 'Keine berechtigten Teammitglieder vorhanden.',
  'cockpit.employee': 'Person für Details und Vertretungsaktionen',
  'cockpit.selectEmployee': 'Person auswählen',
  'cockpit.details': 'Verlauf und Vertretungsaktionen',
  'cockpit.since': 'Laufende Buchung seit {at}',
  'cockpit.core': 'Heutige Kernzeitfenster',
  'cockpit.noCore': 'Keine bekannten Kernzeitfenster für heute.',
  'cockpit.absences': 'Genehmigte oder erfasste Abwesenheiten heute',
  'cockpit.coverage': '{coverage} Tag(e)',
  'cockpit.Recorded': 'Erfasst (kein Genehmigungsstatus)',
  'cockpit.Approved': 'Genehmigt',
  'cockpit.approvals': 'Offene Genehmigungen',
  'cockpit.corrections': 'Korrekturanträge für Zeitbuchungen',
  'cockpit.noApprovals':
    'Keine offenen Korrekturanträge im aktuellen Zuständigkeitsbereich.',
  'cockpit.blockedManager':
    'Keine geeignete zuständige Führungskraft zugeordnet. HR muss die Zuordnung prüfen; eine Entscheidung ist hier nicht möglich.',
  'cockpit.waiting':
    'Wartet auf den zuständigen nächsten Schritt. Hier ist keine Entscheidung möglich.',
  'cockpit.decisionFailed':
    'Entscheidung fehlgeschlagen oder bereits geändert. Die aktuellen Daten werden neu geladen.',
  'cockpit.decisionSaved':
    'Entscheidung gespeichert; die nächste zuständige Stelle übernimmt.',
  'cockpit.notAllowed':
    'Für diesen Schritt nicht berechtigt oder Ablehnungsgrund fehlt.',
  'cockpit.auditFailed': 'Der Verlauf konnte nicht vollständig geladen werden.',
  'cockpit.noEvents': 'Keine Ereignisse vorhanden.',
  'cockpit.status.Booked': 'Laufende Zeitbuchung',
  'cockpit.status.Missing': 'Keine Buchung während erforderlicher Kernzeit',
  'cockpit.status.NoCoreNow': 'Aktuell keine Kernzeitpflicht',
  'cockpit.status.Flexible': 'Flexible Arbeitszeit ohne Kernzeitpflicht',
  'cockpit.status.Holiday': 'Feiertag',
  'cockpit.status.NonWorkingDay': 'Arbeitsfreier Tag',
  'cockpit.status.ApprovedAbsence':
    'Genehmigt abwesend oder Abwesenheit erfasst',
  'cockpit.status.PartialAbsenceUnknown':
    'Halbtägige Abwesenheit – aktuelle Pflicht nicht bestimmbar',
  'cockpit.status.UnknownContract': 'Vertragsdaten fehlen – nicht bestimmbar',
  'cockpit.status.UnknownSchedule': 'Arbeitszeitplan fehlt – nicht bestimmbar',
  'cockpit.status.OutsideEmployment': 'Außerhalb des Beschäftigungszeitraums',
  'cockpit.unknownCurrent': 'Aktueller Status nicht bestätigt',
};
export const cockpitEn: Record<string, string> = {
  'direct.label': 'Working time approval',
  'direct.hr': 'Direct HR',
  'direct.standard': 'Manager, then HR if required',
  'direct.hint':
    'Applies only to new booking and time correction reviews. Pending reviews and absences keep their workflow.',
  'direct.review':
    'HR makes the final decision without prior manager approval.',
  'direct.error': 'Could not save setting.',
  'frameApproval.event.FrameHrDirectApproved': 'Approved directly by HR',
  'frameApproval.event.FrameHrDirectRejected': 'Rejected directly by HR',
  'cockpit.status.NotStarted': 'Time tracking has not started',
  'cockpit.expectation.NotStarted': 'No booking required yet.',
  'tracking.label': 'Time tracking start date',
  'tracking.hint':
    'Time counts towards target comparisons and overtime from this date. Employment dates and opening balances stay unchanged. Leave blank for the original calculation.',
  'tracking.save': 'Save',
  'tracking.settings': 'Team settings',
  'tracking.failed':
    'Not saved. Check the date: recorded time must not be hidden.',
  'tracking.start': 'Time tracking starts on {date}',
  'tracking.preview': 'Contract coverage through {date}',
  'tracking.gap': 'Contract gap',
  'tracking.covered': 'Full coverage confirmed',
  'cockpit.expectation.CoreWindow':
    'Booked during a known required core-time window.',
  'cockpit.expectation.OutsideCore':
    'Currently outside the known core window; no booking obligation is inferred.',
  'cockpit.expectation.Flexible': 'No current core-time obligation is defined.',
  'cockpit.expectation.Holiday':
    'Holiday in the confirmed contractual calendar; no booking obligation.',
  'cockpit.expectation.NonWorkingDay':
    'Contractual non-working weekday; no booking obligation.',
  'cockpit.expectation.ApprovedAbsence':
    'Approved or recorded absence excuses the booking obligation.',
  'cockpit.expectation.PartialDayTimingUnknown':
    'A half-day absence has no known time-of-day placement; the current obligation cannot be determined.',
  'cockpit.expectation.UnknownContract':
    'The booking obligation cannot be determined without known confirmed contract/calendar facts.',
  'cockpit.expectation.UnknownSchedule':
    'The booking obligation cannot be determined with a missing or ambiguous work schedule.',
  'cockpit.expectation.OutsideEmployment':
    'Outside the confirmed employment period; no booking obligation.',

  'nav.teamCockpit': 'Team cockpit',
  'cockpit.title': 'Team cockpit',
  'cockpit.description':
    'Daily status, approvals and proxy bookings for your current team.',
  'cockpit.scope.Team': 'Currently assigned direct team',
  'cockpit.scope.Organisation': 'Active people in the organisation',
  'cockpit.allEmployees': 'Everyone in scope',
  'cockpit.bookingApprovals': 'Pending time bookings',
  'cockpit.absenceRequests': 'Pending absence requests',
  'cockpit.noAbsenceRequests': 'No pending absence requests for this person.',
  'cockpit.accounts': 'Time and leave balances',
  'cockpit.accountsFailed': 'Account data could not be loaded.',
  'cockpit.editAccounts': 'Edit account settings',
  'cockpit.remainingLeave': 'Remaining leave for {year}',
  'cockpit.approvedLeave': 'Approved leave',
  'cockpit.pendingLeave': 'Requested leave',
  'cockpit.accountAsOf': 'Time balance calculated on {at}',
  'cockpit.annualAllowance': 'Leave entitlement for {year}',
  'cockpit.carryOverExpiresOn': 'Carry-over expiry date',
  'cockpit.adjustmentReason': 'Adjustment reason',
  'cockpit.saveOpeningBalance': 'Save opening balance',
  'cockpit.saveAllowance': 'Save leave entitlement',
  'cockpit.accountSaved': 'Account settings saved.',
  'cockpit.status': 'Today’s booking status',
  'cockpit.editRunningBooking': 'Edit running booking allocation',
  'cockpit.editRunningBookingDescription':
    'Edit the project, order, or activity. The original punch time stays the same.',
  'cockpit.runningBookingUnavailable':
    'The booking ended, changed, or is no longer available. Close this window and check the booking status.',
  'cockpit.generated': 'As of: {at} · Time zone: {zone}',
  'cockpit.bookingOnly': 'A running booking is not proof of physical presence.',
  'cockpit.stale':
    'Daily status is not currently confirmed. No current missing-status assertion is possible until refresh succeeds.',
  'cockpit.loadFailed': 'The team cockpit could not be refreshed.',
  'cockpit.noEmployees': 'No authorised team members available.',
  'cockpit.employee': 'Person for details and proxy actions',
  'cockpit.selectEmployee': 'Select a person',
  'cockpit.details': 'History and proxy actions',
  'cockpit.since': 'Running booking since {at}',
  'cockpit.core': 'Today’s core-time windows',
  'cockpit.noCore': 'No known core-time windows today.',
  'cockpit.absences': 'Approved or recorded absences today',
  'cockpit.coverage': '{coverage} day(s)',
  'cockpit.Recorded': 'Recorded (not an approval state)',
  'cockpit.Approved': 'Approved',
  'cockpit.approvals': 'Pending approvals',
  'cockpit.corrections': 'Time-entry correction requests',
  'cockpit.noApprovals': 'No pending correction requests in the current scope.',
  'cockpit.blockedManager':
    'No eligible responsible manager is assigned. HR must review the assignment; no decision is available here.',
  'cockpit.waiting':
    'Waiting for the responsible next step. No decision is available here.',
  'cockpit.decisionFailed':
    'Decision failed or already changed. Current data is being reloaded.',
  'cockpit.decisionSaved':
    'Decision saved; the next responsible reviewer takes over.',
  'cockpit.notAllowed':
    'Not authorised for this step or rejection reason is missing.',
  'cockpit.auditFailed': 'History could not be loaded completely.',
  'cockpit.noEvents': 'No events available.',
  'cockpit.status.Booked': 'Running time booking',
  'cockpit.status.Missing': 'No booking during required core time',
  'cockpit.status.NoCoreNow': 'No core-time obligation now',
  'cockpit.status.Flexible':
    'Flexible working time without core-time obligation',
  'cockpit.status.Holiday': 'Public holiday',
  'cockpit.status.NonWorkingDay': 'Non-working day',
  'cockpit.status.ApprovedAbsence': 'Approved or recorded absence',
  'cockpit.status.PartialAbsenceUnknown':
    'Half-day absence – current obligation cannot be determined',
  'cockpit.status.UnknownContract':
    'Contract facts missing – cannot be determined',
  'cockpit.status.UnknownSchedule':
    'Work schedule missing – cannot be determined',
  'cockpit.status.OutsideEmployment': 'Outside employment period',
  'cockpit.unknownCurrent': 'Current status not confirmed',
};

export const cockpitSv: Record<string, string> = {
  'direct.label': 'Godkännande av arbetstid',
  'direct.hr': 'Direkt av HR',
  'direct.standard': 'Chef, sedan HR vid behov',
  'direct.hint':
    'Gäller endast nya tidsregistreringar och tidskorrigeringar som ska godkännas. Pågående ärenden och frånvaro ändras inte.',
  'direct.review': 'HR avgör direkt utan föregående chefsgodkännande.',
  'direct.error': 'Inställningen kunde inte sparas.',
  'frameApproval.event.FrameHrDirectApproved': 'Godkänd direkt av HR',
  'frameApproval.event.FrameHrDirectRejected': 'Avslagen direkt av HR',
  'cockpit.status.NotStarted': 'Tidrapporteringen har inte börjat',
  'cockpit.expectation.NotStarted': 'Ingen registrering krävs ännu.',
  'tracking.label': 'Startdatum för tidrapportering',
  'tracking.hint':
    'Arbetstid räknas med i jämförelsen och övertidskontot från detta datum. Anställningsdatum och ingående saldon ändras inte. Lämna tomt för den ursprungliga beräkningen.',
  'tracking.save': 'Spara',
  'tracking.settings': 'Teaminställningar',
  'tracking.failed':
    'Inte sparat. Kontrollera datumet: registrerad tid får inte döljas.',
  'tracking.start': 'Tidrapporteringen börjar {date}',
  'tracking.preview': 'Avtalstäckning till och med {date}',
  'tracking.gap': 'Avtalslucka',
  'tracking.covered': 'Full täckning bekräftad',
  'cockpit.expectation.CoreWindow':
    'Tidsregistrering under ett känt obligatoriskt kärntidsfönster.',
  'cockpit.expectation.OutsideCore':
    'För närvarande utanför känt kärntidsfönster – ingen registreringsskyldighet kan härledas.',
  'cockpit.expectation.Flexible':
    'Inget aktuellt krav på kärntid är fastställt.',
  'cockpit.expectation.Holiday':
    'Helgdag enligt bekräftad avtalskalender – ingen registreringsskyldighet.',
  'cockpit.expectation.NonWorkingDay':
    'Avtalad arbetsfri veckodag – ingen registreringsskyldighet.',
  'cockpit.expectation.ApprovedAbsence':
    'Godkänd eller registrerad frånvaro undantar från registreringsskyldighet.',
  'cockpit.expectation.PartialDayTimingUnknown':
    'Halvdagsfrånvaro utan angiven tid på dagen – aktuell skyldighet kan inte fastställas.',
  'cockpit.expectation.UnknownContract':
    'Registreringsskyldigheten kan inte fastställas utan kända bekräftade avtals- och kalenderuppgifter.',
  'cockpit.expectation.UnknownSchedule':
    'Registreringsskyldigheten kan inte fastställas eftersom arbetsschema saknas eller är tvetydigt.',
  'cockpit.expectation.OutsideEmployment':
    'Utanför den bekräftade anställningsperioden – ingen registreringsskyldighet.',
  'nav.teamCockpit': 'Teamöversikt',
  'cockpit.title': 'Teamöversikt',
  'cockpit.description':
    'Dagsstatus, godkännanden och ställföreträdande registreringar för ditt aktuella team.',
  'cockpit.scope.Team': 'Aktuellt direkt tilldelat team',
  'cockpit.scope.Organisation': 'Aktiva personer i organisationen',
  'cockpit.allEmployees': 'Alla inom ansvarsområdet',
  'cockpit.bookingApprovals': 'Väntande tidsregistreringar',
  'cockpit.absenceRequests': 'Väntande frånvaroansökningar',
  'cockpit.noAbsenceRequests':
    'Inga väntande frånvaroansökningar för den här personen.',
  'cockpit.accounts': 'Tid- och semesterkonton',
  'cockpit.accountsFailed': 'Det gick inte att läsa in kontouppgifterna.',
  'cockpit.editAccounts': 'Redigera kontoinställningar',
  'cockpit.remainingLeave': 'Kvarvarande semester {year}',
  'cockpit.approvedLeave': 'Godkänd semester',
  'cockpit.pendingLeave': 'Ansökt semester',
  'cockpit.accountAsOf': 'Tidkonto beräknat {at}',
  'cockpit.annualAllowance': 'Semesterrätt {year}',
  'cockpit.carryOverExpiresOn': 'Förfallodatum för överföring',
  'cockpit.adjustmentReason': 'Orsak till justering',
  'cockpit.saveOpeningBalance': 'Spara ingående saldo',
  'cockpit.saveAllowance': 'Spara semesterrätt',
  'cockpit.accountSaved': 'Kontoinställningar sparade.',
  'cockpit.status': 'Dagens registreringsstatus',
  'cockpit.editRunningBooking':
    'Redigera fördelning för pågående tidsregistrering',
  'cockpit.editRunningBookingDescription':
    'Redigera projekt, order eller aktivitet. Den ursprungliga stämplingstiden behålls.',
  'cockpit.runningBookingUnavailable':
    'Tidsregistreringen har avslutats, ändrats eller är inte längre tillgänglig. Stäng det här fönstret och kontrollera registreringsstatusen.',
  'cockpit.generated': 'Per: {at} · Tidszon: {zone}',
  'cockpit.bookingOnly':
    'En pågående tidsregistrering är inte ett bevis på fysisk närvaro.',
  'cockpit.stale':
    'Dagsstatusen är inte bekräftad för närvarande. Det går inte att fastställa om någon saknas förrän uppdateringen har lyckats.',
  'cockpit.loadFailed': 'Det gick inte att uppdatera teamöversikten.',
  'cockpit.noEmployees': 'Inga behöriga teammedlemmar tillgängliga.',
  'cockpit.employee': 'Person för detaljer och ställföreträdande åtgärder',
  'cockpit.selectEmployee': 'Välj en person',
  'cockpit.details': 'Historik och ställföreträdande åtgärder',
  'cockpit.since': 'Pågående tidsregistrering sedan {at}',
  'cockpit.core': 'Dagens kärntidsfönster',
  'cockpit.noCore': 'Inga kända kärntidsfönster i dag.',
  'cockpit.absences': 'Godkänd eller registrerad frånvaro i dag',
  'cockpit.coverage': '{coverage} dag(ar)',
  'cockpit.Recorded': 'Registrerad (inte en godkännandestatus)',
  'cockpit.Approved': 'Godkänd',
  'cockpit.approvals': 'Väntande godkännanden',
  'cockpit.corrections': 'Korrigeringsbegäranden för tidsregistreringar',
  'cockpit.noApprovals':
    'Inga väntande korrigeringsbegäranden inom aktuellt ansvarsområde.',
  'cockpit.blockedManager':
    'Ingen behörig ansvarig chef är tilldelad. HR måste granska tilldelningen; inget beslut kan fattas här.',
  'cockpit.waiting':
    'Väntar på nästa ansvariga steg. Inget beslut kan fattas här.',
  'cockpit.decisionFailed':
    'Beslutet misslyckades eller har redan ändrats. Aktuella uppgifter läses in på nytt.',
  'cockpit.decisionSaved':
    'Beslutet har sparats; nästa ansvariga granskare tar över.',
  'cockpit.notAllowed':
    'Inte behörig för det här steget eller så saknas orsak till avslag.',
  'cockpit.auditFailed': 'Det gick inte att läsa in hela historiken.',
  'cockpit.noEvents': 'Inga händelser tillgängliga.',
  'cockpit.status.Booked': 'Pågående tidsregistrering',
  'cockpit.status.Missing': 'Ingen tidsregistrering under obligatorisk kärntid',
  'cockpit.status.NoCoreNow': 'Inget krav på kärntid just nu',
  'cockpit.status.Flexible': 'Flexibel arbetstid utan krav på kärntid',
  'cockpit.status.Holiday': 'Helgdag',
  'cockpit.status.NonWorkingDay': 'Arbetsfri dag',
  'cockpit.status.ApprovedAbsence': 'Godkänd eller registrerad frånvaro',
  'cockpit.status.PartialAbsenceUnknown':
    'Halvdagsfrånvaro – aktuell skyldighet kan inte fastställas',
  'cockpit.status.UnknownContract':
    'Avtalsuppgifter saknas – kan inte fastställas',
  'cockpit.status.UnknownSchedule':
    'Arbetsschema saknas – kan inte fastställas',
  'cockpit.status.OutsideEmployment': 'Utanför anställningsperioden',
  'cockpit.unknownCurrent': 'Aktuell status är inte bekräftad',
};
