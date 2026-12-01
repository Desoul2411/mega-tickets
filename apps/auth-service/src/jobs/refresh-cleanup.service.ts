import { PrismaService } from '../prisma/prisma.service';
import { CLEANUP_BATCH_SIZE } from './queues';

export interface CleanupResult {
  families: number;
  tokens: number;
}

export class RefreshCleanupService {
  constructor(private readonly prisma: PrismaService) {}

  async run(
    cutoff: Date = new Date(),
    batchSize = CLEANUP_BATCH_SIZE,
    signal?: AbortSignal,
  ): Promise<CleanupResult> {
    if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
      throw new Error('Invalid cleanup batch size');
    }

    const result: CleanupResult = { families: 0, tokens: 0 };
    while (!signal?.aborted) {
      const batch = await this.prisma.$transaction(async (tx) => {
        const candidates = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT family."id"
          FROM "RefreshFamily" AS family
          WHERE NOT EXISTS (
            SELECT 1 FROM "RefreshToken" AS token
            WHERE token."familyId" = family."id" AND token."expiresAt" > ${cutoff}
          )
          ORDER BY family."id"
          LIMIT ${batchSize}
          FOR UPDATE OF family SKIP LOCKED
        `;
        if (candidates.length === 0) return { candidates: 0, families: 0, tokens: 0 };

        // Recheck in a new statement after locking to see concurrently committed tokens.
        const eligible = await tx.refreshFamily.findMany({
          where: {
            id: { in: candidates.map((candidate) => candidate.id) },
            tokens: { none: { expiresAt: { gt: cutoff } } },
          },
          select: { id: true },
        });
        const ids = eligible.map((family) => family.id);
        if (ids.length === 0) return { candidates: candidates.length, families: 0, tokens: 0 };

        const tokens = await tx.refreshToken.deleteMany({ where: { familyId: { in: ids } } });
        const families = await tx.refreshFamily.deleteMany({ where: { id: { in: ids } } });
        return { candidates: candidates.length, families: families.count, tokens: tokens.count };
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });

      result.families += batch.families;
      result.tokens += batch.tokens;
      if (batch.candidates === 0) break;
    }
    return result;
  }
}
