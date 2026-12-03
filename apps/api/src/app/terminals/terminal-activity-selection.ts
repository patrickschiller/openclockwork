import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  KioskActivityDto,
  KioskActivityProjectDto,
} from './terminal-auth.dto';

function assignedActiveProject(employeeId: string): Prisma.ProjectWhereInput {
  return {
    isActive: true,
    assignments: { some: { employeeId } },
  };
}

/** Shared by kiosk reads and mutations; mutations must check inside their transaction. */
export function terminalActivityEligibility(
  employeeId: string,
): Prisma.ActivityWhereInput {
  return {
    isActive: true,
    project: {
      ...assignedActiveProject(employeeId),
      serviceOrders: { none: {} },
      // Like other project bookings, a project of an archived customer is not bookable.
      OR: [{ customerId: null }, { customer: { isActive: true } }],
    },
  };
}

export type TerminalActivityTarget = {
  activityId: string;
  projectId: string;
  billable: boolean;
};

/** Requires the installation lock shared by terminal and catalog mutations. */
export async function resolveTerminalActivity(
  tx: Prisma.TransactionClient,
  employeeId: string,
  activityId: string,
  selectionEnabled: boolean,
): Promise<TerminalActivityTarget> {
  if (!selectionEnabled)
    throw new ForbiddenException({
      code: 'TERMINAL_ACTIVITY_DISABLED',
      message: 'Activity selection is disabled at this terminal',
    });

  const activity = await tx.activity.findFirst({
    where: { id: activityId, ...terminalActivityEligibility(employeeId) },
    select: {
      id: true,
      projectId: true,
      project: { select: { defaultBillable: true } },
    },
  });
  if (!activity)
    throw new ConflictException({
      code: 'TERMINAL_ACTIVITY_UNAVAILABLE',
      message: 'Activity is no longer available for this booking',
    });
  return {
    activityId: activity.id,
    projectId: activity.projectId,
    billable: activity.project.defaultBillable,
  };
}

export async function listEligibleTerminalActivities(
  tx: Prisma.TransactionClient,
  employeeId: string,
): Promise<KioskActivityDto[]> {
  const activities = await tx.activity.findMany({
    where: terminalActivityEligibility(employeeId),
    select: {
      id: true,
      name: true,
      projectId: true,
      project: { select: { name: true, code: true } },
    },
    orderBy: [
      { project: { name: 'asc' } },
      { projectId: 'asc' },
      { sortOrder: 'asc' },
      { name: 'asc' },
    ],
  });
  return activities.map(({ project, ...activity }) => ({
    ...activity,
    projectName: project.name,
    projectCode: project.code,
  }));
}

/** List assigned projects even when their activities are unavailable to the kiosk. */
export async function listAssignedTerminalProjects(
  tx: Prisma.TransactionClient,
  employeeId: string,
  activities: readonly KioskActivityDto[],
): Promise<KioskActivityProjectDto[]> {
  const availableProjects = new Set(
    activities.map(({ projectId }) => projectId),
  );
  const projects = await tx.project.findMany({
    where: assignedActiveProject(employeeId),
    select: {
      id: true,
      code: true,
      name: true,
      customer: { select: { isActive: true } },
      serviceOrders: {
        select: { id: true },
        take: 1,
      },
    },
    orderBy: [{ name: 'asc' }, { code: 'asc' }],
  });
  return projects.map(({ customer, serviceOrders, ...project }) => {
    let unavailableReason: KioskActivityProjectDto['unavailableReason'] = null;
    if (!availableProjects.has(project.id)) {
      if (customer?.isActive === false) unavailableReason = 'ARCHIVED_CUSTOMER';
      else if (serviceOrders.length) unavailableReason = 'SERVICE_ORDERS';
      else unavailableReason = 'NO_ACTIVE_ACTIVITIES';
    }
    return { ...project, unavailableReason };
  });
}
