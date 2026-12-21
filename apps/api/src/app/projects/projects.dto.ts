import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import type { Activity, Project, ServiceOrder } from '@prisma/client';

export class UpsertProjectDto {
  @ApiProperty({ maxLength: 40, example: 'PRJ-001' })
  @IsString()
  @MaxLength(40)
  code!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Planned effort in hours; null = no plan. */
  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  planHours?: number | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  defaultBillable?: boolean;
}

export class UpsertServiceOrderDto {
  @ApiProperty({ maxLength: 60, example: 'SA-2026-001' })
  @IsString()
  @MaxLength(60)
  orderNo!: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Planned effort in hours; null = no plan. */
  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  planHours?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Null inherits the project default.',
  })
  @IsOptional()
  @IsBoolean()
  defaultBillable?: boolean | null;
}

export class ServiceOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  projectId!: string;
  @ApiProperty()
  orderNo!: string;
  @ApiProperty()
  title!: string;
  @ApiProperty()
  isActive!: boolean;
  @ApiProperty({ type: Number, nullable: true })
  planHours!: number | null;
  /** Gross minutes booked onto this order (closed, non-rejected entries). */
  @ApiProperty()
  bookedMinutes!: number;
  @ApiProperty({ type: Boolean, nullable: true })
  defaultBillable!: boolean | null;
  /** Exact net minutes in the Solo owner's report; absent in Team mode. */
  @ApiPropertyOptional()
  bookedNetMinutes?: number;
}

const MAX_SORT_ORDER = 2_147_483_647;

export class QuantitySettingsDto {
  @ApiProperty({ description: 'Installation-wide, opt-in and Team mode only.' })
  @Transform(({ obj }) => obj.enabled)
  @IsBoolean()
  enabled!: boolean;
}

export class UpsertActivityDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 32,
    description:
      'Unit for an optional quantity prompt; null disables it, omission preserves the prior setting.',
  })
  @Transform(({ obj }) =>
    typeof obj.quantityUnit === 'string'
      ? obj.quantityUnit.trim().normalize('NFC')
      : obj.quantityUnit,
  )
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @Matches(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .%()²³/_-]*$/u)
  @MaxLength(32)
  quantityUnit?: string | null;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @Transform(({ obj }) => obj.name)
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({
    description:
      'Defaults to true on creation; omitted values stay unchanged on update.',
  })
  // Implicit conversion would turn the string "false" into true.
  @Transform(({ obj }) => obj.isActive)
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: MAX_SORT_ORDER,
    description:
      'Defaults to 0 on creation; omitted values stay unchanged on update.',
  })
  @Transform(({ obj }) => obj.sortOrder)
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_SORT_ORDER)
  sortOrder?: number;
}

export class ActivityDto {
  @ApiPropertyOptional({ type: String, nullable: true }) quantityUnit?:
    | string
    | null;

  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  projectId!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty()
  isActive!: boolean;
  @ApiProperty({ type: 'integer' })
  sortOrder!: number;
  @ApiProperty({
    description: 'A referenced activity can be deactivated but not deleted.',
  })
  hasBookings!: boolean;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export function toActivityDto(
  activity: Activity & { _count: { timeEntries: number } },
  showQuantities = false,
): ActivityDto {
  return {
    id: activity.id,
    projectId: activity.projectId,
    name: activity.name,
    isActive: activity.isActive,
    sortOrder: activity.sortOrder,
    hasBookings: activity._count.timeEntries > 0,
    ...(showQuantities && { quantityUnit: activity.quantityUnit }),
    createdAt: activity.createdAt.toISOString(),
    updatedAt: activity.updatedAt.toISOString(),
  };
}

export class ProjectDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  code!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
  @ApiProperty()
  isActive!: boolean;
  @ApiProperty({ type: Number, nullable: true })
  planHours!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  customerId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  customerName!: string | null;
  @ApiProperty()
  defaultBillable!: boolean;
  /** Exact net minutes in the Solo owner's report; absent in Team mode. */
  @ApiPropertyOptional()
  bookedNetMinutes?: number;
  /** Gross minutes booked onto the project incl. order-less entries. */
  @ApiProperty()
  bookedMinutes!: number;
  @ApiProperty({ type: [ServiceOrderDto] })
  serviceOrders!: ServiceOrderDto[];
  @ApiProperty({ description: 'Number of active and inactive activities.' })
  activityCount!: number;
  @ApiProperty()
  assignedEmployeeCount!: number;
  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export interface ProjectAssignmentDto {
  employeeId: string;
  projectId: string;
}

export class BookableServiceOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  orderNo!: string;
  @ApiProperty()
  title!: string;
  @ApiProperty({ type: Boolean, nullable: true })
  defaultBillable!: boolean | null;
}

/** Slim shape for the booking selector: active projects assigned to the employee. */
export class BookableProjectDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  code!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  customerId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  customerName!: string | null;
  @ApiProperty()
  defaultBillable!: boolean;
  /** Active service orders — when non-empty, one MUST be chosen on booking. */
  @ApiProperty({ type: [BookableServiceOrderDto] })
  serviceOrders!: BookableServiceOrderDto[];
}

export class ProjectReportRow {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Link to the existing editor, only for authorized viewers with quantity capture enabled.',
  })
  editableEntryId?: string;

  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() employeeName!: string;
  @ApiProperty({ type: String, nullable: true }) orderNo!: string | null;
  @ApiProperty({ type: String, nullable: true }) orderTitle!: string | null;
  @ApiProperty() grossMinutes!: number;
  @ApiProperty({ type: String, nullable: true }) activity!: string | null;
  @ApiPropertyOptional({ type: 'integer', nullable: true }) quantity?:
    | number
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) quantityUnit?:
    | string
    | null;
}

export class ProjectQuantityTotalDto {
  @ApiProperty() employeeName!: string;
  @ApiProperty({ type: String, nullable: true }) activity!: string | null;
  @ApiProperty() grossMinutes!: number;
  @ApiProperty({ type: 'integer', nullable: true }) quantity!: number | null;
  @ApiProperty({ type: String, nullable: true }) quantityUnit!: string | null;
}

export class ProjectReportDto {
  @ApiProperty() projectCode!: string;
  @ApiProperty() projectName!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) from!:
    | string
    | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) to!:
    | string
    | null;
  @ApiProperty({ type: [ProjectReportRow] }) rows!: ProjectReportRow[];
  @ApiProperty() totalGrossMinutes!: number;
  @ApiPropertyOptional({
    type: [ProjectQuantityTotalDto],
    description:
      'Absent when capture is off. Grouped by employee and activity identity plus original unit. Missing quantities remain separate.',
  })
  quantityTotals?: ProjectQuantityTotalDto[];
}

/** Booked gross minutes for one project, total and per service order. */
export interface ProjectIstStats {
  totalMinutes: number;
  byOrder: ReadonlyMap<string, number>;
  netMinutes?: number;
  netByOrder?: ReadonlyMap<string, number>;
}

export const EMPTY_IST_STATS: ProjectIstStats = {
  totalMinutes: 0,
  byOrder: new Map(),
};

function decimalToNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export function toServiceOrderDto(
  o: ServiceOrder,
  bookedMinutes: number,
  bookedNetMinutes?: number,
): ServiceOrderDto {
  return {
    id: o.id,
    projectId: o.projectId,
    orderNo: o.orderNo,
    title: o.title,
    isActive: o.isActive,
    planHours: decimalToNumber(o.planHours),
    bookedMinutes,
    defaultBillable: o.defaultBillable,
    ...(bookedNetMinutes === undefined ? {} : { bookedNetMinutes }),
  };
}

export function toProjectDto(
  p: Project & {
    serviceOrders: ServiceOrder[];
    customer?: { name: string } | null;
    _count: { activities: number; assignments: number };
  },
  stats: ProjectIstStats = EMPTY_IST_STATS,
): ProjectDto {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    isActive: p.isActive,
    planHours: decimalToNumber(p.planHours),
    customerId: p.customerId,
    customerName: p.customer?.name ?? null,
    defaultBillable: p.defaultBillable,
    bookedMinutes: stats.totalMinutes,
    ...(stats.netMinutes === undefined
      ? {}
      : { bookedNetMinutes: stats.netMinutes }),
    serviceOrders: p.serviceOrders.map((o) =>
      toServiceOrderDto(
        o,
        stats.byOrder.get(o.id) ?? 0,
        stats.netByOrder?.get(o.id) ??
          (stats.netMinutes === undefined ? undefined : 0),
      ),
    ),
    activityCount: p._count.activities,
    assignedEmployeeCount: p._count.assignments,
    updatedAt: p.updatedAt.toISOString(),
  };
}
