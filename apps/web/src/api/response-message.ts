import {
  serverErrorDe,
  serverErrorEn,
  serverErrorSv,
} from '../app/server-error-i18n';

type MessageKey = keyof typeof serverErrorEn;
function errorKey(status: number, detail: string, code?: string): MessageKey {
  if (code === 'MFA_SETUP_REQUIRED') return 'errors.mfaSetup';
  if (code === 'PASSWORD_RESET_CONFIRMATION') return 'errors.resetConfirmation';
  if (/last active (HR )?admin/i.test(detail)) return 'errors.lastAdmin';
  if (/personal login|supervisors require|grant a login/i.test(detail))
    return 'errors.loginRequired';
  if (/(email|personal number|personalNo).*(already|unique)/i.test(detail))
    return 'errors.duplicate';
  switch (status) {
    case 0:
      return 'errors.network';
    case 400:
    case 422:
      return 'errors.invalid';
    case 401:
      return 'errors.session';
    case 403:
      return 'errors.forbidden';
    case 404:
      return 'errors.unavailable';
    case 409:
      return 'errors.conflict';
    case 413:
      return 'errors.tooLarge';
    case 429:
      return 'errors.busy';
    default:
      return 'errors.server';
  }
}

/** The document language follows the active UI even when browser storage is unavailable. */
export function responseMessage(status: number, detail: string, code?: string) {
  const language =
    typeof document === 'undefined'
      ? 'en'
      : document.documentElement.lang.split('-')[0];
  const catalog =
    language === 'sv'
      ? serverErrorSv
      : language === 'de'
        ? serverErrorDe
        : serverErrorEn;
  return catalog[errorKey(status, detail, code)];
}
