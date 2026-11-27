import { ConflictException } from '@nestjs/common';

export const EMAIL_ALREADY_REGISTERED_MESSAGE = 'Email is already registered';

export class EmailAlreadyRegisteredException extends ConflictException {
  constructor() {
    super(EMAIL_ALREADY_REGISTERED_MESSAGE);
  }
}
