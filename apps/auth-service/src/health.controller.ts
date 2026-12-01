import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: Pick<PrismaService, 'checkReadiness'>) {}

  @Get(['', 'live'])
  health(): { status: string } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<{ status: string }> {
    try {
      await this.prisma.checkReadiness();
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
