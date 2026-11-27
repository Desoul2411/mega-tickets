import { STATUS_CODES } from 'node:http';
import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { EMAIL_ALREADY_REGISTERED_MESSAGE, EmailAlreadyRegisteredException } from './auth/email-already-registered.exception';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (!(exception instanceof HttpException)) {
      this.logger.error('Unexpected HTTP error');
    }
    const response = host.switchToHttp().getResponse();
    this.adapterHost.httpAdapter.reply(response, {
      statusCode: status,
      message: exception instanceof EmailAlreadyRegisteredException
        ? EMAIL_ALREADY_REGISTERED_MESSAGE
        : STATUS_CODES[status] ?? 'HTTP Error',
    }, status);
  }
}
