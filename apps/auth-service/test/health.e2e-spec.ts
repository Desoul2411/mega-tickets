import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

describe('health', () => {
  let fixture: TestFixture;

  beforeAll(async () => {
    fixture = await createFixture();
  }, 120000);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('AC-14 through AC-16: reports liveness and PostgreSQL readiness before and after an outage', async () => {
    const count = await fixture.app.get(PrismaService).user.count();
    expect(count).toBe(0);
    for (const path of ['/health', '/health/live', '/health/ready']) {
      await request(fixture.app.getHttpServer()).get(path).timeout(5000).expect(200).expect({ status: 'ok' });
    }

    await fixture.container.stop();
    await request(fixture.app.getHttpServer()).get('/health/ready').timeout(5000)
      .expect(503).expect({ statusCode: 503, message: 'Service Unavailable' });
    for (const path of ['/health', '/health/live']) {
      await request(fixture.app.getHttpServer()).get(path).timeout(5000).expect(200).expect({ status: 'ok' });
    }
  }, 30000);
});
