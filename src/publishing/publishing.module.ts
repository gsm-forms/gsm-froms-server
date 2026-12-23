import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { PublishingController } from './publishing.controller.js';
import { PublishingService } from './publishing.service.js';

@Module({
  imports: [FormsModule],
  controllers: [PublishingController],
  providers: [PublishingService],
})
export class PublishingModule {}
