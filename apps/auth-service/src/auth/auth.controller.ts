import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard, ZodValidationPipe } from '@mega/common';
import { LoginSchema, RefreshSchema, RegisterSchema, type AccessPrincipal, type CurrentAccount, type Login, type Refresh, type Register, type TokenPair } from '@mega/contracts';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: SessionService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  currentAccount(@CurrentUser() principal: AccessPrincipal): Promise<CurrentAccount> {
    return this.auth.currentAccount(principal.sub);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Body(new ZodValidationPipe(RefreshSchema)) input: Refresh): Promise<void> {
    return this.sessions.logout(input.refreshToken);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body(new ZodValidationPipe(RefreshSchema)) input: Refresh): Promise<TokenPair> {
    return this.sessions.refresh(input.refreshToken);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodValidationPipe(LoginSchema)) input: Login): Promise<TokenPair> {
    return this.auth.login(input);
  }

  @Post('register')
  register(@Body(new ZodValidationPipe(RegisterSchema)) input: Register): Promise<TokenPair> {
    return this.auth.register(input);
  }
}
