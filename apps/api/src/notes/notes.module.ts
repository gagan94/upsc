import { Module } from '@nestjs/common';
import { NotebooksService } from './notebooks.service';
import { NotebooksController, NotesController } from './notes.controller';
import { NotesService } from './notes.service';
import { SourcesService } from './sources.service';

@Module({
  controllers: [NotebooksController, NotesController],
  providers: [NotebooksService, NotesService, SourcesService],
  exports: [NotebooksService, NotesService, SourcesService],
})
export class NotesModule {}
