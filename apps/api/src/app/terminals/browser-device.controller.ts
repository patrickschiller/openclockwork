import {
  Body,
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiProperty,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { BrowserCookies } from '../security/browser-cookies';
import {
  TerminalRateLimit,
  TerminalRateLimitGuard,
} from './terminal-rate-limit.guard';
import { TerminalsService } from './terminals.service';
import { KioskTerminalDto, PairTerminalDto } from './terminals.dto';

export class BrowserPairedTerminalDto {
  @ApiProperty({ type: KioskTerminalDto })
  terminal!: KioskTerminalDto;
}
@ApiTags('terminal-browser')
@ApiHeader({
  name: 'X-OCW-CSRF',
  required: true,
  description: 'Purpose-bound proof from browser/context',
})
@Controller('terminals/browser')
export class BrowserDeviceController {
  constructor(
    private readonly devices: TerminalsService,
    private readonly cookies: BrowserCookies,
  ) {}
  @Post('pair')
  @Header('Cache-Control', 'no-store')
  @UseGuards(TerminalRateLimitGuard)
  @TerminalRateLimit('pair')
  @ApiCreatedResponse({
    type: BrowserPairedTerminalDto,
    description: 'Device credential delivered as an HttpOnly cookie only.',
  })
  async pair(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: PairTerminalDto,
  ) {
    this.cookies.check(req, 'pair');
    const { deviceToken, terminal } = await this.devices.pair(dto, true);
    this.cookies.write(res, 'device', deviceToken);
    return { terminal };
  }

  @Post('handover')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @UseGuards(TerminalRateLimitGuard)
  @TerminalRateLimit('pair')
  @ApiNoContentResponse({
    description: 'Pending cookie; no booking rights yet',
  })
  async handover(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.cookies.check(req, 'handover');
    const token = req.headers.authorization?.match(
      /^Bearer (octd_[A-Za-z0-9_-]{43})$/,
    )?.[1];
    if (!token)
      throw new UnauthorizedException('Active legacy device required');
    const pending = await this.devices.beginHandover(token);
    this.cookies.write(res, 'device', pending);
  }
  @Post('confirm')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth('kioskDevice')
  @ApiNoContentResponse({
    description:
      'Device active; confirmation may be retried after a lost response',
  })
  async confirm(@Req() req: Request) {
    await this.devices.confirmHandover(this.cookies.check(req, 'confirm'));
  }
}
