import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { PublishingController } from './publishing.controller.js';
import { PublishingService } from './publishing.service.js';

@Module({
  imports: [FormsModule],
  controllers: [PublishingController],
  providers: [PublishingService],
  exports: [PublishingService], // 결과 공개 설정이 같은 잠금·If-Match 규칙을 쓴다
})
export class PublishingModule {}
