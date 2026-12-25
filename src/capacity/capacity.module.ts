import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { CapacityController } from './capacity.controller.js';
import { CapacityService } from './capacity.service.js';

@Module({
  imports: [FormsModule],
  controllers: [CapacityController],
  providers: [CapacityService],
})
export class CapacityModule {}
