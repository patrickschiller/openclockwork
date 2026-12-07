import { useState } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, type RequestDto } from '../api/client';
import { useCurrentUser } from '../app/auth';
import { useI18n } from '../app/i18n';
import {
  canCancelVacation,
  useVacationCancellationDate,
  VacationCancellationDialog,
} from './VacationCancellationDialog';

const MAX_SEARCH_DAYS = 1830;
type SearchFilters = { employeeId: string; from: string; to: string };

export function HrVacationSearch({
  onAudit,
}: {
  onAudit: (id: string) => void;
}) {
  const { id: actorId } = useCurrentUser();
  const { t, formatDate, enumLabel } = useI18n();
  const today = useVacationCancellationDate();
  const [filters, setFilters] = useState<SearchFilters>({
    employeeId: '',
    from: '',
    to: '',
  });
  const [search, setSearch] = useState<{
    filters: SearchFilters;
    cursors: (string | undefined)[];
  }>();
  const [vacationToCancel, setVacationToCancel] = useState<RequestDto | null>(
    null,
  );
  const [vacationCancelled, setVacationCancelled] = useState(false);
  const employees = useQuery({
    queryKey: ['employee-directory'],
    queryFn: () => api.employeeDirectory(),
  });
  const page = search?.cursors.length ?? 1;
  const cursor = search?.cursors[page - 1];
  const results = useQuery({
    queryKey: [
      'requests',
      'hr-vacation-search',
      actorId,
      search?.filters,
      cursor,
    ],
    queryFn: search
      ? () => api.searchVacations({ ...search.filters, cursor })
      : skipToken,
  });
  const nextCursor = results.data?.nextCursor;
  const days =
    (Date.parse(filters.to) - Date.parse(filters.from)) / 86_400_000 + 1;
  const validPeriod = days >= 1 && days <= MAX_SEARCH_DAYS;
  const invalidPeriod = Boolean(filters.from && filters.to && !validPeriod);

  return (
    <Card>
      <CardHeader>
        <h2 className="font-semibold leading-none tracking-tight">
          {t('approvals.vacationSearchTitle')}
        </h2>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!filters.employeeId || !validPeriod || results.isFetching)
              return;
            setVacationCancelled(false);
            if (
              page === 1 &&
              search?.filters.employeeId === filters.employeeId &&
              search.filters.from === filters.from &&
              search.filters.to === filters.to
            ) {
              void results.refetch();
            } else {
              setSearch({ filters, cursors: [undefined] });
            }
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="hr-vacation-employee">{t('common.employee')}</Label>
            <select
              id="hr-vacation-employee"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={filters.employeeId}
              disabled={!employees.isSuccess}
              required
              onChange={(event) =>
                setFilters({ ...filters, employeeId: event.target.value })
              }
            >
              <option value="">{t('approvals.vacationSearchEmployee')}</option>
              {employees.data?.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.firstName} {employee.lastName}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="hr-vacation-from">{t('common.from')}</Label>
            <Input
              id="hr-vacation-from"
              type="date"
              value={filters.from}
              required
              aria-invalid={invalidPeriod}
              onChange={(event) =>
                setFilters({ ...filters, from: event.target.value })
              }
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="hr-vacation-to">{t('common.to')}</Label>
            <Input
              id="hr-vacation-to"
              type="date"
              value={filters.to}
              required
              aria-invalid={invalidPeriod}
              onChange={(event) =>
                setFilters({ ...filters, to: event.target.value })
              }
            />
          </div>
          <Button
            type="submit"
            disabled={!filters.employeeId || !validPeriod || results.isFetching}
          >
            {t('approvals.vacationSearchSubmit')}
          </Button>
        </form>
        {invalidPeriod && (
          <p role="alert" className="text-sm text-destructive">
            {t('approvals.vacationSearchInvalid', { max: MAX_SEARCH_DAYS })}
          </p>
        )}
        {(employees.isPending || (search && results.isFetching)) && (
          <p role="status" className="text-sm">
            {t('common.loading')}
          </p>
        )}
        {employees.isError && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {t('approvals.vacationSearchEmployeesFailed')}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void employees.refetch()}
              >
                {t('requests.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {results.isError && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {t('approvals.vacationSearchFailed')}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void results.refetch()}
              >
                {t('requests.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {vacationCancelled && (
          <p role="status" className="text-sm">
            {t('requests.vacationCancelled')}
          </p>
        )}
        {search && results.isSuccess && (
          <>
            {results.data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('approvals.vacationSearchEmpty')}
              </p>
            ) : (
              <ul className="divide-y text-sm">
                {results.data.items.map((request) => (
                  <li
                    key={request.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <p>
                      <strong>{request.employeeName}</strong> ·{' '}
                      {formatDate(request.from.slice(0, 10))} –{' '}
                      {formatDate(request.to.slice(0, 10))}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        {enumLabel(request.workflowState)}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onAudit(request.id)}
                      >
                        {t('approvals.history')}
                      </Button>
                      {canCancelVacation(request, today) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setVacationCancelled(false);
                            setVacationToCancel(request);
                          }}
                        >
                          {t('requests.vacationCancelAction')}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {(page > 1 || nextCursor) && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 1 || results.isFetching}
                  onClick={() =>
                    setSearch({
                      ...search,
                      cursors: search.cursors.slice(0, -1),
                    })
                  }
                >
                  {t('approvals.vacationSearchPrevious')}
                </Button>
                <span className="text-sm">
                  {t('approvals.vacationSearchPage', { page })}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!nextCursor || results.isFetching}
                  onClick={() =>
                    nextCursor &&
                    setSearch({
                      ...search,
                      cursors: [...search.cursors, nextCursor],
                    })
                  }
                >
                  {t('approvals.vacationSearchNext')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
      {vacationToCancel && (
        <VacationCancellationDialog
          request={vacationToCancel}
          onClose={() => setVacationToCancel(null)}
          onCancelled={() => {
            setVacationToCancel(null);
            setVacationCancelled(true);
          }}
        />
      )}
    </Card>
  );
}
