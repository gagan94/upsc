import { Module } from '@nestjs/common';
import { NotesModule } from '../notes/notes.module';
import { IngestAuthGuard } from './ingest.guard';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [NotesModule],
  controllers: [IngestController],
  providers: [IngestService, IngestAuthGuard],
  exports: [IngestService],
})
export class AffairsModule {}
