import { SetMetadata } from '@nestjs/common';
import { type Role } from '@mega/contracts';

export const ROLES_METADATA = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_METADATA, roles);
