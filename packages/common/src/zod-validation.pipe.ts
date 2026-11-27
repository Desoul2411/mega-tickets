import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { type ZodType, type output } from 'zod';

export class ZodValidationPipe<TSchema extends ZodType> implements PipeTransform<unknown, output<TSchema>> {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): output<TSchema> {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      throw new BadRequestException('Invalid request');
    }

    return result.data;
  }
}
