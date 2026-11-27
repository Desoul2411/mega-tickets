import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { CurrentAccountSchema, TokenPairSchema } from '@mega/contracts';
import { sign, verify } from 'jsonwebtoken';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

describe('current-account', () => {
  let fixture: TestFixture;
  let prisma: PrismaService;

  beforeAll(async () => {
    fixture = await createFixture();
    prisma = fixture.app.get(PrismaService);
  }, 120000);

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.refreshFamily.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('AC-12: returns only the authenticated user account', async () => {
    const first = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'first@example.com', password: 'password1' }).expect(201)).body);
    const second = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'second@example.com', password: 'password2' }).expect(201)).body);
    const secret = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');

    for (const [pair, email] of [[first, 'first@example.com'], [second, 'second@example.com']] as const) {
      const claims = verify(pair.accessToken, secret, { algorithms: ['HS256'] });
      if (typeof claims === 'string' || !claims.sub) throw new Error('Expected subject');
      const response = await request(fixture.app.getHttpServer()).get('/auth/me')
        .set('Authorization', `Bearer ${pair.accessToken}`).expect(200);
      expect(CurrentAccountSchema.parse(response.body)).toEqual({ id: claims.sub, email, role: 'USER' });
      expect(Object.keys(response.body).sort()).toEqual(['email', 'id', 'role']);
    }
  }, 30000);

  it('AC-8: rejects current-account access without an access token', async () => {
    await request(fixture.app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('AC-12: rejects a valid token whose account is missing', async () => {
    const key = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');
    const token = sign({ sub: '550e8400-e29b-41d4-a716-446655440000', role: 'USER' }, key, {
      algorithm: 'HS256',
      expiresIn: 900,
    });
    await request(fixture.app.getHttpServer()).get('/auth/me')
      .set('Authorization', `Bearer ${token}`).expect(401);
  });
});
