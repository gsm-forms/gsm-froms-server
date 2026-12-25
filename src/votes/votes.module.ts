import { Module } from '@nestjs/common';
import { FormsModule } from '../forms/forms.module.js';
import { VotesController } from './votes.controller.js';
import { VotesService } from './votes.service.js';

@Module({
  imports: [FormsModule],
  controllers: [VotesController],
  providers: [VotesService],
})
export class VotesModule {}
