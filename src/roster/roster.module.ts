import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RosterStudent } from './roster-student.entity.js';
import { RosterSync } from './roster-sync.entity.js';
import { RosterController } from './roster.controller.js';
import { RosterService } from './roster.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([RosterStudent, RosterSync])],
  controllers: [RosterController],
  providers: [RosterService],
})
export class RosterModule {}
