import { Module } from '@nestjs/common';
import { QuestionsModule } from '../questions/questions.module.js';
import { LogicController } from './logic.controller.js';
import { LogicService } from './logic.service.js';

@Module({
  imports: [QuestionsModule],
  controllers: [LogicController],
  providers: [LogicService],
})
export class LogicModule {}
