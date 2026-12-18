export const correctionPromptDe = {
  'correction.requestAction': 'Korrektur anfordern',
  'correction.pendingEmployee': 'Korrektur angefordert – Antwort ausstehend',
  'correction.adjustmentPending': 'Zeitkorrektur in Prüfung',
  'correction.nonBinding':
    'Die Person erhält eine Nachricht unter „Eigene Anträge“. Erst nach ihrer Antwort und der Freigabe ändert sich die Buchung.',
  'correction.originalBooking': 'Ursprüngliche Buchung',
  'correction.reasonHint': 'Was soll die Person prüfen? Maximal 2.000 Zeichen.',
  'correction.suggestToggle': 'Zeiten vorschlagen',
  'correction.suggestHint':
    'Die Person kann beide Zeiten vor dem Absenden ändern.',
  'correction.suggestedFrom': 'Vorgeschlagener Beginn',
  'correction.suggestedTo': 'Vorgeschlagenes Ende',
  'correction.submit': 'Anfrage senden',
  'correction.saving': 'Wird gesendet …',
  'correction.suggestionOrder':
    'Das Ende muss nach dem Beginn liegen und darf nicht in der Zukunft liegen.',
  'correction.conflict':
    'Die Buchung hat sich geändert oder es gibt eine Überschneidung. Bitte die aktualisierte Übersicht und die Zeiten prüfen.',
  'correction.forbidden':
    'Für diese Buchung darf keine Korrektur angefordert werden.',
  'correction.invalid': 'Bitte Begründung und vorgeschlagene Zeiten prüfen.',
  'correction.failed': 'Die Korrekturanfrage konnte nicht gesendet werden.',
  'enum.CorrectionPrompt': 'Korrekturanfrage',
  'enum.Answered': 'Beantwortet',
  'enum.PendingEmployee': 'Wartet auf Antwort',
  'enum.CorrectionRequested': 'Korrektur angefordert',
  'enum.CorrectionAnswered': 'Korrekturanfrage beantwortet',
};

export const correctionPromptEn: Record<
  keyof typeof correctionPromptDe,
  string
> = {
  'correction.requestAction': 'Request correction',
  'correction.pendingEmployee': 'Correction requested – awaiting reply',
  'correction.adjustmentPending': 'Time correction under review',
  'correction.nonBinding':
    'The employee will see this in My requests. The booking only changes after they reply and the correction is approved.',
  'correction.originalBooking': 'Original booking',
  'correction.reasonHint':
    'What should the employee check? Up to 2,000 characters.',
  'correction.suggestToggle': 'Suggest times',
  'correction.suggestHint':
    'The employee can edit both times before submitting.',
  'correction.suggestedFrom': 'Suggested start',
  'correction.suggestedTo': 'Suggested end',
  'correction.submit': 'Send request',
  'correction.saving': 'Sending…',
  'correction.suggestionOrder':
    'The end must be after the start and cannot be in the future.',
  'correction.conflict':
    'The booking changed or there is a conflict. Check the refreshed report and the proposed times.',
  'correction.forbidden': 'You cannot request a correction for this booking.',
  'correction.invalid': 'Check the reason and the suggested times.',
  'correction.failed': 'Could not send the correction request.',
  'enum.CorrectionPrompt': 'Correction request',
  'enum.Answered': 'Answered',
  'enum.PendingEmployee': 'Awaiting reply',
  'enum.CorrectionRequested': 'Correction requested',
  'enum.CorrectionAnswered': 'Correction request answered',
};

export const correctionPromptSv: Record<
  keyof typeof correctionPromptDe,
  string
> = {
  'correction.requestAction': 'Begär korrigering',
  'correction.pendingEmployee': 'Korrigering begärd – väntar på svar',
  'correction.adjustmentPending': 'Tidskorrigering granskas',
  'correction.nonBinding':
    'Medarbetaren ser din begäran under Mina ansökningar. Registreringen ändras först när medarbetaren har svarat och korrigeringen har godkänts.',
  'correction.originalBooking': 'Ursprunglig tidsregistrering',
  'correction.reasonHint':
    'Vad ska medarbetaren kontrollera? Högst 2 000 tecken.',
  'correction.suggestToggle': 'Föreslå tider',
  'correction.suggestHint':
    'Medarbetaren kan ändra båda tiderna innan svaret skickas.',
  'correction.suggestedFrom': 'Föreslagen starttid',
  'correction.suggestedTo': 'Föreslagen sluttid',
  'correction.submit': 'Skicka begäran',
  'correction.saving': 'Skickar …',
  'correction.suggestionOrder':
    'Sluttiden måste vara efter starttiden och får inte ligga i framtiden.',
  'correction.conflict':
    'Registreringen har ändrats eller tiderna överlappar. Kontrollera den uppdaterade rapporten och de föreslagna tiderna.',
  'correction.forbidden':
    'Du kan inte begära en korrigering för den här registreringen.',
  'correction.invalid': 'Kontrollera motiveringen och de föreslagna tiderna.',
  'correction.failed': 'Det gick inte att skicka begäran om korrigering.',
  'enum.CorrectionPrompt': 'Begäran om korrigering',
  'enum.Answered': 'Besvarad',
  'enum.PendingEmployee': 'Väntar på svar',
  'enum.CorrectionRequested': 'Korrigering begärd',
  'enum.CorrectionAnswered': 'Begäran om korrigering besvarad',
};
