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

  it('returns status and connects to the migrated PostgreSQL database', async () => {
    await request(fixture.app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
    const count = await fixture.app.get(PrismaService).user.count();
    expect(count).toBe(0);
  });
});
