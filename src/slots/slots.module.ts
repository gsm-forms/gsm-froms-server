import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { ResponsesModule } from '../responses/responses.module.js';
import { SlotsController } from './slots.controller.js';
import { SlotsService } from './slots.service.js';

@Module({
  imports: [FormsModule, ResponsesModule],
  controllers: [SlotsController],
  providers: [SlotsService],
})
export class SlotsModule {}
