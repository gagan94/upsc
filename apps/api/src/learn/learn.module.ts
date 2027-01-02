import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { LearnController } from './learn.controller';
import { LearnService } from './learn.service';

@Module({
  imports: [BillingModule],
  controllers: [LearnController],
  providers: [LearnService],
})
export class LearnModule {}
