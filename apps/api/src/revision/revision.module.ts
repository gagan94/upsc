import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { CardsService } from './cards.service';
import { RevisionController } from './revision.controller';

@Module({
  imports: [BillingModule],
  controllers: [RevisionController],
  providers: [CardsService],
  exports: [CardsService],
})
export class RevisionModule {}
