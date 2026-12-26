import { Module } from '@nestjs/common';
import { NotebooksService } from './notebooks.service';
import { NotebooksController, NotesController } from './notes.controller';
import { NotesService } from './notes.service';
import { SectionsService } from './sections.service';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';

@Module({
  controllers: [NotebooksController, SourcesController, NotesController],
  providers: [NotebooksService, NotesService, SectionsService, SourcesService],
  exports: [NotebooksService, NotesService, SectionsService, SourcesService],
})
export class NotesModule {}
