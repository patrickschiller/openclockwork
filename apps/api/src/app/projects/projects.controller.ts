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
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ProjectsService } from './projects.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtUser } from '../auth/jwt.strategy';
import { SoloProjectAccessGuard } from './solo-project-access.guard';
import {
  ActivityDto,
  UpsertActivityDto,
  UpsertProjectDto,
  UpsertServiceOrderDto,
  BookableProjectDto,
  type ProjectAssignmentDto,
  ProjectDto,
  ProjectReportDto,
  QuantitySettingsDto,
  ServiceOrderDto,
} from './projects.dto';

@ApiTags('projects')
@Controller('projects')
@UseGuards(SoloProjectAccessGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @ApiBearerAuth()
  @ApiOkResponse({ type: [ProjectDto] })
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  list(
    @Query('includeInactive') includeInactive?: string,
  ): Promise<ProjectDto[]> {
    return this.projects.list(includeInactive === 'true');
  }

  // Static routes must be declared before ':id' — Nest matches in
  // declaration order and ParseUUIDPipe would reject them with a 400.
  @Get('assignments')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  listAssignments(): Promise<ProjectAssignmentDto[]> {
    return this.projects.listAssignments();
  }

  @Get('bookable')
  @ApiBearerAuth()
  @ApiOkResponse({ type: [BookableProjectDto] })
  listBookable(
    @Query('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() user: JwtUser,
  ): Promise<BookableProjectDto[]> {
    return this.projects.listBookable(employeeId, user);
  }

  @Get('quantity-settings')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @ApiOkResponse({ type: QuantitySettingsDto })
  quantities() {
    return this.projects.quantitySettings();
  }

  @Put('quantity-settings')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @ApiOkResponse({ type: QuantitySettingsDto })
  setQuantities(
    @Body() data: QuantitySettingsDto,
    @CurrentUser() user: JwtUser,
  ) {
    return this.projects.setQuantitySettings(data.enabled, user);
  }

  @Get(':id')
  @ApiBearerAuth()
  @ApiOkResponse({ type: ProjectDto })
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<ProjectDto> {
    return this.projects.getById(id);
  }

  @Get(':id/report')
  @ApiOkResponse({ type: ProjectReportDto })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  report(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: JwtUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<ProjectReportDto> {
    return this.projects.report(
      id,
      from ? new Date(from) : undefined,
      to ? new Date(to) : undefined,
      actor,
    );
  }

  @Post()
  @ApiCreatedResponse({ type: ProjectDto })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  create(
    @Body() dto: UpsertProjectDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ProjectDto> {
    return this.projects.create(dto, user);
  }

  @Put(':id')
  @ApiOkResponse({ type: ProjectDto })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertProjectDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ProjectDto> {
    return this.projects.update(id, dto, user);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: JwtUser,
  ): Promise<void> {
    return this.projects.remove(id, user);
  }

  @Post(':id/service-orders')
  @ApiCreatedResponse({ type: ServiceOrderDto })
  @ApiConflictResponse({
    description:
      'Project contains activities (PROJECT_HAS_ACTIVITIES), the order number already exists, or the order exceeds the project plan.',
  })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  createServiceOrder(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertServiceOrderDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ServiceOrderDto> {
    return this.projects.createServiceOrder(id, dto, user);
  }

  @Put(':id/service-orders/:orderId')
  @ApiOkResponse({ type: ServiceOrderDto })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  updateServiceOrder(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: UpsertServiceOrderDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ServiceOrderDto> {
    return this.projects.updateServiceOrder(id, orderId, dto, user);
  }

  @Delete(':id/service-orders/:orderId')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeServiceOrder(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @CurrentUser() user: JwtUser,
  ): Promise<void> {
    return this.projects.removeServiceOrder(id, orderId, user);
  }

  @Get(':id/activities')
  @ApiOkResponse({
    type: [ActivityDto],
    description: 'Full project catalog, including inactive activities.',
  })
  @ApiNotFoundResponse({ description: 'Project not found.' })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  listActivities(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ActivityDto[]> {
    return this.projects.listActivities(id);
  }

  @Post(':id/activities')
  @ApiCreatedResponse({ type: ActivityDto })
  @ApiNotFoundResponse({ description: 'Project not found.' })
  @ApiConflictResponse({
    description:
      'Project contains service orders (PROJECT_HAS_SERVICE_ORDERS) or the activity name already exists.',
  })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  createActivity(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertActivityDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ActivityDto> {
    return this.projects.createActivity(id, dto, user);
  }

  @Put(':id/activities/:activityId')
  @ApiOkResponse({ type: ActivityDto })
  @ApiNotFoundResponse({ description: 'Activity not found in this project.' })
  @ApiConflictResponse({
    description: 'Activity name already exists in this project.',
  })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  updateActivity(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('activityId', new ParseUUIDPipe()) activityId: string,
    @Body() dto: UpsertActivityDto,
    @CurrentUser() user: JwtUser,
  ): Promise<ActivityDto> {
    return this.projects.updateActivity(id, activityId, dto, user);
  }

  @Delete(':id/activities/:activityId')
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Activity not found in this project.' })
  @ApiConflictResponse({
    description: 'Activity is referenced by a time entry.',
  })
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeActivity(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('activityId', new ParseUUIDPipe()) activityId: string,
    @CurrentUser() user: JwtUser,
  ): Promise<void> {
    return this.projects.removeActivity(id, activityId, user);
  }

  @Put(':id/assignments/:employeeId')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @HttpCode(HttpStatus.NO_CONTENT)
  assign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() user: JwtUser,
  ): Promise<void> {
    return this.projects.assign(id, employeeId, user);
  }

  @Delete(':id/assignments/:employeeId')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles('Manager', 'HRAdmin')
  @HttpCode(HttpStatus.NO_CONTENT)
  unassign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('employeeId', new ParseUUIDPipe()) employeeId: string,
    @CurrentUser() user: JwtUser,
  ): Promise<void> {
    return this.projects.unassign(id, employeeId, user);
  }
}
