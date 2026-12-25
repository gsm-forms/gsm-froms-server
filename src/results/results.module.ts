import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { PublishingModule } from '../publishing/publishing.module.js';
import { ExportsService } from './exports.service.js';
import { ResultsController } from './results.controller.js';
import { ResultsService } from './results.service.js';

@Module({
  imports: [FormsModule, PublishingModule],
  controllers: [ResultsController],
  providers: [ResultsService, ExportsService],
})
export class ResultsModule {}
