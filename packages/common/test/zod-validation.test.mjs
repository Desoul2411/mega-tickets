import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '@mega/common';

test('AC-1 and AC-7: validation pipe returns transformed data', () => {
  const schema = z.strictObject({ email: z.email().transform((email) => email.toLowerCase()) });
  const pipe = new ZodValidationPipe(schema);

  assert.deepEqual(pipe.transform({ email: 'Buyer@Example.com' }), { email: 'buyer@example.com' });
});

test('AC-1 and AC-7: validation pipe rejects invalid data without exposing it', () => {
  const pipe = new ZodValidationPipe(z.strictObject({ password: z.string().min(8) }));
  const rejectedValue = 'secret';

  assert.throws(() => pipe.transform({ password: rejectedValue }), (error) => {
    assert.ok(error instanceof BadRequestException);
    assert.equal(error.getStatus(), 400);
    assert.equal(JSON.stringify(error.getResponse()).includes(rejectedValue), false);
    return true;
  });
});
