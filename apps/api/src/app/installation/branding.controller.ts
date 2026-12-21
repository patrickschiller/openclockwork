import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Put,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { JwtUser } from '../auth/jwt.strategy';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PublicBrandingDto, UpdateBrandingDto } from './branding.dto';
import { BrandingService } from './branding.service';

@ApiTags('installation')
@Controller('installation/branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicBrandingDto })
  get() {
    return this.branding.get();
  }

  @Put()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('HRAdmin')
  @ApiForbiddenResponse({
    description: 'Requires an administrator outside the shared demo.',
  })
  @ApiOkResponse({ type: PublicBrandingDto })
  change(
    @CurrentUser() actor: JwtUser,
    @Body() dto: UpdateBrandingDto,
    @Headers('x-openclockwork-demo') demo: string | undefined,
  ) {
    // This flag can only restrict access, never grant it. The web proxy
    // overwrites any caller-supplied value, including on shared demo hosts.
    if (demo === 'true' || process.env.DEMO_MODE === 'true') {
      throw new ForbiddenException('Branding is preview-only in the demo');
    }
    return this.branding.change(actor, dto);
  }

  @Get('icon/:size')
  @ApiProduces('image/png')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @Header('Cache-Control', 'no-cache')
  @Header('X-Content-Type-Options', 'nosniff')
  async icon(@Param('size') size: string) {
    return new StreamableFile(await this.branding.icon(size), {
      type: 'image/png',
    });
  }

  @Get('app.webmanifest')
  @ApiProduces('application/manifest+json')
  @ApiOkResponse({ schema: { type: 'object', additionalProperties: true } })
  @Header('Cache-Control', 'no-cache')
  @Header('Content-Type', 'application/manifest+json')
  app() {
    return this.branding.manifest(false);
  }
  @Get('kiosk.webmanifest')
  @ApiProduces('application/manifest+json')
  @ApiOkResponse({ schema: { type: 'object', additionalProperties: true } })
  @Header('Cache-Control', 'no-cache')
  @Header('Content-Type', 'application/manifest+json')
  kiosk() {
    return this.branding.manifest(true);
  }
}
