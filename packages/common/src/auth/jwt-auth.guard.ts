import { Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { AccessPrincipalSchema, type AccessPrincipal } from '@mega/contracts';
import { verify } from 'jsonwebtoken';
import { JWT_ACCESS_KEY } from './access-key';

interface AuthenticatedRequest {
  headers: { authorization?: unknown };
  user?: AccessPrincipal;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(@Inject(JWT_ACCESS_KEY) private readonly key: Buffer) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer ([^\s]+)$/i.exec(header) : null;
    if (!match) throw new UnauthorizedException('Invalid access token');

    try {
      const claims = verify(match[1], this.key, { algorithms: ['HS256'] });
      if (typeof claims === 'string'
        || typeof claims.exp !== 'number'
        || !Number.isFinite(claims.exp)
        || claims.exp <= Math.floor(Date.now() / 1000)) {
        throw new Error('Invalid expiry');
      }
      request.user = AccessPrincipalSchema.parse({ sub: claims.sub, role: claims.role });
      return true;
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
  }
}
