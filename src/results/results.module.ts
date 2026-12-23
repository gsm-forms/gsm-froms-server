import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { ResultsController } from './results.controller.js';
import { ResultsService } from './results.service.js';

@Module({
  imports: [FormsModule],
  controllers: [ResultsController],
  providers: [ResultsService],
})
export class ResultsModule {}
