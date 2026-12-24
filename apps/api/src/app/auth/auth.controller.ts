import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from './current-user.decorator';
import { AuthService } from './auth.service';
import {
  LoginDto,
  LogoutDto,
  ChangePasswordDto,
  UpdateOwnProfileDto,
  RefreshDto,
  UpdatePreferencesDto,
  LoginResponseDto,
  type EmployeeProfile,
  type LoginResponse,
  type RefreshResponse,
} from './auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { JwtUser } from './jwt.strategy';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  profile(
    @CurrentUser() user: JwtUser,
    @Body() dto: UpdateOwnProfileDto,
  ): Promise<EmployeeProfile> {
    return this.auth.updateOwnProfile(user.id, dto);
  }

  @Post('password')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  password(@CurrentUser() user: JwtUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
      user.factorVerified,
    );
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Authentication succeeded.',
    type: LoginResponseDto,
  })
  @ApiTooManyRequestsResponse({
    description: 'The account or network source exceeded its login budget.',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    try {
      // Do not trust a caller-provided forwarding header. Express `ip` is the
      // peer address unless the deployment explicitly configures trusted proxies.
      const source =
        request.ip ?? request.socket.remoteAddress ?? 'unknown-peer';
      return await this.auth.login(dto.email, dto.password, source);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) {
        const body = error.getResponse();
        const retryAfterSeconds =
          typeof body === 'object' &&
          body !== null &&
          'retryAfterSeconds' in body &&
          typeof body.retryAfterSeconds === 'number'
            ? body.retryAfterSeconds
            : 60;
        response.setHeader('Retry-After', String(retryAfterSeconds));
      }
      throw error;
    }
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshDto): Promise<RefreshResponse> {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The refresh session was revoked.' })
  logout(@Body() dto: LogoutDto): Promise<void> {
    return this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: JwtUser): Promise<EmployeeProfile> {
    return this.auth.getProfile(user.id);
  }

  @Patch('me/preferences')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  updatePreferences(
    @CurrentUser() user: JwtUser,
    @Body() dto: UpdatePreferencesDto,
  ): Promise<EmployeeProfile> {
    return this.auth.updatePreferences(user.id, dto.themePreference);
  }
}
