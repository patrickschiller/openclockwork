import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import {
  ApiExtraModels,
  ApiSecurity,
  getSchemaPath,
  ApiTooManyRequestsResponse,
  ApiForbiddenResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { BrowserCookies } from '../security/browser-cookies';
import { FactorsService } from '../security/factors.service';
import { SecurityConfig } from '../security/security.module';
import { APP_VERSION } from '../app-version';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { JwtUser } from './jwt.strategy';
import {
  BrowserLoginDto,
  BrowserLoginResponseDto,
  BrowserProfileDto,
  SessionDto,
  ChallengeDto,
  FactorStepDto,
  ContextDto,
  CodesDto,
  RegistrationDto,
  RecoveryProofDto,
  FactorStatusDto,
} from './browser.dto';

const proof = () =>
  ApiHeader({
    name: 'X-OCW-CSRF',
    required: true,
    description: 'Purpose-bound proof from browser/context',
  });
@ApiTags('browser')
@ApiExtraModels(FactorStepDto)
@Controller('auth/browser')
export class BrowserController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: BrowserCookies,
    private readonly factors: FactorsService,
    private readonly security: SecurityConfig,
  ) {}

  @Get('profile')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: BrowserProfileDto })
  profile(@Req() req: Request) {
    const protectedBrowser = !!this.security.policy.browserOrigin;
    return {
      protectedBrowser,
      strongPasswords: this.security.policy.strongPasswords,
      passkeys: protectedBrowser && !this.cookies.demo(req),
      version: APP_VERSION,
    };
  }

  @Get('context')
  @Header('Cache-Control', 'no-store')
  @ApiHeader({ name: 'X-OCW-Context', required: true, description: '1' })
  @ApiOkResponse({ type: ContextDto })
  context(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.cookies.context(req, res);
  }

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @proof()
  @ApiOkResponse({ type: BrowserLoginResponseDto })
  @ApiUnauthorizedResponse({
    description:
      'Invalid credentials, FACTOR_REQUIRED (assertion), or REGISTER_REPLACEMENT (registration only). No session until all factors succeed.',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(FactorStepDto) },
        {
          type: 'object',
          required: ['message'],
          properties: { message: { type: 'string' }, code: { type: 'string' } },
        },
      ],
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Login temporarily locked. Observe Retry-After.',
  })
  @ApiForbiddenResponse({
    description: 'Missing browser context or wrong origin.',
  })
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: BrowserLoginDto,
  ) {
    const binding = this.cookies.check(req, 'login');
    const result = await this.auth
      .login(
        dto.email,
        dto.password,
        req.ip ?? req.socket.remoteAddress ?? 'unknown-peer',
        {
          transport: 'browser',
          binding,
          challengeId: dto.challengeId,
          assertion: dto.assertion,
          recoveryCode: dto.recoveryCode,
          demo: this.cookies.demo(req),
        },
      )
      .catch((error: unknown) => {
        if (error instanceof HttpException && error.getStatus() === 429) {
          const body = error.getResponse();
          if (
            typeof body === 'object' &&
            'retryAfterSeconds' in body &&
            typeof body.retryAfterSeconds === 'number'
          )
            res.setHeader('Retry-After', String(body.retryAfterSeconds));
        }
        throw error;
      });
    const prior = this.cookies.read(req, 'refresh');
    if (prior) await this.auth.logout(prior, 'browser');
    const { refreshToken, ...safe } = result;
    this.cookies.write(res, 'refresh', refreshToken);
    this.cookies.clear(res, 'flow');
    return safe;
  }

  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @proof()
  @ApiCookieAuth('browserRefresh')
  @ApiOkResponse({ type: SessionDto })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { refreshToken, ...safe } = await this.auth.refresh(
      this.cookies.check(req, 'refresh'),
      'browser',
    );
    this.cookies.write(res, 'refresh', refreshToken);
    return safe;
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @proof()
  @ApiCookieAuth('browserRefresh')
  @ApiNoContentResponse({ description: 'Refresh family revoked' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(this.cookies.check(req, 'logout'), 'browser');
    this.cookies.clear(res, 'refresh');
  }

  @Get('factors')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: FactorStatusDto })
  status(@CurrentUser() user: JwtUser) {
    return this.factors.status(user);
  }

  @Post('register/options')
  @HttpCode(200)
  @proof()
  @ApiSecurity({ bearer: [], browserRefresh: [] })
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ChallengeDto })
  start(@CurrentUser() user: JwtUser, @Req() req: Request) {
    return this.factors.start(user, this.cookies.requireFactors(req));
  }

  @Post('register/finish')
  @HttpCode(200)
  @proof()
  @ApiSecurity({ bearer: [], browserRefresh: [] })
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: CodesDto })
  async finish(
    @CurrentUser() user: JwtUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: RegistrationDto,
  ) {
    const result = await this.factors.finish(
      dto.challengeId,
      dto.attestation,
      '',
      user,
      this.cookies.requireFactors(req),
    );
    this.cookies.clear(res, 'refresh');
    return result;
  }

  @Post('recovery/finish')
  @HttpCode(200)
  @proof()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: CodesDto })
  async recover(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: RegistrationDto,
  ) {
    if (this.cookies.demo(req)) throw new ForbiddenException();
    const result = await this.factors.finish(
      dto.challengeId,
      dto.attestation,
      this.cookies.check(req, 'replacement'),
    );
    this.cookies.clear(res, 'flow');
    return result;
  }

  @Post('recovery/check')
  @HttpCode(200)
  @proof()
  @ApiSecurity({ bearer: [], browserRefresh: [] })
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({
    schema: { type: 'object', properties: { verified: { type: 'boolean' } } },
  })
  check(
    @Req() req: Request,
    @CurrentUser() user: JwtUser,
    @Body() dto: RecoveryProofDto,
  ) {
    return this.factors.confirmBackup(
      user,
      dto.code,
      this.cookies.requireFactors(req),
    );
  }
}
