import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { api } from '../api/client';
import { useI18n } from '../app/i18n';

const key = ['projects', 'quantity-settings'] as const;
export function useQuantitySettings() {
  return useQuery({
    queryKey: key,
    queryFn: () => api.quantitySettings(),
    retry: 1,
  });
}

export function QuantitySettings() {
  const { t } = useI18n();
  const settings = useQuantitySettings();
  const enabled = settings.data?.enabled;
  const [confirm, setConfirm] = useState(false);
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (next: boolean) => api.setQuantitySettings(next),
    onSuccess: async (result) => {
      qc.setQueryData(key, result);
      setConfirm(false);
      await Promise.all(
        [
          'projects',
          'project-report',
          'time-entries',
          'installation',
          'time-entry-activity-options',
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
    },
  });
  const action = t(enabled ? 'quantities.disable' : 'quantities.enable');
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <div className="max-w-2xl">
        <h2 className="font-semibold">{t('quantities.title')}</h2>
        <p className="text-sm text-muted-foreground">
          {t(settings.isError ? 'quantities.unavailable' : 'quantities.note')}
        </p>
      </div>
      {settings.data && (
        <Button
          disabled={change.isPending}
          variant="outline"
          onClick={() => {
            change.reset();
            setConfirm(true);
          }}
        >
          {action}
        </Button>
      )}
      <Dialog
        open={confirm}
        onOpenChange={(open) => {
          if (!change.isPending) setConfirm(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{action}</DialogTitle>
            <DialogDescription>
              {t(enabled ? 'quantities.hide' : 'quantities.privacy')}
            </DialogDescription>
          </DialogHeader>
          {change.isError && <p role="alert">{t('common.saveFailed')}</p>}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={change.isPending}
              onClick={() => setConfirm(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              disabled={change.isPending}
              onClick={() => change.mutate(!enabled)}
            >
              {action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
