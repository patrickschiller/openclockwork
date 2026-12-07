import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { useI18n } from '../app/i18n';

export function EmployeeAdministrationDesktopNotice() {
  const { t } = useI18n();
  const { key, pathname } = useLocation();
  const url = `${window.location.origin}${pathname}`;
  const linkFieldId = useId();
  const [feedback, setFeedback] = useState<{
    locationKey: string;
    status: 'copied' | 'copyManually';
  }>();
  const status = feedback?.locationKey === key ? feedback.status : undefined;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ locationKey: key, status: 'copied' });
    } catch {
      setFeedback({ locationKey: key, status: 'copyManually' });
    }
  };

  return (
    <Card className="mx-auto min-w-0 max-w-lg">
      <CardHeader className="p-4 sm:p-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('employeeDirectory.desktop.title')}
        </h1>
        <CardDescription>
          {t('employeeDirectory.desktop.description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6">
        <Button type="button" onClick={() => void copyLink()}>
          {t('employeeDirectory.desktop.copyLink')}
        </Button>
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {status && t(`employeeDirectory.desktop.${status}`)}
        </p>
        {status === 'copyManually' && (
          <div className="mt-3 space-y-1">
            <Label htmlFor={linkFieldId}>
              {t('employeeDirectory.desktop.link')}
            </Label>
            <textarea
              id={linkFieldId}
              rows={3}
              value={url}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
              className="block w-full min-w-0 resize-y break-all rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>
        )}
        <Button className="mt-3" variant="outline" asChild>
          <Link to="/">{t('employeeDirectory.desktop.dashboard')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
