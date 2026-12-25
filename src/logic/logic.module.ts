import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { LogicController } from './logic.controller.js';
import { LogicService } from './logic.service.js';

@Module({
  imports: [FormsModule],
  controllers: [LogicController],
  providers: [LogicService],
})
export class LogicModule {}
