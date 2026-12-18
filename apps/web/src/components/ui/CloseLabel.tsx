import { useI18n } from '@/app/i18n';

export function CloseLabel() {
  const { t } = useI18n();
  return <span className="sr-only">{t('common.closeDialog')}</span>;
}
