import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import request from 'supertest';
import { AuthService } from '../src/auth/auth.service';
import { createFixture, type TestFixture } from './fixture';

describe('HTTP error redaction', () => {
  let fixture: TestFixture;

  beforeAll(async () => {
    fixture = await createFixture();
  }, 120000);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('does not expose malformed JSON values in response or any log argument', async () => {
    const marker = 'SYNTH';
    fixture.logs.length = 0;
    const response = await request(fixture.app.getHttpServer())
      .post('/auth/login?synthetic-path-marker')
      .set('Content-Type', 'application/json')
      .send(`{"password":${marker}}`)
      .expect(400);

    expect(JSON.stringify(response.body)).not.toContain(marker);
    expect(JSON.stringify(response.body)).not.toContain('synthetic-path-marker');
    expect(fixture.logs.join('\n')).not.toContain(marker);
    expect(fixture.logs.join('\n')).not.toContain('synthetic-path-marker');
  });

  it('preserves 404 and 413 without exposing paths or request data', async () => {
    const marker = 'synthetic-path-marker';
    fixture.logs.length = 0;
    const missing = await request(fixture.app.getHttpServer()).get(`/${marker}`).expect(404);
    const oversized = await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'buyer@example.com', password: marker.repeat(12000) }).expect(413);
    expect(JSON.stringify(missing.body)).not.toContain(marker);
    expect(JSON.stringify(oversized.body)).not.toContain(marker);
    expect(fixture.logs.join('\n')).not.toContain(marker);
  });

  it('keeps messages from other conflict exceptions private', async () => {
    const spy = jest.spyOn(fixture.app.get(AuthService), 'register')
      .mockRejectedValueOnce(new ConflictException('synthetic-private-conflict-marker'));
    try {
      await request(fixture.app.getHttpServer()).post('/auth/register')
        .send({ email: 'buyer@example.com', password: 'password1' })
        .expect(409, { statusCode: 409, message: 'Conflict' });
    } finally {
      spy.mockRestore();
    }
  });

  it('does not expose unexpected exception values in response or any log argument', async () => {
    const marker = 'synthetic-exception-marker-456';
    fixture.logs.length = 0;
    const spy = jest.spyOn(fixture.app.get(AuthService), 'login').mockRejectedValueOnce(new Error(marker));
    try {
      const response = await request(fixture.app.getHttpServer())
        .post('/auth/login?synthetic-path-marker')
        .send({ email: 'buyer@example.com', password: marker })
        .expect(500);

      expect(JSON.stringify(response.body)).not.toContain(marker);
      expect(JSON.stringify(response.body)).not.toContain('synthetic-path-marker');
      expect(fixture.logs.join('\n')).not.toContain(marker);
      expect(fixture.logs.join('\n')).not.toContain('synthetic-path-marker');
    } finally {
      spy.mockRestore();
    }
  });
});
