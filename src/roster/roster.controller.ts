import { CurrentUser } from '@nestjs/authentication';
import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { User } from '../users/user.entity.js';
import { type SearchStudents, searchStudentsSchema } from './roster.schema.js';
import { RosterService } from './roster.service.js';

@Controller()
export class RosterController {
  constructor(private readonly roster: RosterService) {}

  @Get('roster/status')
  status(@CurrentUser() user: User) {
    return this.roster.status(user);
  }

  @Post('admin/roster/sync')
  @HttpCode(202)
  sync(@CurrentUser() user: User) {
    return this.roster.startSync(user);
  }

  @Get('students')
  search(
    @CurrentUser() user: User,
    @Query({ schema: searchStudentsSchema }) query: SearchStudents,
  ) {
    return this.roster.search(user, query);
  }
}
