import { Module } from '@nestjs/common';
import { NotebooksService } from './notebooks.service';
import { NotebooksController, NotesController } from './notes.controller';
import { NotesService } from './notes.service';

@Module({
  controllers: [NotebooksController, NotesController],
  providers: [NotebooksService, NotesService],
  exports: [NotebooksService, NotesService],
})
export class NotesModule {}
