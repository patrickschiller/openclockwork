import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiTags,
  ApiQuery,
  ApiOperation,
  ApiConflictResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtUser } from '../auth/jwt.strategy';
import { TimeEntryApprovalsService } from './time-entry-approvals.service';
import {
  DecideTimeEntryApprovalDto,
  TimeEntryApprovalDto,
  TimeEntryApprovalEventDto,
} from './time-entry-approvals.dto';
import { TimeEntriesService } from './time-entries.service';
import {
  BookProjectRangeDto,
  ClockInDto,
  ClockOutDto,
  CreateDailyBlockDto,
  DailyBlockOptionDto,
  ManualTimeEntryDto,
  CorrectTimeEntryDto,
  ReviewTerminalCaptureDto,
  VoidTimeEntryDto,
  HrVoidTimeEntryDto,
  SwitchProjectDto,
  TimeEntryAuditDto,
  TimeEntryActivityOptionDto,
  SplitTimeEntryDto,
  UpdateTimeEntryDto,
  BookProjectRangeResult,
  SplitTimeEntryResult,
  TimeEntryDto,
} from './time-entries.dto';

@ApiTags('time-entries')
@Controller('timeentries')
export class TimeEntriesController {
  constructor(
    private readonly entries: TimeEntriesService,
    private readonly approvals: TimeEntryApprovalsService,
  ) {}

  @Get()
  @ApiOkResponse({ type: TimeEntryDto, isArray: true })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  list(
    @Query('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() user: JwtUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<TimeEntryDto[]> {
    return this.entries.list(
      employeeId,
      user,
      from ? new Date(from) : undefined,
      to ? new Date(to) : undefined,
    );
  }

  @Get('approvals')
  @ApiQuery({ name: 'scope', required: false, enum: ['own', 'review'] })
  @ApiOkResponse({ type: TimeEntryApprovalDto, isArray: true })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  approvalList(
    @CurrentUser() user: JwtUser,
    @Query('scope') scope?: string,
  ): Promise<TimeEntryApprovalDto[]> {
    return this.approvals.list(user.id, scope);
  }

  @Get(':id/approval-history')
  @ApiOkResponse({ type: TimeEntryApprovalEventDto, isArray: true })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  approvalHistory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryApprovalEventDto[]> {
    return this.approvals.history(id, user);
  }

  @Post(':id/approval')
  @ApiCreatedResponse({ type: TimeEntryApprovalDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  decideApproval(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: DecideTimeEntryApprovalDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryApprovalDto> {
    return this.approvals.decide(id, dto, user);
  }

  @Post('clock-in')
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiForbiddenResponse({
    description:
      'Booking is forbidden. In Team mode, an employee with direct web booking disabled receives WEB_TIME_BOOKING_DISABLED.',
  })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  clockIn(
    @Body() dto: ClockInDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.clockIn(dto, user.id);
  }

  @Post('clock-out')
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiForbiddenResponse({
    description:
      'Booking is forbidden. In Team mode, an employee with direct web booking disabled receives WEB_TIME_BOOKING_DISABLED.',
  })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  clockOut(
    @Body() dto: ClockOutDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.clockOut(user.id, dto);
  }

  @Get('daily-block/option')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOkResponse({ type: DailyBlockOptionDto })
  dailyBlockOption(
    @CurrentUser() user: JwtUser,
    @Query('date') date?: string,
  ): Promise<DailyBlockOptionDto> {
    return this.entries.dailyBlockOption(user.id, date);
  }

  @Post('daily-block')
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiForbiddenResponse({
    description:
      'Booking is forbidden. In Team mode, an employee with direct web booking disabled receives WEB_TIME_BOOKING_DISABLED.',
  })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  dailyBlock(
    @Body() dto: CreateDailyBlockDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.createDailyBlock(dto, user);
  }

  // Static route — keep declared before the ':id' routes.
  @Post('book-project')
  @ApiCreatedResponse({ type: BookProjectRangeResult })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  bookProject(
    @Body() dto: BookProjectRangeDto,
    @CurrentUser() user: JwtUser,
  ): Promise<BookProjectRangeResult> {
    return this.entries.bookProjectRange(dto, user);
  }

  @Post('manual')
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  manual(
    @Body() dto: ManualTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.createManual(dto, user);
  }

  @Patch(':id/terminal-review')
  @ApiOkResponse({ type: TimeEntryDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Manager', 'HRAdmin')
  reviewTerminalCapture(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewTerminalCaptureDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.reviewTerminalCapture(id, dto, user);
  }

  @Patch(':id/correct')
  @ApiOkResponse({ type: TimeEntryDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  correct(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CorrectTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.correct(id, dto, user);
  }

  @Post(':id/hr-void')
  @ApiOperation({
    summary:
      'Cancel an entire approved Team booking for another employee, preserving approval and audit history',
  })
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiBadRequestResponse({
    description: 'Reason, revision and explicit confirmation are required',
  })
  @ApiForbiddenResponse({
    description: 'Only active HR in Team mode, never for oneself',
  })
  @ApiNotFoundResponse({ description: 'Unknown booking' })
  @ApiConflictResponse({
    description:
      'Stale, ineligible or already voided booking, or open correction',
  })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HRAdmin')
  voidApprovedTeamEntry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: HrVoidTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.voidApprovedTeamEntry(id, dto, user);
  }

  @Post(':id/void')
  @ApiCreatedResponse({ type: TimeEntryDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  voidEntry(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: VoidTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.voidEntry(id, dto, user);
  }

  @Post(':id/switch-project')
  @ApiOperation({
    summary: 'Switch the signed-in employee’s running project booking',
    description:
      'Closes the current segment and starts its successor at the same instant. Team mode requires direct web booking permission and a different assigned project or active service order.',
  })
  @ApiCreatedResponse({ type: SplitTimeEntryResult })
  @ApiForbiddenResponse({
    description:
      'The timer is not owned by the caller or web booking is disabled.',
  })
  @ApiConflictResponse({
    description:
      'The running timer changed or the new segment would overlap existing work.',
  })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  switchProject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SwitchProjectDto,
    @CurrentUser() user: JwtUser,
  ): Promise<SplitTimeEntryResult> {
    return this.entries.switchProject(id, dto, user);
  }

  @Get(':id/audit')
  @ApiBearerAuth()
  @ApiOkResponse({ type: TimeEntryAuditDto, isArray: true })
  @UseGuards(JwtAuthGuard)
  audit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryAuditDto[]> {
    return this.entries.audit(id, user);
  }

  @Patch(':id')
  @ApiOkResponse({ type: TimeEntryDto })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<TimeEntryDto> {
    return this.entries.update(id, dto, user);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOkResponse({ type: TimeEntryDto })
  get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: JwtUser,
  ) {
    return this.entries.get(id, user);
  }

  @Get(':id/activity-options')
  @ApiQuery({
    name: 'projectId',
    required: false,
    schema: { type: 'string', format: 'uuid' },
    description: 'Proposed booking project; defaults to the entry’s project.',
  })
  @ApiOkResponse({ type: TimeEntryActivityOptionDto, isArray: true })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  activityOptions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: JwtUser,
    @Query('projectId', new ParseUUIDPipe({ optional: true }))
    projectId?: string,
  ): Promise<TimeEntryActivityOptionDto[]> {
    return this.entries.activityOptions(id, user, projectId);
  }

  @Post(':id/split')
  @ApiCreatedResponse({ type: SplitTimeEntryResult })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  split(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SplitTimeEntryDto,
    @CurrentUser() user: JwtUser,
  ): Promise<SplitTimeEntryResult> {
    return this.entries.split(id, dto, user);
  }
}
