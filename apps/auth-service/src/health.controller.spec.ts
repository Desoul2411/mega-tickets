import { describe, expect, it, jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('AC-14: liveness returns status without checking PostgreSQL', () => {
    const checkReadiness = jest.fn<() => Promise<void>>();
    const controller = new HealthController({ checkReadiness });

    expect(controller.health()).toEqual({ status: 'ok' });
    expect(checkReadiness).not.toHaveBeenCalled();
  });

  it('AC-15: readiness returns status after a successful check', async () => {
    const checkReadiness = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const controller = new HealthController({ checkReadiness });

    await expect(controller.ready()).resolves.toEqual({ status: 'ok' });
    expect(checkReadiness).toHaveBeenCalledTimes(1);
  });

  it('AC-16: readiness maps a database failure to service unavailable', async () => {
    const checkReadiness = jest.fn<() => Promise<void>>().mockRejectedValue(new Error('database detail'));
    const controller = new HealthController({ checkReadiness });

    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
  });
});
