import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { QuestionsController } from './questions.controller.js';
import { QuestionsService } from './questions.service.js';

@Module({
  imports: [FormsModule],
  controllers: [QuestionsController],
  providers: [QuestionsService],
  exports: [QuestionsService], // 분기 저장이 같은 편집 규칙(edit)을 쓴다
})
export class QuestionsModule {}
