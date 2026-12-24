export const securityDe = {
  'security.oldShell':
    'Eine ältere App-Version ist gespeichert. Aktualisiere die App vor der Anmeldung oder Buchung. Die Gerätekopplung bleibt erhalten.',
  'security.reloadShell': 'Aktualisieren und neu laden',
  'security.version':
    'Web-App und API passen nicht zusammen. Beide aktualisieren, dann neu laden.',
  'security.unsupported':
    'Bitte HTTPS, dieselbe Adresse für Web und API und einen aktuellen Browser mit Web Locks verwenden.',
  'security.cookie':
    'Geschützte Sitzung nicht möglich. Cookies und Website-Speicher für diese Adresse zulassen und erneut versuchen.',
  'security.auth':
    'Anmeldung fehlgeschlagen. Zugangsdaten und zweiten Faktor prüfen.',
  'security.factor':
    'Passkey abgebrochen oder nicht verfügbar. Verwende ein registriertes Gerät oder einen Ersatzcode.',
  'security.offline':
    'Sicherheitsstatus nicht erreichbar. Verbindung prüfen und neu laden.',
  'security.kiosk':
    'Geräteübernahme nicht bestätigt. In derselben Kiosk-App erneut laden. Website-Daten nicht löschen.',
  'security.deviceUnavailable':
    'Alte Kopplung nicht aktiv. Ursprüngliche App prüfen oder von HR neu koppeln lassen.',
  'security.pending':
    'Lokal gesperrt. Abmeldung am Server steht noch aus. Bitte die Verbindung wiederherstellen.',
  'security.fresh':
    'Bitte neu anmelden und den Vorgang innerhalb von fünf Minuten wiederholen.',
  'security.denied':
    'Vorgang nicht bestätigt. Erneut anmelden und Ersatzweg prüfen.',
  'security.newPassword': 'Neues Passwort (15–128 Zeichen)',
  'security.compatPassword': 'Neues Passwort (12–72 Zeichen)',
  'security.reset':
    'Dein bisheriges Passwort kann nicht automatisch umgestellt werden. Nach Bestätigung per Passkey neu setzen oder HR bzw. den Betreiber um eine sichere Neusetzung bitten.',
  'security.retry': 'Erneut versuchen',
  'security.save': 'Ersatzcodes jetzt sichern',
  'security.once':
    'Nur einmal sichtbar. Bisherige Codes sind ungültig. Getrennt vom Gerät sicher verwahren. Melde dich anschließend erneut an und teste einen Code unter Kontosicherheit.',
  'security.saved': 'Gesichert – neu anmelden',
  'security.normal': 'Zurück zur Anmeldung',
  'security.useCode': 'Passkey verloren? Ersatzcode nutzen',
  'security.code': 'Einmaliger Ersatzcode',
  'security.replace':
    'Verbraucht den Code, beendet bisherige Sitzungen und erlaubt ausschließlich die Einrichtung eines neuen Passkeys. Auch bei Abbruch wird ein weiterer Code benötigt.',
  'security.title': 'Kontosicherheit',
  'security.protected':
    'Geschützte Browsersitzung · Erneuerung per HttpOnly-Cookie',
  'security.legacy':
    'Kompatibilitätsmodus: Zugangsdaten für die Sitzung liegen im Browserspeicher. Für Passkeys muss der Betreiber den geschützten Browserzugang aktivieren.',
  'security.enroll': 'Passkey hinzufügen',
  'security.notice':
    'Zusätzlich zum Passwort. Die Einrichtung beendet alle Sitzungen und ersetzt vorhandene Ersatzcodes. Nur auf einem persönlichen Gerät einrichten.',
  'security.check': 'Einen Code zum Test verbrauchen',
  'security.ready': 'Ersatzweg bestätigt',
  'security.codes': 'Ersatzcodes übrig',
  'security.keys': 'Registrierte Passkeys',
  'security.demo':
    'Für gemeinsam genutzte Demokonten ist die Registrierung gesperrt.',
  'security.events': 'Letzte Sicherheitsereignisse',
  'security.PasskeyRegistered': 'Passkey registriert',
  'security.FactorsReplaced': 'Faktoren ersetzt',
  'security.RecoveryTested': 'Ersatzcode geprüft',
  'security.RecoveryStarted': 'Wiederherstellung gestartet',
  'security.emergency': 'Lokaler Notfallzugang vorbereitet',
  'security.active': 'aktiv',
  'security.inactive': 'nicht aktiv',
  'security.controls': 'Installation',
  'security.strongPasswords': 'Stärkere Passwortrichtlinie',
  'security.restrictedRole': 'Begrenzte Datenbankrechte',
  'security.protectedFiles': 'Verschlüsselung neuer Belege',
  'security.adminMfa': 'Passkey-Pflicht für HR und Inhaber',
  'security.managedKeys': 'Verwaltete Schlüssel',
  'security.unmigrated': 'Noch unverschlüsselte Belege',
} as const;
export const securityEn = {
  'security.oldShell':
    'An older app is cached. Update the app before signing in or recording time. Your device stays paired.',
  'security.reloadShell': 'Update and reload',
  'security.version':
    'The web app and API do not match. Update both, then reload.',
  'security.unsupported':
    'Use HTTPS, one origin for the web app and API, and a current browser with Web Locks.',
  'security.cookie':
    'Unable to open a protected session. Allow cookies and site storage for this address and try again.',
  'security.auth': 'Sign-in failed. Check your credentials and second factor.',
  'security.factor':
    'Passkey cancelled or unavailable. Use a registered device or a recovery code.',
  'security.offline':
    'Security status unavailable. Check your connection and reload.',
  'security.kiosk':
    'Device transfer not confirmed. Reload in the same kiosk app. Do not clear site data.',
  'security.deviceUnavailable':
    'Old pairing inactive. Check the original app or ask HR to pair again.',
  'security.pending':
    'Locked locally. Server sign-out is pending. Please reconnect.',
  'security.fresh': 'Sign in again and retry within five minutes.',
  'security.denied':
    'Not confirmed. Sign in again and check your recovery method.',
  'security.newPassword': 'New password (15–128 characters)',
  'security.compatPassword': 'New password (12–72 characters)',
  'security.reset':
    'Your current password cannot be upgraded automatically. Reset it after passkey verification or ask HR or your operator for a secure reset.',
  'security.retry': 'Try again',
  'security.save': 'Save your recovery codes now',
  'security.once':
    'Shown once. Older codes are invalid. Keep these safe away from this device. Sign in again and test one code in Account security.',
  'security.saved': 'Saved – sign in again',
  'security.normal': 'Back to sign-in',
  'security.useCode': 'Lost your passkey? Use a recovery code',
  'security.code': 'Single-use recovery code',
  'security.replace':
    'Consumes the code, ends existing sessions and only permits registration of a replacement passkey. Cancelling will require another code.',
  'security.title': 'Account security',
  'security.protected': 'Protected browser session · HttpOnly refresh cookie',
  'security.legacy':
    'Compatibility mode: session credentials are in browser storage. The operator must enable protected browser access for passkeys.',
  'security.enroll': 'Add a passkey',
  'security.notice':
    'Used in addition to your password. Setup ends all sessions and replaces previous recovery codes. Use only a personal device.',
  'security.check': 'Use up one code to test recovery',
  'security.ready': 'Recovery checked',
  'security.codes': 'Recovery codes left',
  'security.keys': 'Registered passkeys',
  'security.demo': 'Registration is disabled on shared demo accounts.',
  'security.events': 'Recent security events',
  'security.PasskeyRegistered': 'Passkey registered',
  'security.FactorsReplaced': 'Factors replaced',
  'security.RecoveryTested': 'Recovery code verified',
  'security.RecoveryStarted': 'Recovery started',
  'security.emergency': 'Local emergency recovery prepared',
  'security.active': 'enabled',
  'security.inactive': 'disabled',
  'security.controls': 'Installation',
  'security.strongPasswords': 'Stronger password policy',
  'security.restrictedRole': 'Restricted database privileges',
  'security.protectedFiles': 'Encrypt new attachments',
  'security.adminMfa': 'Require passkeys for HR and owners',
  'security.managedKeys': 'Managed keys',
  'security.unmigrated': 'Unencrypted attachments remaining',
} as const;
export const securitySv = {
  'security.oldShell':
    'En äldre appversion är sparad. Uppdatera appen innan du loggar in eller stämplar. Enheten förblir parkopplad.',
  'security.reloadShell': 'Uppdatera och ladda om',
  'security.version':
    'Webbappen och API:et har olika versioner. Uppdatera båda och ladda om.',
  'security.unsupported':
    'Använd HTTPS, samma ursprung för webb och API och en aktuell webbläsare med Web Locks.',
  'security.cookie':
    'Det gick inte att starta en skyddad session. Tillåt kakor och webbplatslagring för adressen och försök igen.',
  'security.auth':
    'Inloggningen misslyckades. Kontrollera dina uppgifter och den andra faktorn.',
  'security.factor':
    'Nyckeln avbröts eller är inte tillgänglig. Använd en registrerad enhet eller en återställningskod.',
  'security.offline':
    'Säkerhetsstatus är inte tillgänglig. Kontrollera anslutningen och ladda om.',
  'security.kiosk':
    'Enhetsöverföringen är inte bekräftad. Ladda om i samma kioskapp. Rensa inte webbplatsdata.',
  'security.deviceUnavailable':
    'Den gamla kopplingen är inaktiv. Kontrollera den ursprungliga appen eller be HR att koppla igen.',
  'security.pending': 'Lokalt låst. Utloggning på servern väntar. Återanslut.',
  'security.fresh': 'Logga in igen och försök på nytt inom fem minuter.',
  'security.denied':
    'Åtgärden bekräftades inte. Logga in igen och kontrollera återställningsmetoden.',
  'security.newPassword': 'Nytt lösenord (15–128 tecken)',
  'security.compatPassword': 'Nytt lösenord (12–72 tecken)',
  'security.reset':
    'Ditt nuvarande lösenord kan inte uppgraderas automatiskt. Byt det efter verifiering med en nyckel eller be HR eller driftansvarig om en säker återställning.',
  'security.retry': 'Försök igen',
  'security.save': 'Spara återställningskoderna nu',
  'security.once':
    'Visas bara en gång. Tidigare koder är ogiltiga. Förvara dessa säkert och separat från enheten. Logga sedan in igen och testa en kod under Kontosäkerhet.',
  'security.saved': 'Sparat – logga in igen',
  'security.normal': 'Tillbaka till inloggningen',
  'security.useCode': 'Har du förlorat nyckeln? Använd en återställningskod',
  'security.code': 'Återställningskod för engångsbruk',
  'security.replace':
    'Förbrukar koden, avslutar tidigare sessioner och tillåter endast registrering av en ersättningsnyckel. Om du avbryter behöver du en ny kod.',
  'security.title': 'Kontosäkerhet',
  'security.protected':
    'Skyddad webbläsarsession · förnyelse med HttpOnly-kaka',
  'security.legacy':
    'Kompatibilitetsläge: sessionsuppgifter lagras i webbläsaren. Driftansvarig måste aktivera skyddad åtkomst för nycklar.',
  'security.enroll': 'Lägg till nyckel',
  'security.notice':
    'Används utöver ditt lösenord. Registreringen avslutar alla sessioner och ersätter tidigare koder. Använd bara en personlig enhet.',
  'security.check': 'Använd en kod för att testa återställning',
  'security.ready': 'Återställning bekräftad',
  'security.codes': 'Återstående återställningskoder',
  'security.keys': 'Registrerade nycklar',
  'security.demo': 'Registrering är spärrad för delade demokonton.',
  'security.events': 'Senaste säkerhetshändelser',
  'security.PasskeyRegistered': 'Nyckel registrerad',
  'security.FactorsReplaced': 'Faktorer ersatta',
  'security.RecoveryTested': 'Återställningskod verifierad',
  'security.RecoveryStarted': 'Återställning startad',
  'security.emergency': 'Lokal nödåterställning förberedd',
  'security.active': 'aktiv',
  'security.inactive': 'inaktiv',
  'security.controls': 'Installation',
  'security.strongPasswords': 'Starkare lösenordspolicy',
  'security.restrictedRole': 'Begränsade databasbehörigheter',
  'security.protectedFiles': 'Kryptera nya bilagor',
  'security.adminMfa': 'Kräv nycklar för HR och ägare',
  'security.managedKeys': 'Hanterade nycklar',
  'security.unmigrated': 'Kvarvarande okrypterade bilagor',
} as const;
