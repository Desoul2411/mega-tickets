import { describe, expect, it } from '@jest/globals';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns the liveness status', () => {
    expect(new HealthController().health()).toEqual({ status: 'ok' });
  });
});
