import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AccessPrincipal, type Role } from '@mega/contracts';
import { ROLES_METADATA } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles) return true;

    const request = context.switchToHttp().getRequest<{ user?: AccessPrincipal }>();
    if (!request.user) throw new UnauthorizedException('Invalid access token');
    if (!roles.includes(request.user.role)) throw new ForbiddenException('Insufficient permissions');
    return true;
  }
}
