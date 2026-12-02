import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { summarize, parseBreakRules } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import { loadCaptureSummaries } from '../time-entries/capture-summary';

export interface ErpTimeEntryDto {
  id: string;
  employeeId: string;
  personalNo: string;
  clockIn: string;
  clockOut: string;
  netMinutes: number;
  projectCode: string | null;
  projectName: string | null;
  orderNo: string | null;
  orderTitle: string | null;
  activity: string | null;
}

@Injectable()
export class ErpExportService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    from?: Date,
    to?: Date,
    page = 1,
    pageSize = 100,
  ): Promise<ErpTimeEntryDto[]> {
    const take = Math.min(Math.max(pageSize, 1), 500);
    const skip = Math.max(0, page - 1) * take;
    const where: Prisma.TimeEntryWhereInput = {
      status: 'Approved',
      clockOut: { not: null },
      voidedAt: null,
    };
    if (from || to) {
      where.clockIn = {};
      if (from) (where.clockIn as Prisma.DateTimeFilter).gte = from;
      if (to) (where.clockIn as Prisma.DateTimeFilter).lte = to;
    }
    const rows = await this.prisma.timeEntry.findMany({
      where,
      orderBy: { clockIn: 'asc' },
      include: {
        employee: { select: { personalNo: true } },
        project: { select: { code: true, name: true } },
        serviceOrder: { select: { orderNo: true, title: true } },
      },
      skip,
      take,
    });
    const terminalSummaries = await loadCaptureSummaries(
      this.prisma,
      rows.filter((entry) => entry.terminalCapture),
    );
    return rows
      .filter((r) => r.clockOut !== null)
      .map((r) => {
        const netMinutes = r.terminalCapture
          ? (terminalSummaries.get(r.id)?.netMinutes ?? 0)
          : summarize(r.clockIn, r.clockOut, parseBreakRules(r.breakRules))
              .netMinutes;
        return {
          id: r.id,
          employeeId: r.employeeId,
          personalNo: r.employee.personalNo,
          clockIn: r.clockIn.toISOString(),
          clockOut: (r.clockOut as Date).toISOString(),
          netMinutes,
          projectCode: r.project?.code ?? null,
          projectName: r.project?.name ?? null,
          orderNo: r.serviceOrder?.orderNo ?? null,
          orderTitle: r.serviceOrder?.title ?? null,
          activity: r.activity,
        };
      });
  }
}
