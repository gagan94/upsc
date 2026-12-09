import { Module } from '@nestjs/common';
import { NotesModule } from '../notes/notes.module';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { IngestAuthGuard } from './ingest.guard';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [NotesModule],
  controllers: [IngestController, ArticlesController],
  providers: [IngestService, IngestAuthGuard, ArticlesService],
  exports: [IngestService, ArticlesService],
})
export class AffairsModule {}
