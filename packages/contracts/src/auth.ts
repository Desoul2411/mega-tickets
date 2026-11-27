import { z } from 'zod';

export const EmailSchema = z.email().transform((email) => email.toLowerCase());
export const RoleSchema = z.enum(['USER', 'ADMIN']);

const RegistrationPasswordSchema = z.string().refine((password) => {
  const length = Array.from(password).length;
  return length >= 8
    && length <= 128
    && !/[^\p{L}\p{Nd}]/u.test(password)
    && /\p{L}/u.test(password)
    && /\p{Nd}/u.test(password);
}, 'Password must contain 8–128 letters and decimal digits, including at least one of each');

export const RegisterSchema = z.strictObject({
  email: EmailSchema,
  password: RegistrationPasswordSchema,
});

export const LoginSchema = z.strictObject({
  email: EmailSchema,
  password: z.string(),
});

export const RefreshSchema = z.strictObject({
  refreshToken: z.string().min(1),
});

export const TokenPairSchema = z.strictObject({
  accessToken: z.string(),
  refreshToken: z.string(),
});

export const AccessPrincipalSchema = z.strictObject({
  sub: z.uuid(),
  role: RoleSchema,
});

export const CurrentAccountSchema = z.strictObject({
  id: z.uuid(),
  email: EmailSchema,
  role: RoleSchema,
});

export type Email = z.infer<typeof EmailSchema>;
export type Role = z.infer<typeof RoleSchema>;
export type Register = z.infer<typeof RegisterSchema>;
export type Login = z.infer<typeof LoginSchema>;
export type Refresh = z.infer<typeof RefreshSchema>;
export type TokenPair = z.infer<typeof TokenPairSchema>;
export type AccessPrincipal = z.infer<typeof AccessPrincipalSchema>;
export type CurrentAccount = z.infer<typeof CurrentAccountSchema>;
