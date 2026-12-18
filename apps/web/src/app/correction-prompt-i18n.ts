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
  'correction.reply': 'Antworten',
  'correction.replyTitle': 'Auf Korrekturanfrage antworten',
  'correction.replyHint':
    'Prüfe die Zeiten und passe sie bei Bedarf an. Deine Korrektur wird erst nach der Freigabe wirksam.',
  'correction.proposal': 'Unverbindlicher Vorschlag',
  'correction.submitReply': 'Korrektur einreichen',
  'correction.related': 'Zur ursprünglichen Korrekturanfrage',
  'correction.replyConflict':
    'Die Buchung oder die Anfrage hat sich geändert oder die Zeiten überschneiden sich. Prüfe den aktuellen Stand. Die Buchung blieb unverändert.',
  'correction.dismiss': 'Anfrage ohne Änderung schließen',
  'correction.dismissConfirm':
    'Anfrage wirklich schließen? Es wird keine Korrektur eingereicht.',
  'correction.dismissFailed':
    'Die Anfrage konnte nicht geschlossen werden. Bitte den aktuellen Stand prüfen.',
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
  'correction.reply': 'Reply',
  'correction.replyTitle': 'Reply to correction request',
  'correction.replyHint':
    'Review the times and edit them if necessary. Your correction takes effect only after approval.',
  'correction.proposal': 'Suggested times (optional)',
  'correction.submitReply': 'Submit correction',
  'correction.related': 'View original correction request',
  'correction.replyConflict':
    'The booking or request changed, or the times overlap. Check the latest details. No changes were made to the booking.',
  'correction.dismiss': 'Close request without changes',
  'correction.dismissConfirm':
    'Close this request? No correction will be submitted.',
  'correction.dismissFailed':
    'Could not close the request. Check its current status.',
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
  'correction.reply': 'Svara',
  'correction.replyTitle': 'Svara på begäran om korrigering',
  'correction.replyHint':
    'Kontrollera tiderna och ändra dem vid behov. Din korrigering gäller först efter godkännande.',
  'correction.proposal': 'Föreslagna tider (frivilligt)',
  'correction.submitReply': 'Skicka in korrigering',
  'correction.related': 'Visa ursprunglig begäran om korrigering',
  'correction.replyConflict':
    'Registreringen eller begäran har ändrats eller så överlappar tiderna. Kontrollera de aktuella uppgifterna. Registreringen har inte ändrats.',
  'correction.dismiss': 'Avsluta utan ändring',
  'correction.dismissConfirm':
    'Vill du avsluta begäran? Ingen korrigering skickas in.',
  'correction.dismissFailed':
    'Det gick inte att avsluta begäran. Kontrollera aktuell status.',
};
