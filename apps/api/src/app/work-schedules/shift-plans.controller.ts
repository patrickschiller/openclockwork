import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  UseGuards,
  Header,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiTags,
  ApiProduces,
  ApiBadRequestResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtUser } from '../auth/jwt.strategy';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import {
  ConfirmShiftPlanDto,
  SaveShiftPlanDto,
  ShiftPlanDto,
} from './shift-plans.dto';
import { ShiftPlansService } from './shift-plans.service';
import { shiftHeader } from './shift-csv';

@ApiTags('shift-plans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('HRAdmin')
@Controller('shift-plans')
export class ShiftPlansController {
  constructor(private readonly shifts: ShiftPlansService) {}
  @Get('template.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="shift-plan.csv"')
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string' } })
  template() {
    return shiftHeader + '\r\n';
  }

  @Get(':week')
  @ApiOkResponse({ type: ShiftPlanDto })
  get(@Param('week') week: string) {
    return this.shifts.get(week);
  }

  @Put(':week')
  @ApiOkResponse({ type: ShiftPlanDto })
  @ApiBadRequestResponse({
    description:
      'Invalid CSV or assignments: SHIFT_ROWS with errors[{line,code}]. No changes applied.',
  })
  save(
    @Param('week') week: string,
    @Body() data: SaveShiftPlanDto,
    @CurrentUser() actor: JwtUser,
  ) {
    return this.shifts.write(week, actor, { kind: 'save', data });
  }
  @Put(':week/activate')
  @ApiOkResponse({ type: ShiftPlanDto })
  activate(
    @Param('week') week: string,
    @Body() data: ConfirmShiftPlanDto,
    @CurrentUser() actor: JwtUser,
  ) {
    return this.shifts.write(week, actor, { kind: 'activate', data });
  }
  @Put(':week/revoke')
  @ApiOkResponse({ type: ShiftPlanDto })
  revoke(
    @Param('week') week: string,
    @Body() data: ConfirmShiftPlanDto,
    @CurrentUser() actor: JwtUser,
  ) {
    return this.shifts.write(week, actor, { kind: 'revoke', data });
  }
}
