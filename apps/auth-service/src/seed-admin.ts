import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { EmailSchema } from '@mega/contracts';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

async function seedAdmin(): Promise<void> {
  const envPath = resolve(process.cwd(), '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);

  const email = EmailSchema.safeParse(process.env.ADMIN_EMAIL);
  const databaseUrl = process.env.DATABASE_URL;
  if (!email.success || !databaseUrl) throw new Error('Invalid seed configuration');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    const result = await prisma.user.updateMany({
      where: { email: email.data },
      data: { role: 'ADMIN' },
    });
    if (result.count !== 1) throw new Error('Account not found');
  } finally {
    await prisma.$disconnect();
  }
}

void seedAdmin().then(
  () => Logger.log('Administrator seed completed', 'SeedAdmin'),
  () => {
    Logger.error('Administrator seed failed', 'SeedAdmin');
    process.exitCode = 1;
  },
);
