import { useState } from 'react';
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
} from 'react-router-dom';
import { useI18n } from '../app/i18n';

export type EmployeeDirectoryStatus = 'active' | 'inactive' | 'all';

interface EmployeeDirectoryNavigation {
  search: string;
  setSearch: (search: string) => void;
  status: EmployeeDirectoryStatus;
  setStatus: (status: EmployeeDirectoryStatus) => void;
  restoreEmployeeId: string | null;
  finishRestoringFocus: () => void;
  openEmployee: (id: string) => void;
}

export function EmployeeDirectoryLayout() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<EmployeeDirectoryStatus>('active');
  const [restoreEmployeeId, setRestoreEmployeeId] = useState<string | null>(
    null,
  );
  const navigation: EmployeeDirectoryNavigation = {
    search,
    setSearch,
    status,
    setStatus,
    restoreEmployeeId,
    finishRestoringFocus: () => setRestoreEmployeeId(null),
    openEmployee: setRestoreEmployeeId,
  };

  return <Outlet context={navigation} />;
}

export function useEmployeeDirectoryNavigation() {
  return useOutletContext<EmployeeDirectoryNavigation>();
}

export function EmployeeDirectoryBackLink() {
  const { t } = useI18n();
  const { state } = useLocation();
  const navigate = useNavigate();

  return (
    <Link
      className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-offset-2"
      to="/admin/employees"
      onClick={(event) => {
        if (
          !event.defaultPrevented &&
          state?.fromEmployeeDirectory === true &&
          event.button === 0 &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          navigate(-1);
        }
      }}
    >
      {t('employees.backToDirectory')}
    </Link>
  );
}
