import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JWT_ACCESS_KEY, JwtAuthGuard } from '@mega/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    SessionService,
    TokenService,
    JwtAuthGuard,
    {
      provide: JWT_ACCESS_KEY,
      useFactory: (config: ConfigService) => Buffer.from(config.getOrThrow<string>('JWT_ACCESS_SECRET'), 'base64'),
      inject: [ConfigService],
    },
  ],
})
export class AuthModule {}
