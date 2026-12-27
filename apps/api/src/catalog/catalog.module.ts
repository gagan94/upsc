import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { AdminSyllabusController } from './admin-syllabus.controller';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

@Module({
  imports: [BillingModule],
  controllers: [CatalogController, AdminSyllabusController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
