import { CurrentUser } from '@nestjs/authentication';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { DiscordService } from '../discord/discord.service.js';
import { toProfile } from './profile.js';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

// 응답 자격이 없는 사용자도 사유를 알아야 하므로 로그인만 요구한다
@Controller('users/me')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly discord: DiscordService,
  ) {}

  @Get()
  me(@CurrentUser() user: User) {
    return this.profile(user);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@CurrentUser() user: User) {
    return this.profile(await this.users.refresh(user));
  }

  private async profile(user: User) {
    return toProfile(user, await this.discord.isLinked(user.id));
  }
}
