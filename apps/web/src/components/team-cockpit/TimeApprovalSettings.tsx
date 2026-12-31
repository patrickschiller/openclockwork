import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useI18n } from '../../app/i18n';
import { Button } from '@/components/ui/button';

export function TimeApprovalSettings({ hrDirect }: { hrDirect: boolean }) {
  const { t } = useI18n();
  const cache = useQueryClient();
  const [direct, setDirect] = useState(hrDirect);
  const save = useMutation({
    mutationFn: api.setTimeApproval,
    onSuccess: async () => {
      await Promise.all(
        ['team-cockpit', 'working-time-report'].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <form
      className="space-y-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(direct);
      }}
    >
      <label htmlFor="approval-route">{t('direct.label')}</label>
      <p className="text-sm text-muted-foreground">{t('direct.hint')}</p>
      <div className="flex flex-wrap gap-2">
        <select
          className="max-w-full rounded-md border border-input bg-background p-2 text-sm"
          id="approval-route"
          value={direct ? 'hr' : 'standard'}
          disabled={save.isPending}
          onChange={(event) => {
            setDirect(event.target.value === 'hr');
            save.reset();
          }}
        >
          <option value="standard">{t('direct.standard')}</option>
          <option value="hr">{t('direct.hr')}</option>
        </select>
        <Button type="submit" disabled={save.isPending || direct === hrDirect}>
          {t('tracking.save')}
        </Button>
      </div>
      {save.isError && <p role="alert">{t('direct.error')}</p>}
    </form>
  );
}
