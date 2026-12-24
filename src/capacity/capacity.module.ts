import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { ResponsesModule } from '../responses/responses.module.js';
import { CapacityController } from './capacity.controller.js';
import { CapacityService } from './capacity.service.js';

@Module({
  imports: [FormsModule, ResponsesModule],
  controllers: [CapacityController],
  providers: [CapacityService],
})
export class CapacityModule {}
