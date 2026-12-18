export const cockpitProxyDe: Record<string, string> = {
  'cockpitProxy.directoryFailed':
    'Die vollständige Vertretungsauswahl konnte nicht geladen werden. Die Team-Auswahl bleibt verfügbar; weitere Personen nach erneuter Aktualisierung.',
  'cockpitProxy.title': 'Im Auftrag erfassen',
  'cockpitProxy.beneficiary': 'Für {name}',
  'cockpitProxy.action': 'Aktion',
  'cockpitProxy.clockIn': 'Jetzt einstempeln',
  'cockpitProxy.manual': 'Abgeschlossene Zeit nachtragen',
  'cockpitProxy.absence': 'Abwesenheit erfassen',
  'cockpitProxy.request': 'Abwesenheit beantragen',
  'cockpitProxy.clockInHelp':
    'Der Server verwendet den aktuellen Zeitpunkt. Die Person stempelt anschließend im normalen Ablauf aus.',
  'cockpitProxy.manualHelp':
    'Nur abgeschlossene Zeiträume in der Vergangenheit. Gesetzliche und vertragliche Pausen werden vom Server abgezogen. Außerhalb der Rahmenzeit bleibt die Genehmigung durch Führungskraft und HR erforderlich.',
  'cockpitProxy.absenceHelp':
    'Direkte Erfassung ohne Antrags-Genehmigungsablauf. Keine Diagnosen, medizinischen Details oder Bescheinigungen eingeben.',
  'cockpitProxy.requestHelp':
    'Der Antrag durchläuft den normalen Vertretungs-, Führungskraft- und HR-Ablauf. Diese Erfassung ist keine Genehmigung.',
  'cockpitProxy.proxyReason': 'Betriebliche Begründung für die Stellvertretung',
  'cockpitProxy.reasonHelp':
    'Pflichtfeld: 5–1000 Zeichen. Nur den betrieblichen Anlass nennen, keine medizinischen Details.',
  'cockpitProxy.reasonInvalid':
    'Bitte eine betriebliche Begründung mit 5–1000 Zeichen eingeben.',
  'cockpitProxy.project': 'Projekt (optional)',
  'cockpitProxy.noProject': 'Ohne Projekt',
  'cockpitProxy.order': 'Service-Auftrag (erforderlich)',
  'cockpitProxy.chooseOrder': 'Service-Auftrag auswählen',
  'cockpitProxy.activity': 'Tätigkeit (optional)',
  'cockpitProxy.billable': 'Abrechenbar',
  'cockpitProxy.note': 'Buchungsnotiz (optional)',
  'cockpitProxy.targetsLoading':
    'Buchungsziele werden für diese Person geladen …',
  'cockpitProxy.targetsFailed':
    'Buchungsziele konnten nicht geladen werden. Vor dem Buchen erneut laden.',
  'cockpitProxy.targetsEmpty':
    'Dieser Person sind keine buchbaren Projekte zugewiesen. Eine Buchung ohne Projekt ist möglich.',
  'cockpitProxy.retry': 'Erneut laden',
  'cockpitProxy.targetInvalid':
    'Bitte die aktuellen Buchungsziele prüfen und einen gültigen Service-Auftrag auswählen.',
  'cockpitProxy.zone': 'Eingaben in Server-Zeitzone: {timeZone}',
  'cockpitProxy.clockInTime': 'Beginn',
  'cockpitProxy.clockOutTime': 'Ende',
  'cockpitProxy.occurrence': 'Zeitpunkt für {field} (Zeitumstellung)',
  'cockpitProxy.chooseOccurrence': 'Zeitpunkt ausdrücklich auswählen',
  'cockpitProxy.gap':
    'Ungültige Ortszeit oder Zeitlücke bei der Zeitumstellung. Bitte einen existierenden Zeitpunkt eingeben.',
  'cockpitProxy.fold':
    'Diese Ortszeit kommt zweimal vor. Bitte den gemeinten Zeitpunkt anhand von UTC-Offset und ISO-Zeit wählen.',
  'cockpitProxy.instant': 'Tatsächlicher ISO-Zeitpunkt: {iso}',
  'cockpitProxy.timeInvalid':
    'Beginn und Ende müssen eindeutig bestimmt sein. Das Ende muss nach dem Beginn liegen und darf nicht in der Zukunft liegen.',
  'cockpitProxy.kind': 'Abwesenheitsart',
  'cockpitProxy.type': 'Antragsart',
  'cockpitProxy.from': 'Von (einschließlich)',
  'cockpitProxy.to': 'Bis (einschließlich)',
  'cockpitProxy.dateInvalid':
    'Bitte gültige Datumswerte eingeben; das Enddatum darf nicht vor dem Startdatum liegen.',
  'cockpitProxy.vacationYear':
    'Urlaub muss innerhalb eines Kalenderjahres liegen. Bitte in zwei Anträge aufteilen.',
  'cockpitProxy.halfDayStart': 'Erster Tag halb',
  'cockpitProxy.halfDayEnd': 'Letzter Tag halb',
  'cockpitProxy.substitute': 'Vertretung (optional)',
  'cockpitProxy.noSubstitute': 'Keine Vertretung',
  'cockpitProxy.requestReason': 'Antragsbegründung (optional)',
  'cockpitProxy.invalid':
    'Bitte alle Pflichtfelder und Längenbegrenzungen prüfen.',
  'cockpitProxy.submit': 'Für {name} speichern',
  'cockpitProxy.saving': 'Wird gespeichert …',
  'cockpitProxy.saved':
    'Erfassung im Auftrag gespeichert. Der normale Genehmigungsablauf bleibt unverändert.',
  'cockpitProxy.failed':
    'Erfassung fehlgeschlagen. Bitte den aktuellen Stand und die Eingaben prüfen und erneut versuchen.',
  'cockpitProxy.unavailable':
    'Stellvertretende Erfassung ist nur für andere Personen im freigegebenen Team möglich.',
  'cockpitProxy.offline':
    'Offline: Stellvertretende Erfassungen sind deaktiviert.',
};

export const cockpitProxyEn: Record<string, string> = {
  'cockpitProxy.directoryFailed':
    'The full substitute directory could not be loaded. Team choices remain available; refresh to select other colleagues.',
  'cockpitProxy.title': 'Record on behalf',
  'cockpitProxy.beneficiary': 'For {name}',
  'cockpitProxy.action': 'Action',
  'cockpitProxy.clockIn': 'Clock in now',
  'cockpitProxy.manual': 'Add completed time retrospectively',
  'cockpitProxy.absence': 'Record an absence',
  'cockpitProxy.request': 'Request an absence',
  'cockpitProxy.clockInHelp':
    'The server uses the current time. The employee clocks out through the normal flow.',
  'cockpitProxy.manualHelp':
    'Completed periods in the past only. The server applies statutory and contractual breaks. Time outside the working frame still requires manager approval and HR confirmation.',
  'cockpitProxy.absenceHelp':
    'Direct recording without a request approval workflow. Do not enter diagnoses, medical details or certificates.',
  'cockpitProxy.requestHelp':
    'The request follows the normal substitute, manager and HR workflow. Recording it does not approve it.',
  'cockpitProxy.proxyReason': 'Operational reason for acting on behalf',
  'cockpitProxy.reasonHelp':
    'Required: 5–1000 characters. Describe the operational reason only, without medical details.',
  'cockpitProxy.reasonInvalid':
    'Enter an operational reason of 5–1000 characters.',
  'cockpitProxy.project': 'Project (optional)',
  'cockpitProxy.noProject': 'No project',
  'cockpitProxy.order': 'Service order (required)',
  'cockpitProxy.chooseOrder': 'Choose a service order',
  'cockpitProxy.activity': 'Activity (optional)',
  'cockpitProxy.billable': 'Billable',
  'cockpitProxy.note': 'Booking note (optional)',
  'cockpitProxy.targetsLoading': 'Loading booking targets for this employee …',
  'cockpitProxy.targetsFailed':
    'Booking targets could not be loaded. Reload before booking.',
  'cockpitProxy.targetsEmpty':
    'This employee has no assigned bookable projects. Booking without a project is possible.',
  'cockpitProxy.retry': 'Reload',
  'cockpitProxy.targetInvalid':
    'Check current booking targets and select a valid service order.',
  'cockpitProxy.zone': 'Input in server time zone: {timeZone}',
  'cockpitProxy.clockInTime': 'Start',
  'cockpitProxy.clockOutTime': 'End',
  'cockpitProxy.occurrence': 'Instant for {field} (clock change)',
  'cockpitProxy.chooseOccurrence': 'Explicitly choose an instant',
  'cockpitProxy.gap':
    'Invalid local time or daylight-saving gap. Enter an existing time.',
  'cockpitProxy.fold':
    'This local time occurs twice. Choose the intended instant using the UTC offset and ISO timestamp.',
  'cockpitProxy.instant': 'Actual ISO instant: {iso}',
  'cockpitProxy.timeInvalid':
    'Resolve both instants. The end must be after the start and must not be in the future.',
  'cockpitProxy.kind': 'Absence kind',
  'cockpitProxy.type': 'Request type',
  'cockpitProxy.from': 'From (inclusive)',
  'cockpitProxy.to': 'To (inclusive)',
  'cockpitProxy.dateInvalid':
    'Enter valid dates; the end date must not precede the start date.',
  'cockpitProxy.vacationYear':
    'Vacation must be within one calendar year. Split it into two requests.',
  'cockpitProxy.halfDayStart': 'First day is a half day',
  'cockpitProxy.halfDayEnd': 'Last day is a half day',
  'cockpitProxy.substitute': 'Substitute (optional)',
  'cockpitProxy.noSubstitute': 'No substitute',
  'cockpitProxy.requestReason': 'Request reason (optional)',
  'cockpitProxy.invalid': 'Check all required fields and length limits.',
  'cockpitProxy.submit': 'Save for {name}',
  'cockpitProxy.saving': 'Saving …',
  'cockpitProxy.saved':
    'Recorded on behalf. The normal approval workflow is unchanged.',
  'cockpitProxy.failed':
    'Recording failed. Check the current state and your input, then try again.',
  'cockpitProxy.unavailable':
    'Recording on behalf is only available for other employees in the permitted team.',
  'cockpitProxy.offline': 'Offline: recording on behalf is disabled.',
};

export const cockpitProxySv: Record<string, string> = {
  'cockpitProxy.directoryFailed':
    'Det gick inte att läsa in hela listan över ersättare. Val inom teamet är fortfarande tillgängliga; uppdatera för att välja andra kollegor.',
  'cockpitProxy.title': 'Registrera som ställföreträdare',
  'cockpitProxy.beneficiary': 'För {name}',
  'cockpitProxy.action': 'Åtgärd',
  'cockpitProxy.clockIn': 'Stämpla in nu',
  'cockpitProxy.manual': 'Registrera avslutad tid i efterhand',
  'cockpitProxy.absence': 'Registrera frånvaro',
  'cockpitProxy.request': 'Ansök om frånvaro',
  'cockpitProxy.clockInHelp':
    'Servern använder aktuell tid. Medarbetaren stämplar sedan ut via det vanliga flödet.',
  'cockpitProxy.manualHelp':
    'Endast avslutade tidsperioder bakåt i tiden. Servern tillämpar lagstadgade och avtalade raster. Tid utanför ramtiden kräver fortfarande godkännande av chef och bekräftelse från HR.',
  'cockpitProxy.absenceHelp':
    'Direktregistrering utan godkännandeflöde för ansökningar. Ange inga diagnoser, medicinska uppgifter eller intyg.',
  'cockpitProxy.requestHelp':
    'Ansökan följer det vanliga flödet via ersättare, chef och HR. Registreringen innebär inte att den godkänns.',
  'cockpitProxy.proxyReason':
    'Verksamhetsmässigt skäl för ställföreträdande registrering',
  'cockpitProxy.reasonHelp':
    'Obligatoriskt: 5–1000 tecken. Beskriv endast det verksamhetsmässiga skälet, utan medicinska uppgifter.',
  'cockpitProxy.reasonInvalid':
    'Ange ett verksamhetsmässigt skäl på 5–1000 tecken.',
  'cockpitProxy.project': 'Projekt (valfritt)',
  'cockpitProxy.noProject': 'Inget projekt',
  'cockpitProxy.order': 'Serviceorder (obligatoriskt)',
  'cockpitProxy.chooseOrder': 'Välj en serviceorder',
  'cockpitProxy.activity': 'Aktivitet (valfritt)',
  'cockpitProxy.billable': 'Fakturerbar',
  'cockpitProxy.note': 'Registreringsanteckning (valfritt)',
  'cockpitProxy.targetsLoading':
    'Läser in registreringsobjekt för den här medarbetaren…',
  'cockpitProxy.targetsFailed':
    'Det gick inte att läsa in registreringsobjekt. Ladda om innan du registrerar.',
  'cockpitProxy.targetsEmpty':
    'Den här medarbetaren har inga tilldelade projekt för tidsregistrering. Det går att registrera utan projekt.',
  'cockpitProxy.retry': 'Ladda om',
  'cockpitProxy.targetInvalid':
    'Kontrollera aktuella registreringsobjekt och välj en giltig serviceorder.',
  'cockpitProxy.zone': 'Inmatning i serverns tidszon: {timeZone}',
  'cockpitProxy.clockInTime': 'Start',
  'cockpitProxy.clockOutTime': 'Slut',
  'cockpitProxy.occurrence': 'Tidpunkt för {field} (tidsomställning)',
  'cockpitProxy.chooseOccurrence': 'Välj tidpunkt uttryckligen',
  'cockpitProxy.gap':
    'Ogiltig lokal tid eller tidslucka vid tidsomställning. Ange en existerande tidpunkt.',
  'cockpitProxy.fold':
    'Den här lokala tiden inträffar två gånger. Välj avsedd tidpunkt med hjälp av UTC-förskjutning och ISO-tidsstämpel.',
  'cockpitProxy.instant': 'Faktisk ISO-tidpunkt: {iso}',
  'cockpitProxy.timeInvalid':
    'Ange båda tidpunkterna entydigt. Sluttiden måste ligga efter starttiden och får inte ligga i framtiden.',
  'cockpitProxy.kind': 'Frånvarotyp',
  'cockpitProxy.type': 'Ansökningstyp',
  'cockpitProxy.from': 'Från (inklusive)',
  'cockpitProxy.to': 'Till (inklusive)',
  'cockpitProxy.dateInvalid':
    'Ange giltiga datum; slutdatumet får inte ligga före startdatumet.',
  'cockpitProxy.vacationYear':
    'Semester måste ligga inom ett och samma kalenderår. Dela upp den i två ansökningar.',
  'cockpitProxy.halfDayStart': 'Första dagen är halvdag',
  'cockpitProxy.halfDayEnd': 'Sista dagen är halvdag',
  'cockpitProxy.substitute': 'Ersättare (valfritt)',
  'cockpitProxy.noSubstitute': 'Ingen ersättare',
  'cockpitProxy.requestReason': 'Orsak till ansökan (valfritt)',
  'cockpitProxy.invalid':
    'Kontrollera alla obligatoriska fält och teckengränser.',
  'cockpitProxy.submit': 'Spara för {name}',
  'cockpitProxy.saving': 'Sparar…',
  'cockpitProxy.saved':
    'Ställföreträdande registrering sparad. Det vanliga godkännandeflödet är oförändrat.',
  'cockpitProxy.failed':
    'Registreringen misslyckades. Kontrollera aktuellt läge och dina uppgifter och försök igen.',
  'cockpitProxy.unavailable':
    'Ställföreträdande registrering är endast tillgänglig för andra medarbetare i ditt behöriga team.',
  'cockpitProxy.offline':
    'Offline: ställföreträdande registrering är inaktiverad.',
};
