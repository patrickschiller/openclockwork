export const workingTimeDe: Record<string, string> = {
  'frameApproval.event.HrVoided': 'Von HR storniert',
  'duration.warning': 'Ungewöhnlich lange Buchung über 24 Stunden',
  'duration.confirm':
    'Ich habe beide Zeitpunkte und die gesamte Dauer für diese Freigabestufe geprüft.',
  'duration.total': '{hours} Std. {minutes} Min. {seconds} Sek.',
  'hrVoid.action': 'Buchung stornieren',
  'hrVoid.effect':
    'Das Storno betrifft die gesamte Buchung, auch außerhalb dieses Berichts. Salden und neue Exporte ändern sich rückwirkend. Die Historie bleibt erhalten.',
  'hrVoid.reason': 'Stornogrund (Pflichtfeld, im Prüfverlauf sichtbar)',
  'hrVoid.confirm': 'Ich bestätige das Storno der gesamten Buchung.',
  'hrVoid.submit': 'Jetzt stornieren',
  'hrVoid.failed':
    'Storno fehlgeschlagen. Prüfe den aktuellen Stand und offene Korrekturen, bevor du es erneut versuchst.',
  'reports.accessDenied':
    'Diese Seite ist Führungskräften und HR-Admins vorbehalten.',
  'reports.scope.Manager':
    'Eigene Teammitglieder – der Server begrenzt die Auswahl und Auswertung auf dein zugewiesenes Team.',
  'reports.scope.HRAdmin':
    'Alle Mitarbeiter:innen – HR kann organisationsweit auswerten.',
  'reports.creditedGross': 'Anrechenbares Brutto',
  'reports.afterRegularEnd': 'Nach regulärem Ende',
  'reports.afterRegularEndDay': 'Tagessumme: {duration}',
  'reports.workdayNotApplicable': 'Nicht anwendbar',
  'reports.workdayMetricsHint':
    'Die Zeit nach regulärem Ende ist die erfasste Dauer in diesem Zeitraum. Abzüge und Soll/Ist-Differenzen stehen in eigenen Feldern.',
  'reports.period': 'Zeitraum',
  'reports.week': 'Woche',
  'reports.month': 'Monat',
  'reports.custom': 'Benutzerdefiniert',
  'reports.employeesFailed':
    'Die Mitarbeiter-Auswahl konnte nicht geladen werden.',
  'comparison.title': 'Soll/Ist-Vergleich',
  'comparison.description':
    'Vertragliches Soll und erfasste Netto-Arbeitszeit für denselben gewählten Zeitraum – auch für Personen ohne Buchungen.',
  'comparison.target': 'Soll',
  'comparison.actual': 'Ist (vorläufig)',
  'comparison.difference': 'Differenz (Ist − Soll)',
  'comparison.absences': 'Berücksichtigte Abwesenheiten',
  'comparison.absences.one': '1 Abwesenheitstag',
  'comparison.absences.many': '{count} Abwesenheitstage',
  'comparison.absences.fullDay': 'ganztägig',
  'comparison.absences.halfDay': 'halbtägig',
  'comparison.absences.dailyTime':
    'Tagessoll {target} · Soll um {reduction} reduziert · Ist {actual}',
  'comparison.indicator': 'Einordnung',
  'comparison.openEntries': 'Offene Buchungen (nicht enthalten)',
  'comparison.hours': '{hours} h',
  'comparison.period':
    '{from} – {to} · Zeitzone: {timeZone} · Netto-Arbeitszeit',
  'comparison.provisional':
    'Vorläufiges Ist: Abgeschlossene Buchungen mit Status „Ausstehend“ oder „Genehmigt“ zählen nach Pausenabzug. Offene, abgelehnte und ungültige Buchungen zählen nicht.',
  'comparison.notAccount':
    'Die Differenz gilt nur für diesen Zeitraum. Sie ist kein fortgeschriebenes Überstundenkonto und enthält keinen Eröffnungssaldo.',
  'comparison.reviewHint':
    'Ab +{hours} h Differenz wird eine Prüfung des gewählten Zeitraums empfohlen. Dies ist weder eine gesetzliche Grenze noch eine rechtliche Bewertung.',
  'comparison.empty':
    'Keine Mitarbeiter:innen für die gewählte Auswahl vorhanden.',
  'comparison.historyGap':
    'Soll unbekannt: Bestätigte Vertragshistorie fehlt. HR muss die Vertragsdaten für diese Tage bestätigen.',
  'comparison.unknownDates': 'Tage ohne bestätigte Vertragsdaten: {dates}',
  'comparison.indicator.Unknown': 'Unbekannt',
  'comparison.indicator.Negative': 'Unter Soll',
  'comparison.indicator.Balanced': 'Ausgeglichen',
  'comparison.indicator.Positive': 'Über Soll',
  'comparison.indicator.Excess': 'Prüfung empfohlen (ab +10 h)',
  'contracts.title': 'Bestätigte Vertragszeiträume',
  'contracts.description':
    'Nur HR bestätigt historische Vertragsdaten. Ohne Bestätigung bleiben auch bekannte Altdaten für den Soll-Vergleich unbekannt.',
  'contracts.snapshotHint':
    'Jeder bestätigte Zeitraum speichert eigene Vertrags-, Arbeitstage- und Feiertagsdaten, keinen Live-Verweis auf einen Arbeitszeitplan. Spätere Profil- oder Planänderungen ändern die bestätigte Historie nicht. HR muss dafür einen neuen wirksamen Zeitraum hinzufügen.',
  'contracts.empty':
    'Noch keine bestätigten Vertragszeiträume. Das historische Soll ist unbekannt.',
  'contracts.loadFailed': 'Die Vertragshistorie konnte nicht geladen werden.',
  'contracts.refresh': 'Vertragshistorie aktualisieren',
  'contracts.history': 'Bestätigte Historie (nur lesbar)',
  'contracts.new': 'Neuen Vertragszeitraum bestätigen',
  'contracts.unconfirmed':
    'UNBESTÄTIGTER ENTWURF: Die vorausgefüllten aktuellen Stammdaten und Planwerte sind nur ein Vorschlag, kein Nachweis für historische Vertragsdaten. Bitte alle Angaben für den wirksamen Zeitraum prüfen.',
  'contracts.effectiveFrom': 'Vertrag gültig ab',
  'contracts.effectiveTo': 'Vertrag gültig bis (optional, einschließlich)',
  'contracts.employmentStart': 'Vertraglicher Beschäftigungsbeginn',
  'contracts.employmentEnd': 'Vertragliches Beschäftigungsende (optional)',
  'contracts.weeklyHours': 'Vertrags-Wochenstunden',
  'contracts.timeModel': 'Vertrags-Zeitmodell',
  'contracts.workingDays': 'Vertragliche Arbeitstage',
  'contracts.scheduleLabel': 'Planbezeichnung als Momentaufnahme (optional)',
  'contracts.holidayCalendar': 'Vertraglicher Feiertagskalender',
  'contracts.holidayDates': 'Vertragliche zusätzliche Feiertage',
  'contracts.confirmationNote': 'Bestätigungsnotiz (Pflicht)',
  'contracts.noteHint':
    '5–1000 Zeichen: Quelle und Prüfung der Vertragsdaten dokumentieren.',
  'contracts.confirm':
    'Ich bestätige diese Vertragsdaten für den angegebenen Zeitraum ausdrücklich als HR.',
  'contracts.save': 'Vertragszeitraum bestätigen',
  'contracts.saved':
    'Vertragszeitraum bestätigt. Die Auswertung wird aktualisiert.',
  'contracts.saveFailed': 'Der Vertragszeitraum konnte nicht bestätigt werden.',
  'contracts.conflict':
    'Die Vertragshistorie wurde geändert oder der Zeitraum überschneidet sich. Bitte die Historie aktualisieren, den Zeitraum prüfen und gegebenenfalls die Ablösung erneut auswählen.',
  'contracts.supersedes': 'Bisherigen Zeitraum ablösen (optional)',
  'contracts.noSupersession':
    'Eigenständigen, nicht überlappenden Zeitraum hinzufügen',
  'contracts.supersessionHint':
    'Eine Ablösung beendet nur den ausgewählten bisherigen Zeitraum am Tag vor dem neuen Beginn (einschließlich). Der neue Beginn muss später als dessen Beginn und noch innerhalb des bisherigen Zeitraums liegen. Andere Überschneidungen sind nicht zulässig; bestätigte Fakten können nicht überschrieben oder gelöscht werden.',
  'contracts.invalid':
    'Bitte gültige Datumsgrenzen, Wochenstunden (0–168, höchstens 2 Nachkommastellen) und eine Bestätigungsnotiz angeben. Positive Wochenstunden benötigen Arbeitstage mit höchstens 24 Stunden je Tag. Bei einer Ablösung muss der neue Beginn nach dem bisherigen Beginn liegen.',
  'contracts.openEnded': 'unbefristet',
  'contracts.confirmedBy': 'Bestätigt von',
  'contracts.actorUnavailable': 'Person nicht mehr verfügbar',
  'contracts.revision': 'Revision',
  'contracts.createdAt': 'Erstellt am',
};

export const workingTimeEn: Record<string, string> = {
  'frameApproval.event.HrVoided': 'Voided by HR',
  'duration.warning': 'Unusually long interval over 24 hours',
  'duration.confirm':
    'I checked both timestamps and the full duration for this approval stage.',
  'duration.total': '{hours} h {minutes} min {seconds} s',
  'hrVoid.action': 'Void booking',
  'hrVoid.effect':
    'This affects the entire booking, including time outside this report. Balances and new exports change retroactively. The history is preserved.',
  'hrVoid.reason':
    'Reason for voiding (required, visible in the audit history)',
  'hrVoid.confirm': 'I confirm voiding the entire booking.',
  'hrVoid.submit': 'Void now',
  'hrVoid.failed':
    'Could not void the booking. Check the latest version and any open corrections before retrying.',
  'reports.accessDenied': 'This page is reserved for managers and HR admins.',
  'reports.scope.Manager':
    'Your team members – the server restricts the selection and report to your assigned team.',
  'reports.scope.HRAdmin':
    'All employees – HR can report across the organisation.',
  'reports.creditedGross': 'Credited gross time',
  'reports.afterRegularEnd': 'After scheduled end',
  'reports.afterRegularEndDay': 'Day total: {duration}',
  'reports.workdayNotApplicable': 'Not applicable',
  'reports.workdayMetricsHint':
    'Time after scheduled end is the duration recorded in that interval. Break deductions and target/actual differences are shown separately.',
  'reports.period': 'Period',
  'reports.week': 'Week',
  'reports.month': 'Month',
  'reports.custom': 'Custom',
  'reports.employeesFailed': 'The employee selection could not be loaded.',
  'comparison.title': 'Target/actual comparison',
  'comparison.description':
    'Contractual target and recorded net working time for the same selected period, including employees without entries.',
  'comparison.target': 'Target',
  'comparison.actual': 'Actual (provisional)',
  'comparison.difference': 'Difference (actual − target)',
  'comparison.absences': 'Covered absences',
  'comparison.absences.one': '1 absence day',
  'comparison.absences.many': '{count} absence days',
  'comparison.absences.fullDay': 'full day',
  'comparison.absences.halfDay': 'half day',
  'comparison.absences.dailyTime':
    'Daily target {target} · Target reduced by {reduction} · Actual {actual}',
  'comparison.indicator': 'Indicator',
  'comparison.openEntries': 'Open entries (excluded)',
  'comparison.hours': '{hours} h',
  'comparison.period':
    '{from} – {to} · Time zone: {timeZone} · Net working time',
  'comparison.provisional':
    'Provisional actual: Closed entries with status “Pending” or “Approved” count after break deduction. Open, rejected and voided entries are excluded.',
  'comparison.notAccount':
    'The difference applies only to this period. It is not a carried-forward overtime account and includes no opening balance.',
  'comparison.reviewHint':
    'A difference of +{hours} h or more flags the selected period for review. This is neither a statutory limit nor a legal assessment.',
  'comparison.empty': 'No employees for the selected filters.',
  'comparison.historyGap':
    'Target unknown: Confirmed contract history is missing. HR must confirm the contract facts for these dates.',
  'comparison.unknownDates': 'Dates without confirmed contract facts: {dates}',
  'comparison.indicator.Unknown': 'Unknown',
  'comparison.indicator.Negative': 'Below target',
  'comparison.indicator.Balanced': 'Balanced',
  'comparison.indicator.Positive': 'Above target',
  'comparison.indicator.Excess': 'Review recommended (from +10 h)',
  'contracts.title': 'Confirmed contract periods',
  'contracts.description':
    'Only HR confirms historical contract facts. Even known legacy data remains unknown for target comparisons until confirmed.',
  'contracts.snapshotHint':
    'Each confirmed period stores its own contract, working-day and holiday facts, not a live schedule reference. Later profile or schedule edits do not change confirmed history. HR must add a new effective period for changes.',
  'contracts.empty':
    'No confirmed contract periods yet. Historical targets are unknown.',
  'contracts.loadFailed': 'Contract history could not be loaded.',
  'contracts.refresh': 'Refresh contract history',
  'contracts.history': 'Confirmed history (read-only)',
  'contracts.new': 'Confirm a new contract period',
  'contracts.unconfirmed':
    'UNCONFIRMED DRAFT: Prefilled current profile and schedule values are suggestions only, not evidence of historical contract facts. Check every fact for the effective period.',
  'contracts.effectiveFrom': 'Contract effective from',
  'contracts.effectiveTo': 'Contract effective to (optional, inclusive)',
  'contracts.employmentStart': 'Contractual employment start',
  'contracts.employmentEnd': 'Contractual employment end (optional)',
  'contracts.weeklyHours': 'Contract weekly hours',
  'contracts.timeModel': 'Contract time model',
  'contracts.workingDays': 'Contract working days',
  'contracts.scheduleLabel': 'Schedule label snapshot (optional)',
  'contracts.holidayCalendar': 'Contract holiday calendar',
  'contracts.holidayDates': 'Contract additional holidays',
  'contracts.confirmationNote': 'Confirmation note (required)',
  'contracts.noteHint':
    '5–1000 characters: Document the source and verification of the contract facts.',
  'contracts.confirm':
    'As HR, I explicitly confirm these contract facts for the stated period.',
  'contracts.save': 'Confirm contract period',
  'contracts.saved':
    'Contract period confirmed. The report is being refreshed.',
  'contracts.saveFailed': 'The contract period could not be confirmed.',
  'contracts.conflict':
    'Contract history changed or the period overlaps. Refresh history, check the dates and reselect the period to supersede if needed.',
  'contracts.supersedes': 'Supersede an existing period (optional)',
  'contracts.noSupersession': 'Add an independent, non-overlapping period',
  'contracts.supersessionHint':
    'Superseding only ends the selected old period on the day before the new start (inclusive). The new start must be later than its start and still within the existing period. Other overlaps are not allowed; confirmed facts cannot be rewritten or deleted.',
  'contracts.invalid':
    'Enter valid date boundaries, weekly hours (0–168, at most 2 decimal places) and a confirmation note. Positive weekly hours require working days with at most 24 hours per day. When superseding, the new start must be later than the old start.',
  'contracts.openEnded': 'open-ended',
  'contracts.confirmedBy': 'Confirmed by',
  'contracts.actorUnavailable': 'Person no longer available',
  'contracts.revision': 'Revision',
  'contracts.createdAt': 'Created at',
};

export const workingTimeSv: Record<string, string> = {
  'frameApproval.event.HrVoided': 'Makulerad av HR',
  'duration.warning': 'Ovanligt lång tidsperiod över 24 timmar',
  'duration.confirm':
    'Jag har kontrollerat båda tidpunkterna och hela tidsperioden för detta godkännandesteg.',
  'duration.total': '{hours} h {minutes} min {seconds} s',
  'hrVoid.action': 'Makulera bokning',
  'hrVoid.effect':
    'Makuleringen gäller hela bokningen, även tid utanför rapporten. Saldon och nya exporter ändras retroaktivt. Historiken bevaras.',
  'hrVoid.reason': 'Orsak till makulering (obligatorisk, synlig i historiken)',
  'hrVoid.confirm': 'Jag bekräftar att hela bokningen ska makuleras.',
  'hrVoid.submit': 'Makulera nu',
  'hrVoid.failed':
    'Det gick inte att makulera bokningen. Kontrollera aktuell version och öppna korrigeringar innan du försöker igen.',
  'reports.accessDenied':
    'Den här sidan är reserverad för chefer och HR-administratörer.',
  'reports.scope.Manager':
    'Dina teammedlemmar – servern begränsar urvalet och rapporten till ditt tilldelade team.',
  'reports.scope.HRAdmin':
    'Alla medarbetare – HR kan ta fram rapporter för hela organisationen.',
  'reports.creditedGross': 'Tillgodoräknad bruttotid',
  'reports.afterRegularEnd': 'Efter ordinarie sluttid',
  'reports.afterRegularEndDay': 'Dagssumma: {duration}',
  'reports.workdayNotApplicable': 'Ej tillämpligt',
  'reports.workdayMetricsHint':
    'Tid efter ordinarie sluttid är den registrerade varaktigheten i det intervallet. Rastavdrag och differenser mellan mål och utfall visas separat.',
  'reports.period': 'Period',
  'reports.week': 'Vecka',
  'reports.month': 'Månad',
  'reports.custom': 'Anpassad',
  'reports.employeesFailed': 'Det gick inte att läsa in medarbetarurvalet.',
  'comparison.title': 'Jämförelse av mål och utfall',
  'comparison.description':
    'Avtalat mål och registrerad nettoarbetstid för samma valda period, inklusive medarbetare utan tidsregistreringar.',
  'comparison.target': 'Mål',
  'comparison.actual': 'Utfall (preliminärt)',
  'comparison.difference': 'Differens (utfall − mål)',
  'comparison.absences': 'Medräknad frånvaro',
  'comparison.absences.one': '1 frånvarodag',
  'comparison.absences.many': '{count} frånvarodagar',
  'comparison.absences.fullDay': 'heldag',
  'comparison.absences.halfDay': 'halvdag',
  'comparison.absences.dailyTime':
    'Dagsmål {target} · Mål reducerat med {reduction} · Utfall {actual}',
  'comparison.indicator': 'Indikator',
  'comparison.openEntries': 'Öppna tidsregistreringar (ingår ej)',
  'comparison.hours': '{hours} h',
  'comparison.period': '{from} – {to} · Tidszon: {timeZone} · Nettoarbetstid',
  'comparison.provisional':
    'Preliminärt utfall: Avslutade tidsregistreringar med status ”Väntande” eller ”Godkänd” räknas efter rastavdrag. Öppna, avvisade och ogiltigförklarade tidsregistreringar ingår inte.',
  'comparison.notAccount':
    'Differensen gäller endast för den här perioden. Det är inte ett löpande övertidskonto och innehåller inget ingående saldo.',
  'comparison.reviewHint':
    'En differens på +{hours} h eller mer markerar den valda perioden för granskning. Detta är varken en lagstadgad gräns eller en juridisk bedömning.',
  'comparison.empty': 'Inga medarbetare för de valda filtren.',
  'comparison.historyGap':
    'Mål okänt: Bekräftad avtalshistorik saknas. HR måste bekräfta avtalsuppgifterna för dessa datum.',
  'comparison.unknownDates': 'Datum utan bekräftade avtalsuppgifter: {dates}',
  'comparison.indicator.Unknown': 'Okänt',
  'comparison.indicator.Negative': 'Under mål',
  'comparison.indicator.Balanced': 'I balans',
  'comparison.indicator.Positive': 'Över mål',
  'comparison.indicator.Excess': 'Granskning rekommenderas (från +10 h)',
  'contracts.title': 'Bekräftade avtalsperioder',
  'contracts.description':
    'Endast HR bekräftar historiska avtalsuppgifter. Även kända äldre uppgifter förblir okända vid jämförelse mot mål tills de har bekräftats.',
  'contracts.snapshotHint':
    'Varje bekräftad period lagrar sina egna avtals-, arbetsdags- och helgdagsuppgifter, inte en direkt koppling till ett arbetsschema. Senare ändringar i profil eller arbetsschema påverkar inte bekräftad historik. Vid ändringar måste HR lägga till en ny gällande period.',
  'contracts.empty':
    'Inga bekräftade avtalsperioder ännu. Historiska mål är okända.',
  'contracts.loadFailed': 'Det gick inte att läsa in avtalshistoriken.',
  'contracts.refresh': 'Uppdatera avtalshistorik',
  'contracts.history': 'Bekräftad historik (skrivskyddad)',
  'contracts.new': 'Bekräfta en ny avtalsperiod',
  'contracts.unconfirmed':
    'OBEKRÄFTAT UTKAST: Förifyllda aktuella profil- och schemavärden är endast förslag och utgör inget bevis på historiska avtalsuppgifter. Kontrollera varje uppgift för den gällande perioden.',
  'contracts.effectiveFrom': 'Avtal gäller från',
  'contracts.effectiveTo': 'Avtal gäller till (valfritt, inklusive)',
  'contracts.employmentStart': 'Avtalad anställningsstart',
  'contracts.employmentEnd': 'Avtalat anställningsslut (valfritt)',
  'contracts.weeklyHours': 'Avtalad veckoarbetstid',
  'contracts.timeModel': 'Avtalad arbetstidsmodell',
  'contracts.workingDays': 'Avtalade arbetsdagar',
  'contracts.scheduleLabel': 'Ögonblicksbild av schemanamn (valfritt)',
  'contracts.holidayCalendar': 'Avtalad helgdagskalender',
  'contracts.holidayDates': 'Ytterligare avtalade helgdagar',
  'contracts.confirmationNote': 'Bekräftelseanteckning (obligatoriskt)',
  'contracts.noteHint':
    '5–1000 tecken: Dokumentera källan och verifieringen av avtalsuppgifterna.',
  'contracts.confirm':
    'I egenskap av HR bekräftar jag uttryckligen dessa avtalsuppgifter för den angivna perioden.',
  'contracts.save': 'Bekräfta avtalsperiod',
  'contracts.saved': 'Avtalsperioden är bekräftad. Rapporten uppdateras.',
  'contracts.saveFailed': 'Det gick inte att bekräfta avtalsperioden.',
  'contracts.conflict':
    'Avtalshistoriken har ändrats eller så överlappar perioden. Uppdatera historiken, kontrollera datumen och välj vid behov på nytt vilken period som ska ersättas.',
  'contracts.supersedes': 'Ersätt en befintlig period (valfritt)',
  'contracts.noSupersession':
    'Lägg till en fristående, icke-överlappande period',
  'contracts.supersessionHint':
    'Att ersätta en period avslutar endast den valda äldre perioden dagen före det nya startdatumet (inklusive). Det nya startdatumet måste ligga efter den äldre periodens startdatum och inom den befintliga perioden. Andra överlappningar är inte tillåtna; bekräftade uppgifter kan varken skrivas om eller tas bort.',
  'contracts.invalid':
    'Ange giltiga datumgränser, veckoarbetstid (0–168 timmar, högst 2 decimaler) och en bekräftelseanteckning. Positiv veckoarbetstid kräver arbetsdagar med högst 24 timmar per dag. När en period ersätts måste det nya startdatumet ligga efter det tidigare startdatumet.',
  'contracts.openEnded': 'tillsvidare',
  'contracts.confirmedBy': 'Bekräftad av',
  'contracts.actorUnavailable': 'Personen är inte längre tillgänglig',
  'contracts.revision': 'Revision',
  'contracts.createdAt': 'Skapad',
};
