import type { Role } from '@prisma/client';

export function isSupervisorRole(role: Role): boolean {
  return role === 'Manager' || role === 'HRAdmin';
}
