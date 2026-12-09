import { Module } from '@nestjs/common';
import { NotesModule } from '../notes/notes.module';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { StateController } from './state.controller';
import { StateService } from './state.service';
import { IngestAuthGuard } from './ingest.guard';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [NotesModule],
  controllers: [IngestController, ArticlesController, StateController],
  providers: [IngestService, IngestAuthGuard, ArticlesService, StateService],
  exports: [IngestService, ArticlesService],
})
export class AffairsModule {}
