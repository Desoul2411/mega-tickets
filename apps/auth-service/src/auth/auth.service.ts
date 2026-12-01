import { Injectable, UnauthorizedException } from '@nestjs/common';
import { type CurrentAccount, type Login, type Register, type TokenPair } from '@mega/contracts';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailAlreadyRegisteredException } from './email-already-registered.exception';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

const emailConflict = z.object({
  driverAdapterError: z.object({
    cause: z.object({ constraint: z.object({ index: z.literal('User_email_key') }) }),
  }),
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
  ) {}

  async currentAccount(id: string): Promise<CurrentAccount> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });
    if (!user) throw new UnauthorizedException('Invalid access token');
    return user;
  }

  async login(input: Login): Promise<TokenPair> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, role: true, passwordHash: true },
    });
    const valid = await this.passwords.verify(input.password, user?.passwordHash ?? null);

    if (!user || !valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.prisma.$transaction((tx) => this.sessions.create(tx, { sub: user.id, role: user.role }));
  }

  async register(input: Register): Promise<TokenPair> {
    const passwordHash = await this.passwords.hash(input.password);

    return this.prisma.$transaction(async (tx) => {
      let user: { id: string; role: 'USER' | 'ADMIN' };
      try {
        user = await tx.user.create({
          data: { email: input.email, passwordHash, role: 'USER' },
          select: { id: true, role: true },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError
          && error.code === 'P2002'
          && emailConflict.safeParse(error.meta).success) {
          throw new EmailAlreadyRegisteredException();
        }
        throw error;
      }

      await tx.welcomeEmail.create({ data: { userId: user.id } });
      return this.sessions.create(tx, { sub: user.id, role: user.role });
    });
  }
}
