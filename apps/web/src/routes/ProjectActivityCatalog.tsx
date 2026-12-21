import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Pencil, Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError, type ProjectDto } from '../api/client';
import { useQuantitySettings } from './QuantitySettings';
import { useI18n } from '../app/i18n';

export function ProjectActivityCatalog({
  project,
}: {
  project: Pick<ProjectDto, 'id' | 'code' | 'serviceOrders'>;
}) {
  const { t } = useI18n();
  const heading = t('projects.activityCatalog', { project: project.code });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={heading}>
          <ListChecks aria-hidden="true" /> {t('projects.activities')}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>
            {t('projects.activityCatalogHint')}
          </DialogDescription>
        </DialogHeader>
        <ActivityCatalogContent
          projectId={project.id}
          createBlocked={project.serviceOrders.length > 0}
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('common.close')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Change =
  | { kind: 'create'; name: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'toggle'; id: string; name: string; isActive: boolean }
  | { kind: 'delete'; id: string };

function ActivityCatalogContent({
  projectId,
  createBlocked,
}: {
  projectId: string;
  createBlocked: boolean;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const queryKey = ['projects', projectId, 'activities'] as const;
  const refresh = (includeCounts: boolean) =>
    includeCounts
      ? queryClient.invalidateQueries({ queryKey: ['projects'] })
      : queryClient.invalidateQueries({ queryKey, exact: true });
  const catalog = useQuery({
    queryKey,
    queryFn: () => api.projectActivities(projectId),
  });

  const nameId = useId();
  const unitId = useId();
  const quantities = useQuantitySettings().data?.enabled;
  const [unit, setUnit] = useState('');
  const validUnit =
    !quantities ||
    !unit.trim() ||
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .%()²³/_-]*$/u.test(unit.trim());
  const unitPayload = quantities ? { quantityUnit: unit.trim() || null } : {};
  const nameInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (editingId) nameInput.current?.focus();
  }, [editingId]);

  const clearForm = () => {
    setDraft('');
    setUnit('');
    setEditingId(null);
  };

  const change = useMutation({
    mutationFn: async (action: Change) => {
      switch (action.kind) {
        case 'create':
          await api.createActivity(projectId, {
            name: action.name,
            ...unitPayload,
          });
          break;
        case 'rename':
          await api.updateActivity(projectId, action.id, {
            name: action.name,
            ...unitPayload,
          });
          break;
        case 'toggle':
          await api.updateActivity(projectId, action.id, {
            name: action.name,
            isActive: action.isActive,
          });
          break;
        case 'delete':
          await api.deleteActivity(projectId, action.id);
          break;
      }
    },
    onSuccess: async (_, action) => {
      if (
        action.kind === 'create' ||
        action.kind === 'rename' ||
        (action.kind === 'delete' && action.id === editingId)
      ) {
        clearForm();
      }
      await refresh(action.kind === 'create' || action.kind === 'delete');
      if (action.kind === 'delete') nameInput.current?.focus();
    },
    onError: async (error) => {
      if (
        error instanceof ApiError &&
        (error.status === 409 || error.status === 404)
      ) {
        // Another manager or a new time entry may have changed the catalog.
        await refresh(error.code === 'PROJECT_HAS_SERVICE_ORDERS');
      }
    },
  });

  const isDelete = change.variables?.kind === 'delete';
  const isConflict =
    change.error instanceof ApiError && change.error.status === 409;
  const blockedConflict =
    change.error instanceof ApiError &&
    change.error.code === 'PROJECT_HAS_SERVICE_ORDERS';
  const errorKey = blockedConflict
    ? 'projects.activityBlockedByServiceOrders'
    : isConflict
      ? isDelete
        ? 'projects.activityDeleteConflict'
        : 'projects.activityDuplicate'
      : isDelete
        ? 'common.deleteFailed'
        : 'common.saveFailed';
  const name = draft.trim();
  const editorBlocked = createBlocked && !editingId;
  const blockingHintId = nameId + '-blocked';

  return (
    <>
      {catalog.isPending && <p role="status">{t('common.loading')}</p>}
      {catalog.isError && (
        <Alert variant="destructive">
          <AlertDescription className="space-y-2">
            <p>{t('projects.activitiesLoadFailed')}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={catalog.isFetching}
              onClick={() => void catalog.refetch()}
            >
              {t('projects.activitiesRetry')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {change.isError && !(blockedConflict && createBlocked) && (
        <Alert variant="destructive">
          <AlertDescription>{t(errorKey)}</AlertDescription>
        </Alert>
      )}
      {change.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('common.saving')}
        </p>
      )}
      {change.isSuccess && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(isDelete ? 'projects.activityDeleted' : 'projects.activitySaved')}
        </p>
      )}
      {createBlocked && (
        <p id={blockingHintId} className="text-sm text-muted-foreground">
          {t('projects.activityBlockedByServiceOrders')}
        </p>
      )}
      {catalog.data && (
        <>
          <form
            aria-describedby={editorBlocked ? blockingHintId : undefined}
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name || change.isPending || editorBlocked || !validUnit)
                return;
              change.mutate(
                editingId
                  ? { kind: 'rename', id: editingId, name }
                  : { kind: 'create', name },
              );
            }}
          >
            <div className="min-w-40 flex-1 space-y-1">
              <Label htmlFor={nameId}>{t('projects.activityName')}</Label>
              <Input
                id={nameId}
                ref={nameInput}
                value={draft}
                maxLength={200}
                required
                readOnly={change.isPending}
                disabled={editorBlocked}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
            {quantities && (
              <div className="min-w-36 space-y-1">
                <Label htmlFor={unitId}>{t('quantities.optionalUnit')}</Label>
                <Input
                  id={unitId}
                  maxLength={32}
                  value={unit}
                  aria-invalid={!validUnit}
                  disabled={editorBlocked || change.isPending}
                  onChange={(event) => setUnit(event.target.value)}
                />
                <p className="max-w-56 text-xs text-muted-foreground">
                  {t(
                    validUnit
                      ? 'quantities.unitHint'
                      : 'quantities.unitInvalid',
                  )}
                </p>
              </div>
            )}
            <Button
              type="submit"
              disabled={
                editorBlocked || !name || change.isPending || !validUnit
              }
            >
              {t(editingId ? 'common.save' : 'projects.addActivity')}
            </Button>
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                disabled={change.isPending}
                onClick={() => {
                  clearForm();
                  change.reset();
                  nameInput.current?.focus();
                }}
              >
                {t('common.cancel')}
              </Button>
            )}
          </form>
          {catalog.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('projects.noActivities')}
            </p>
          ) : (
            <ul className="divide-y rounded-md border px-3">
              {catalog.data.map((activity) => {
                const variables = { name: activity.name };
                return (
                  <li
                    key={activity.id}
                    className="flex flex-wrap items-center gap-2 py-2 text-sm"
                  >
                    <div className="min-w-0 grow">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-all">
                          {activity.name}
                        </span>
                        {quantities && activity.quantityUnit && (
                          <Badge variant="outline">
                            {activity.quantityUnit}
                          </Badge>
                        )}
                        <Badge variant="secondary">
                          {t(
                            activity.isActive
                              ? 'common.active'
                              : 'common.inactive',
                          )}
                        </Badge>
                      </div>
                      {activity.hasBookings && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t('projects.activityHasBookings')}
                        </p>
                      )}
                    </div>
                    <div className="ml-auto flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={change.isPending}
                        aria-label={t(
                          activity.isActive
                            ? 'projects.deactivateActivity'
                            : 'projects.activateActivity',
                          variables,
                        )}
                        onClick={() =>
                          change.mutate({
                            kind: 'toggle',
                            id: activity.id,
                            name: activity.name,
                            isActive: !activity.isActive,
                          })
                        }
                      >
                        {t(
                          activity.isActive
                            ? 'common.deactivate'
                            : 'common.activate',
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={change.isPending}
                        aria-label={t('projects.renameActivity', variables)}
                        onClick={() => {
                          change.reset();
                          setEditingId(activity.id);
                          setDraft(activity.name);
                          setUnit(activity.quantityUnit ?? '');
                        }}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                      {!activity.hasBookings && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={
                            change.isPending ||
                            catalog.isFetching ||
                            catalog.isError
                          }
                          aria-label={t('projects.deleteActivity', variables)}
                          onClick={() => {
                            if (
                              window.confirm(
                                t('projects.deleteActivityConfirm', variables),
                              )
                            ) {
                              change.mutate({
                                kind: 'delete',
                                id: activity.id,
                              });
                            }
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}
