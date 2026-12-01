import { describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { WelcomeEmailService, type WelcomeSender } from './welcome-email.service';

describe('welcome email processor', () => {
  it('002 AC-3: rejects invalid job data with a generic unrecoverable error', async () => {
    const prisma = new PrismaService(new ConfigService({ DATABASE_URL: 'postgresql://invalid' }));
    const sender: WelcomeSender = { send: async () => undefined, close: () => undefined };
    try {
      await expect(new WelcomeEmailService(prisma, sender).process({
        data: { userId: 'sensitive-marker', extra: 'secret' }, attemptsMade: 0,
      })).rejects.toThrow(/^WELCOME_INVALID_JOB$/);
    } finally {
      await prisma.$disconnect();
    }
  });

  it('002 AC-3: replaces database diagnostics with a safe error', async () => {
    const prisma = new PrismaService(new ConfigService({ DATABASE_URL: 'postgresql://invalid' }));
    const transaction = jest.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('sensitive-db-marker'));
    const sender: WelcomeSender = { send: async () => undefined, close: () => undefined };
    try {
      await expect(new WelcomeEmailService(prisma, sender).process({
        data: { userId: '550e8400-e29b-41d4-a716-446655440000' }, attemptsMade: 0,
      })).rejects.toThrow(/^WELCOME_STORAGE_ERROR$/);
    } finally {
      transaction.mockRestore();
      await prisma.$disconnect();
    }
  });
});
