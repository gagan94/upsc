import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { CardsService } from './cards.service';
import { FromSourceService } from './from-source.service';
import { OverviewService } from './overview.service';
import { SessionsService } from './sessions.service';
import { RevisionController } from './revision.controller';

@Module({
  imports: [BillingModule],
  controllers: [RevisionController],
  providers: [CardsService, SessionsService, OverviewService, FromSourceService],
  exports: [CardsService, SessionsService, OverviewService],
})
export class RevisionModule {}
