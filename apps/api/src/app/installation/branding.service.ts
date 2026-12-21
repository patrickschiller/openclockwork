import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PNG } from 'pngjs';
import type { InstallationBranding } from '@prisma/client';
import type { JwtUser } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import type { PublicBrandingDto, UpdateBrandingDto } from './branding.dto';

function view(row: InstallationBranding | null): PublicBrandingDto {
  return {
    revision: row?.revision ?? 0,
    name: row?.name ?? null,
    accent: row?.accent ?? null,
    supportUrl: row?.supportUrl ?? null,
    hasLogo: !!row?.icon512,
  };
}

function pack(image: PNG): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    image.on('data', (chunk: Buffer) => chunks.push(chunk));
    image.on('error', reject);
    image.on('end', () => resolve(Buffer.concat(chunks)));
    image.pack();
  });
}

async function icons(logo: string | null | undefined) {
  if (logo === undefined) return {};
  if (logo === null) return { icon512: null, icon192: null };
  try {
    const prefix = 'data:image/png;base64,';
    if (
      !logo.startsWith(prefix) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(logo.slice(prefix.length))
    )
      throw new Error();
    const bytes = Buffer.from(logo.slice(prefix.length), 'base64');
    // Bound the decoder before allocating pixel storage; accept only the
    // non-interlaced, 8-bit RGB(A) output of the settings canvas.
    if (
      bytes.length < 33 ||
      bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      bytes.readUInt32BE(8) !== 13 ||
      bytes.toString('ascii', 12, 16) !== 'IHDR' ||
      bytes.readUInt32BE(16) !== 512 ||
      bytes.readUInt32BE(20) !== 512 ||
      bytes[24] !== 8 ||
      ![2, 6].includes(bytes[25]) ||
      bytes[28] !== 0
    )
      throw new Error();
    const source = await new Promise<PNG>((resolve, reject) => {
      new PNG({ checkCRC: true }).parse(bytes, (error, image) =>
        error ? reject(error) : resolve(image),
      );
    });
    const large = new PNG({ width: 512, height: 512 });
    source.data.copy(large.data);
    const small = new PNG({ width: 192, height: 192 });
    for (let y = 0; y < 192; y++)
      for (let x = 0; x < 192; x++) {
        const offset =
          4 *
          (Math.floor(((y + 0.5) * 512) / 192) * 512 +
            Math.floor(((x + 0.5) * 512) / 192));
        small.data.writeUInt32BE(
          large.data.readUInt32BE(offset),
          4 * (y * 192 + x),
        );
      }
    // Never serve uploaded metadata, appended content or an external image URL.
    const [icon512, icon192] = await Promise.all([pack(large), pack(small)]);
    return {
      icon512: new Uint8Array(icon512),
      icon192: new Uint8Array(icon192),
    };
  } catch {
    throw new BadRequestException('Invalid branding image');
  }
}

@Injectable()
export class BrandingService {
  constructor(private readonly prisma: PrismaService) {}
  async get(): Promise<PublicBrandingDto> {
    return view(
      await this.prisma.installationBranding.findUnique({ where: { id: 1 } }),
    );
  }

  async change(actor: JwtUser, dto: UpdateBrandingDto) {
    const name = dto.name.trim() || null;
    if (name && /[\p{Cc}\p{Cf}]/u.test(name))
      throw new BadRequestException('Invalid display name');
    const supportUrl = dto.supportUrl.trim() || null;
    if (supportUrl) {
      let url: URL;
      try {
        url = new URL(supportUrl);
      } catch {
        throw new BadRequestException('Invalid support link');
      }
      if (
        url.protocol !== 'https:' ||
        !/^https:\/\//i.test(supportUrl) ||
        url.username ||
        url.password ||
        /\s/.test(supportUrl)
      )
        throw new BadRequestException(
          'Expected an HTTPS support link without credentials',
        );
    }
    const data = {
      name,
      accent: dto.accent || null,
      supportUrl,
      ...(await icons(dto.logo)),
      revision: dto.revision + 1,
    };
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
      const hr = await tx.employee.findUnique({ where: { id: actor.id } });
      const settings = await tx.installationSettings.findUnique({
        where: { id: 1 },
      });
      if (
        !hr?.isActive ||
        hr.role !== 'HRAdmin' ||
        hr.authVersion !== (actor.authVersion ?? 0) ||
        (settings?.mode === 'Solo' && settings.ownerEmployeeId !== actor.id)
      )
        throw new ForbiddenException('Administrator required');
      const current = await tx.installationBranding.findUnique({
        where: { id: 1 },
        select: { revision: true },
      });
      if ((current?.revision ?? 0) !== dto.revision)
        throw new ConflictException('Reload branding settings');
      return view(
        await tx.installationBranding.upsert({
          where: { id: 1 },
          create: { id: 1, ...data },
          update: data,
        }),
      );
    });
  }

  async icon(size: string) {
    if (size !== '192' && size !== '512') throw new NotFoundException();
    const brand = await this.prisma.installationBranding.findUnique({
      where: { id: 1 },
    });
    const file = size === '192' ? brand?.icon192 : brand?.icon512;
    if (!file) throw new NotFoundException();
    return Buffer.from(file);
  }

  async manifest(kiosk: boolean) {
    const brand = await this.get();
    const name = brand.name ?? 'OpenClockwork';
    const start = kiosk ? '/kiosk' : '/';
    const icon = (size: number) => ({
      sizes: size + 'x' + size,
      type: 'image/png',
      purpose: 'any',
      src: brand.hasLogo
        ? '/api/installation/branding/icon/' + size + '?v=' + brand.revision
        : '/pwa-' + size + '.png',
    });
    return {
      name: kiosk ? name + ' Terminal' : name,
      short_name: kiosk
        ? (brand.name ?? 'Clockwork') + ' Terminal'
        : (brand.name ?? 'Clockwork'),
      id: start,
      scope: '/',
      start_url: start,
      display: 'standalone',
      theme_color: brand.accent ?? (kiosk ? '#020617' : '#0f172a'),
      background_color: kiosk ? '#020617' : '#0f172a',
      icons: [icon(192), icon(512), { ...icon(512), purpose: 'maskable' }],
    };
  }
}
