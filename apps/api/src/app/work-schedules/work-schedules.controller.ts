import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { WorkSchedulesService } from './work-schedules.service';
import {
  AssignToEmployeeDto,
  BulkAssignDto,
  UpsertWorkScheduleDto,
  type BulkAssignResult,
  WorkScheduleResponse,
} from './work-schedules.dto';

@ApiTags('work-schedules')
@ApiBearerAuth()
@Controller('work-schedules')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HRAdmin')
export class WorkSchedulesController {
  constructor(private readonly schedules: WorkSchedulesService) {}

  @Get()
  @ApiOkResponse({ type: [WorkScheduleResponse] })
  list(): Promise<WorkScheduleResponse[]> {
    return this.schedules.list();
  }

  @Get(':id')
  @ApiOkResponse({ type: WorkScheduleResponse })
  get(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<WorkScheduleResponse> {
    return this.schedules.getById(id);
  }

  @Post()
  @ApiCreatedResponse({ type: WorkScheduleResponse })
  create(@Body() dto: UpsertWorkScheduleDto): Promise<WorkScheduleResponse> {
    return this.schedules.create(dto);
  }

  @Put(':id')
  @ApiOkResponse({ type: WorkScheduleResponse })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertWorkScheduleDto,
  ): Promise<WorkScheduleResponse> {
    return this.schedules.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.schedules.remove(id);
  }

  @Post(':id/assign')
  assign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignToEmployeeDto,
  ): Promise<void> {
    return this.schedules.assignToEmployee(id, dto.employeeId);
  }

  @Post(':id/bulk-assign')
  bulkAssign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: BulkAssignDto,
  ): Promise<BulkAssignResult> {
    return this.schedules.bulkAssignByTimeModel(
      id,
      dto.timeModel,
      !!dto.overrideExisting,
    );
  }
}
