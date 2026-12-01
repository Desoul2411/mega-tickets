import { Injectable, UnauthorizedException } from '@nestjs/common';
import { type AccessPrincipal, type TokenPair } from '@mega/contracts';
import { type Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from './token.service';

@Injectable()
export class SessionService {
  constructor(
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async create(tx: Prisma.TransactionClient, principal: AccessPrincipal): Promise<TokenPair> {
    const family = await tx.refreshFamily.create({
      data: { userId: principal.sub },
      select: { id: true },
    });
    return this.issue(tx, family.id, principal);
  }

  private async issue(
    tx: Prisma.TransactionClient,
    familyId: string,
    principal: AccessPrincipal,
  ): Promise<TokenPair> {
    const issued = this.tokens.issue(principal);
    await tx.refreshToken.create({
      data: { familyId, tokenHash: issued.refreshHash, expiresAt: issued.expiresAt },
    });
    return { accessToken: issued.accessToken, refreshToken: issued.refreshToken };
  }

  private async lockFamily(tx: Prisma.TransactionClient, familyId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "RefreshFamily" WHERE "id" = ${familyId}::uuid FOR UPDATE
    `;
    return rows.length > 0;
  }

  async logout(refreshToken: string): Promise<void> {
    const hash = this.tokens.digest(refreshToken);
    const found = await this.prisma.$transaction(async (tx) => {
      const token = await tx.refreshToken.findUnique({
        where: { tokenHash: hash },
        select: { familyId: true },
      });
      if (!token) return false;

      if (!await this.lockFamily(tx, token.familyId)) return false;
      await tx.refreshFamily.updateMany({
        where: { id: token.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return true;
    }, { isolationLevel: 'ReadCommitted' });

    if (!found) throw new UnauthorizedException('Invalid refresh token');
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const hash = this.tokens.digest(refreshToken);
    const result = await this.prisma.$transaction(async (tx) => {
      const found = await tx.refreshToken.findUnique({
        where: { tokenHash: hash },
        select: { familyId: true },
      });
      if (!found) return null;

      if (!await this.lockFamily(tx, found.familyId)) return null;
      const token = await tx.refreshToken.findUnique({
        where: { tokenHash: hash },
        select: {
          id: true,
          usedAt: true,
          expiresAt: true,
          family: { select: { id: true, revokedAt: true, user: { select: { id: true, role: true } } } },
        },
      });
      if (!token || token.family.revokedAt) return null;

      const now = new Date();
      if (token.usedAt) {
        await tx.refreshFamily.update({ where: { id: token.family.id }, data: { revokedAt: now } });
        return null;
      }
      if (token.expiresAt <= now) return null;

      const consumed = await tx.refreshToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) return null;

      return this.issue(tx, token.family.id, {
        sub: token.family.user.id,
        role: token.family.user.role,
      });
    }, { isolationLevel: 'ReadCommitted' });

    // Reuse revocation must commit before the rejected request becomes an exception.
    if (!result) throw new UnauthorizedException('Invalid refresh token');
    return result;
  }
}
