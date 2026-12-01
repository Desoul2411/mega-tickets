import { UnrecoverableError, type Job } from 'bullmq';
import { createTransport } from 'nodemailer';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { SMTP_SEND_TIMEOUT_MS, WELCOME_JOB_OPTIONS } from './queues';

const payloadSchema = z.strictObject({ userId: z.uuid() });

export interface WelcomeSender {
  send(recipient: string, signal: AbortSignal): Promise<void>;
  close(): void;
}

export function createWelcomeSender(host: string, port: number, from: string): WelcomeSender {
  const transporter = createTransport({
    host,
    port,
    secure: false,
    connectionTimeout: SMTP_SEND_TIMEOUT_MS,
    greetingTimeout: SMTP_SEND_TIMEOUT_MS,
    socketTimeout: SMTP_SEND_TIMEOUT_MS,
  });

  return {
    async send(recipient, signal) {
      const result = await transporter.sendMail({
        from,
        to: recipient,
        subject: 'Welcome to MegaTickets',
        text: 'Welcome to MegaTickets!',
        signal,
      });
      if (!result.accepted.includes(recipient)) {
        throw new Error('Recipient was not accepted');
      }
    },
    close: () => transporter.close(),
  };
}

export class WelcomeEmailService {
  constructor(private readonly prisma: PrismaService, private readonly sender: WelcomeSender) {}

  async process(job: Pick<Job<unknown>, 'data' | 'attemptsMade'>): Promise<void> {
    const payload = payloadSchema.safeParse(job.data);
    if (!payload.success) throw new UnrecoverableError('WELCOME_INVALID_JOB');

    let outcome: 'done' | 'failed' | 'smtp';
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '8s'`;
        await tx.$queryRaw`SELECT "userId" FROM "WelcomeEmail" WHERE "userId" = ${payload.data.userId}::uuid FOR UPDATE`;
        const receipt = await tx.welcomeEmail.findUnique({
          where: { userId: payload.data.userId },
          select: { state: true, user: { select: { email: true } } },
        });
        if (!receipt || receipt.state === 'SENT') return 'done';
        if (receipt.state === 'FAILED') return 'failed';

        try {
          await this.sender.send(receipt.user.email, AbortSignal.timeout(SMTP_SEND_TIMEOUT_MS));
        } catch {
          if (job.attemptsMade + 1 >= WELCOME_JOB_OPTIONS.attempts) {
            await tx.welcomeEmail.updateMany({
              where: { userId: payload.data.userId, state: 'PENDING' },
              data: { state: 'FAILED', finishedAt: new Date() },
            });
          }
          return 'smtp';
        }

        await tx.welcomeEmail.updateMany({
          where: { userId: payload.data.userId, state: 'PENDING' },
          data: { state: 'SENT', finishedAt: new Date() },
        });
        return 'done';
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 12000 });
    } catch {
      throw new Error('WELCOME_STORAGE_ERROR');
    }

    if (outcome === 'failed') throw new UnrecoverableError('WELCOME_DELIVERY_FAILED');
    if (outcome === 'smtp') throw new Error('WELCOME_SMTP_ERROR');
  }
}
