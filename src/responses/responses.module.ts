import { Module } from '@nestjs/common';
import {
  MyResponsesController,
  ResponsesController,
} from './responses.controller.js';
import { ResponsesService } from './responses.service.js';

@Module({
  controllers: [ResponsesController, MyResponsesController],
  providers: [ResponsesService],
})
export class ResponsesModule {}
