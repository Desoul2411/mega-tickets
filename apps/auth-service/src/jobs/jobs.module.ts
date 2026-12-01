import { Module } from '@nestjs/common';
import { JobsRuntimeService } from './jobs-runtime.service';

@Module({
  providers: [JobsRuntimeService],
})
export class JobsModule {}
