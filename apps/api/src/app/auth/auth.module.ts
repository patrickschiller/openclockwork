import { BrowserCookies } from '../security/browser-cookies';
import { BrowserController } from './browser.controller';
import { FactorsService } from '../security/factors.service';
import { Module } from '@nestjs/common';
import { SecurityModule, SecurityConfig } from '../security/security.module';
import {
  JwtModule,
  JwtSecretRequestType,
  type JwtModuleOptions,
} from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { RolesGuard } from './roles.guard';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      imports: [SecurityModule],
      inject: [SecurityConfig],
      useFactory: ({ keys }: SecurityConfig): JwtModuleOptions => ({
        signOptions: { algorithm: 'HS256', keyid: keys.require('jwt').id },
        verifyOptions: { algorithms: ['HS256'] },
        secretOrKeyProvider: (kind, input) =>
          kind === JwtSecretRequestType.SIGN
            ? keys.require('jwt').value
            : keys.jwtSecret(String(input)),
      }),
    }),
  ],
  controllers: [AuthController, BrowserController],
  providers: [
    BrowserCookies,
    FactorsService,
    AuthService,
    JwtStrategy,
    RolesGuard,
  ],
  exports: [BrowserCookies, JwtModule, PassportModule, RolesGuard],
})
export class AuthModule {}
