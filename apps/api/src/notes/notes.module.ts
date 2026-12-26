import { Module } from '@nestjs/common';
import { NotebooksService } from './notebooks.service';
import { NotebooksController, NotesController } from './notes.controller';
import { NotesService } from './notes.service';
import { SectionsService } from './sections.service';

@Module({
  controllers: [NotebooksController, NotesController],
  providers: [NotebooksService, NotesService, SectionsService],
  exports: [NotebooksService, NotesService, SectionsService],
})
export class NotesModule {}
