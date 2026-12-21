import { useEffect, useId, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '../api/client';
import { useI18n } from '../app/i18n';
import { useEmployeeDirectoryNavigation } from './employee-directory-navigation';
import './employee-directory.css';

export function AdminEmployeesPage() {
  const { t, enumLabel, locale } = useI18n();
  const {
    search,
    setSearch,
    status,
    setStatus,
    restoreEmployeeId,
    finishRestoringFocus,
    openEmployee,
  } = useEmployeeDirectoryNavigation();
  const searchId = useId();
  const statusId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const restoreLinkRef = useRef<HTMLAnchorElement>(null);

  const includeInactive = status !== 'active';
  const employees = useQuery({
    queryKey: ['employees', { includeInactive }],
    queryFn: () => api.employees(includeInactive),
  });

  const results = useMemo(() => {
    const normalize = (value: string) => value.trim().toLocaleLowerCase(locale);
    const normalizeName = (value: string) =>
      normalize(value.replace(/[,\s]+/g, ' '));
    const term = normalize(search);
    const nameTerm = normalizeName(search);
    const compare = new Intl.Collator(locale);

    return (employees.data ?? [])
      .filter((employee) => {
        if (status !== 'all' && employee.isActive !== (status === 'active')) {
          return false;
        }
        if (!term) return true;
        const { firstName, lastName, personalNo, email } = employee;
        const matchesName =
          nameTerm.length > 0 &&
          (normalizeName(`${firstName} ${lastName}`).includes(nameTerm) ||
            normalizeName(`${lastName} ${firstName}`).includes(nameTerm));
        return (
          matchesName ||
          normalize(personalNo).includes(term) ||
          normalize(email ?? '').includes(term)
        );
      })
      .sort(
        (left, right) =>
          compare.compare(left.lastName, right.lastName) ||
          compare.compare(left.firstName, right.firstName),
      );
  }, [employees.data, locale, search, status]);

  useEffect(() => {
    if (!restoreEmployeeId || employees.isPending || employees.isFetching) {
      return;
    }
    (restoreLinkRef.current ?? searchRef.current)?.focus();
    finishRestoringFocus();
  }, [
    restoreEmployeeId,
    employees.isPending,
    employees.isFetching,
    finishRestoringFocus,
  ]);

  return (
    <div className="employee-directory min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          {t('employees.title')}
        </h1>
        <Button asChild>
          <Link to="new" state={{ fromEmployeeDirectory: true }}>
            <Plus aria-hidden="true" />
            {t('employees.new')}
          </Link>
        </Button>
      </header>

      <div className="employee-directory-filters grid gap-3">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={searchId}>{t('employeeDirectory.search')}</Label>
          <Input
            ref={searchRef}
            id={searchId}
            type="search"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={statusId}>{t('employeeDirectory.status')}</Label>
          <select
            id={statusId}
            value={status}
            onChange={(event) =>
              setStatus(event.currentTarget.value as typeof status)
            }
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
          >
            <option value="active">{t('common.active')}</option>
            <option value="inactive">{t('common.inactive')}</option>
            <option value="all">{t('employeeDirectory.all')}</option>
          </select>
        </div>
      </div>

      {employees.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('common.loading')}
        </p>
      ) : employees.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="space-y-3">
            <p>{t('employeeDirectory.loadFailed')}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void employees.refetch()}
              disabled={employees.isFetching}
            >
              {t('employeeDirectory.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">
            {results.length === 1
              ? t('employeeDirectory.result')
              : t('employeeDirectory.results', { count: results.length })}
          </p>
          {results.length === 0 ? (
            <Card className="space-y-3 p-4">
              <p className="text-sm">{t('employeeDirectory.empty')}</p>
              <Button
                variant="outline"
                size="sm"
                className="h-auto whitespace-normal py-2"
                onClick={() => {
                  setSearch('');
                  setStatus('active');
                  searchRef.current?.focus();
                }}
              >
                {t('employeeDirectory.reset')}
              </Button>
            </Card>
          ) : (
            <Card>
              <table
                aria-label={t('employees.title')}
                role="table"
                className="employee-directory-table w-full table-fixed text-left text-sm"
              >
                {/* Keep table roles when the narrow layout overrides display. */}
                {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
                <thead
                  role="rowgroup"
                  className="border-b text-muted-foreground"
                >
                  <tr role="row">
                    <th
                      role="columnheader"
                      scope="col"
                      className="w-1/2 px-4 py-2 font-medium"
                    >
                      {t('common.name')}
                    </th>
                    <th
                      role="columnheader"
                      scope="col"
                      className="px-4 py-2 font-medium"
                    >
                      {t('common.role')}
                    </th>
                    <th
                      role="columnheader"
                      scope="col"
                      className="px-4 py-2 font-medium"
                    >
                      {t('employeeDirectory.status')}
                    </th>
                  </tr>
                </thead>
                {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
                <tbody role="rowgroup" className="divide-y">
                  {results.map((employee) => {
                    const numberId = `${searchId}-${employee.id}`;
                    return (
                      <tr role="row" key={employee.id} className="align-top">
                        <td
                          role="cell"
                          className="px-4 py-3 [overflow-wrap:anywhere]"
                        >
                          <Link
                            ref={
                              employee.id === restoreEmployeeId
                                ? restoreLinkRef
                                : undefined
                            }
                            className="rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            to={encodeURIComponent(employee.id)}
                            state={{ fromEmployeeDirectory: true }}
                            aria-describedby={numberId}
                            onClick={(event) => {
                              if (
                                !event.defaultPrevented &&
                                event.button === 0 &&
                                !event.metaKey &&
                                !event.ctrlKey &&
                                !event.altKey &&
                                !event.shiftKey
                              ) {
                                openEmployee(employee.id);
                              }
                            }}
                          >
                            {employee.lastName}, {employee.firstName}
                          </Link>
                          <p
                            id={numberId}
                            className="mt-0.5 text-xs text-muted-foreground"
                          >
                            {t('employees.personalNo')} {employee.personalNo}
                          </p>
                        </td>
                        <td
                          role="cell"
                          className="px-4 py-3 [overflow-wrap:anywhere]"
                        >
                          <span
                            aria-hidden="true"
                            className="employee-directory-cell-label mr-2 text-muted-foreground"
                          >
                            {t('common.role')}
                          </span>
                          {enumLabel(employee.role)}
                        </td>
                        <td
                          role="cell"
                          className="px-4 py-3 [overflow-wrap:anywhere]"
                        >
                          <span
                            aria-hidden="true"
                            className="employee-directory-cell-label mr-2 text-muted-foreground"
                          >
                            {t('employeeDirectory.status')}
                          </span>
                          <Badge
                            variant={
                              employee.isActive ? 'secondary' : 'outline'
                            }
                          >
                            {t(
                              employee.isActive
                                ? 'common.active'
                                : 'common.inactive',
                            )}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
