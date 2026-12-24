import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { JwtUser } from '../auth/jwt.strategy';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentTerminalDevice } from './current-terminal-device.decorator';
import {
  TerminalDeviceGuard,
  type TerminalDevicePrincipal,
} from './terminal-device.guard';
import {
  BookTerminalDto,
  BookTerminalResultDto,
  IdentifyChallengeDto,
  IdentifyTerminalDto,
  IdentifyTerminalResultDto,
  KioskActivityStateDto,
  KioskGrantDto,
  KioskQuantityDto,
  SelectKioskActivityDto,
  SelectKioskActivityResultDto,
  TerminalAuditPageDto,
  TerminalAuditQueryDto,
} from './terminal-auth.dto';
import { TerminalAuthService } from './terminal-auth.service';
import { TerminalAuditService } from './terminal-audit.service';

interface LimitResponse {
  setHeader(name: string, value: string): void;
}

@ApiTags('terminal-auth')
@ApiBearerAuth()
@Controller('terminals')
export class TerminalAuthController {
  constructor(
    private readonly auth: TerminalAuthService,
    private readonly audit: TerminalAuditService,
  ) {}
  private async limitedResponse<T>(
    response: LimitResponse,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429)
        response.setHeader('Retry-After', '60');
      throw error;
    }
  }
  @Post('kiosk/challenge')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: IdentifyChallengeDto })
  challenge(
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () => this.auth.challenge(device));
  }
  @Post('kiosk/identify')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: IdentifyTerminalResultDto })
  identify(
    @Body() dto: IdentifyTerminalDto,
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () =>
      this.auth.identify(dto, device),
    );
  }
  @Post('kiosk/activity-state')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: KioskActivityStateDto })
  activityState(
    @Body() dto: KioskGrantDto,
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () =>
      this.auth.activityState(dto, device),
    );
  }
  @Post('kiosk/activity')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: SelectKioskActivityResultDto })
  selectActivity(
    @Body() dto: SelectKioskActivityDto,
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () =>
      this.auth.selectActivity(dto, device),
    );
  }
  @Post('kiosk/book')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: BookTerminalResultDto })
  book(
    @Body() dto: BookTerminalDto,
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () => this.auth.book(dto, device));
  }
  @Post('kiosk/quantity')
  @ApiCookieAuth('kioskDevice')
  @ApiHeader({
    name: 'X-OCW-CSRF',
    required: false,
    description:
      'Required for device cookie requests: kiosk proof from browser/context. Not used with bearer devices.',
  })
  @UseGuards(TerminalDeviceGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @ApiNoContentResponse({
    description:
      'Quantity saved or optional prompt skipped. The booking itself is unchanged.',
  })
  quantity(
    @Body() dto: KioskQuantityDto,
    @CurrentTerminalDevice() device: TerminalDevicePrincipal,
    @Res({ passthrough: true }) response: LimitResponse,
  ) {
    return this.limitedResponse(response, () =>
      this.auth.quantity(dto, device),
    );
  }

  @Get('audit-events')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HRAdmin')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: TerminalAuditPageDto })
  events(@Query() query: TerminalAuditQueryDto, @CurrentUser() user: JwtUser) {
    return this.audit.list(query, user.id);
  }
}
