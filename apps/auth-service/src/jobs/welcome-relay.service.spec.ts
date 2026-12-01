import { describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { WelcomeRelayService, type RelayProducer } from './welcome-relay.service';

describe('welcome relay', () => {
  it('002 AC-1: avoids creating a producer when no receipts are due', async () => {
    const prisma = new PrismaService(new ConfigService({ DATABASE_URL: 'postgresql://invalid' }));
    const transaction = jest.spyOn(prisma, '$transaction').mockResolvedValueOnce([]);
    const factory = jest.fn<() => RelayProducer>();
    try {
      const service = new WelcomeRelayService(prisma, factory);
      expect(await service.runOnce()).toEqual({ claimed: 0, failed: 0 });
      expect(factory).not.toHaveBeenCalled();
    } finally {
      transaction.mockRestore();
      await prisma.$disconnect();
    }
  });

  it('002 AC-2: disconnects a stuck producer at its deadline and reports a safe failure count', async () => {
    jest.useFakeTimers();
    const prisma = new PrismaService(new ConfigService({ DATABASE_URL: 'postgresql://invalid' }));
    const transaction = jest.spyOn(prisma, '$transaction').mockResolvedValueOnce([
      { userId: '550e8400-e29b-41d4-a716-446655440000' },
    ]);
    let rejectConnection: (reason: Error) => void = () => undefined;
    const pending = new Promise<undefined>((_, reject) => { rejectConnection = reject; });
    const producer: RelayProducer = {
      getJob: () => pending,
      add: async () => undefined,
      disconnect: () => rejectConnection(new Error('synthetic connection detail')),
      close: async () => undefined,
    };
    try {
      const service = new WelcomeRelayService(prisma, () => producer);
      const result = service.runOnce();
      await jest.advanceTimersByTimeAsync(2000);
      expect(await result).toEqual({ claimed: 1, failed: 1 });
    } finally {
      jest.useRealTimers();
      transaction.mockRestore();
      await prisma.$disconnect();
    }
  });

});
