import { Module } from '@nestjs/common';
import {
  MyResponsesController,
  ResponsesController,
} from './responses.controller.js';
import { ResponsesService } from './responses.service.js';

@Module({
  controllers: [ResponsesController, MyResponsesController],
  providers: [ResponsesService],
  exports: [ResponsesService], // 파일 업로드가 응답 자격을 같은 규칙으로 확인한다
})
export class ResponsesModule {}
