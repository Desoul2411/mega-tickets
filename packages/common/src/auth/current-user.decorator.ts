import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { type AccessPrincipal } from '@mega/contracts';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessPrincipal =>
    context.switchToHttp().getRequest<{ user: AccessPrincipal }>().user,
);
