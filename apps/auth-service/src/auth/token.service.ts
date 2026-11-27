import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AccessPrincipal } from '@mega/contracts';
import { sign } from 'jsonwebtoken';

const ACCESS_LIFETIME_SECONDS = 15 * 60;
const REFRESH_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshHash: string;
  expiresAt: Date;
}

@Injectable()
export class TokenService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = Buffer.from(config.getOrThrow<string>('JWT_ACCESS_SECRET'), 'base64');
  }

  issue(principal: AccessPrincipal, now: Date = new Date()): IssuedTokens {
    const refreshToken = randomBytes(48).toString('base64url');
    const accessToken = sign(
      { sub: principal.sub, role: principal.role, iat: Math.floor(now.getTime() / 1000) },
      this.key,
      { algorithm: 'HS256', expiresIn: ACCESS_LIFETIME_SECONDS, jwtid: randomUUID() },
    );

    return {
      accessToken,
      refreshToken,
      refreshHash: this.digest(refreshToken),
      expiresAt: new Date(now.getTime() + REFRESH_LIFETIME_MS),
    };
  }

  digest(refreshToken: string): string {
    return createHash('sha256').update(refreshToken).digest('hex');
  }
}
