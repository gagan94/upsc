import { Module } from '@nestjs/common';
import { NotesModule } from '../notes/notes.module';
import { AdminAffairsController } from './admin-affairs.controller';
import { AdminAffairsService } from './admin-affairs.service';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { AdminDigestsController, DigestsController } from './digests.controller';
import { DigestsService } from './digests.service';
import { StateController } from './state.controller';
import { StateService } from './state.service';
import { IngestAuthGuard } from './ingest.guard';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [NotesModule],
  controllers: [IngestController, ArticlesController, StateController, DigestsController, AdminDigestsController, AdminAffairsController],
  providers: [IngestService, IngestAuthGuard, ArticlesService, StateService, DigestsService, AdminAffairsService],
  exports: [IngestService, ArticlesService],
})
export class AffairsModule {}
