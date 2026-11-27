import { Controller, Get, Module, UseGuards, type Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JWT_ACCESS_KEY, JwtAuthGuard, Roles, RolesGuard } from '@mega/common';

export let adminCalls = 0;

export function resetAdminCalls(): void {
  adminCalls = 0;
}

@Controller('test')
class TestController {
  @Get('admin')
  @Roles('ADMIN')
  @UseGuards(JwtAuthGuard, RolesGuard)
  admin(): { status: string } {
    adminCalls += 1;
    return { status: 'admin' };
  }

  @Get('public')
  publicRoute(): { status: string } {
    return { status: 'public' };
  }
}

export function createGuardModule(appModule: Type<unknown>): Type<unknown> {
  @Module({
    imports: [appModule],
    controllers: [TestController],
    providers: [
      JwtAuthGuard,
      RolesGuard,
      {
        provide: JWT_ACCESS_KEY,
        useFactory: (config: ConfigService) => Buffer.from(config.getOrThrow<string>('JWT_ACCESS_SECRET'), 'base64'),
        inject: [ConfigService],
      },
    ],
  })
  class GuardTestModule {}

  return GuardTestModule;
}
