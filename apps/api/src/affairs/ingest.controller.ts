import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { IngestAuthGuard } from './ingest.guard';
import { IngestService } from './ingest.service';

@Controller('ingest/v1')
@UseGuards(IngestAuthGuard)
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Post('articles')
  async create(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const r = await this.ingest.ingest(body);
    res.status(r.duplicate ? 200 : 201);
    return r.duplicate ? { id: r.id, duplicate: true } : r;
  }

  @Put('articles/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.ingest.update(id, body);
  }

  @Post('articles/:id/retract')
  @HttpCode(200)
  retract(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.ingest.retract(id, body);
  }

  @Get('health')
  health() {
    return this.ingest.health();
  }
}
