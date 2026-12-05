import { CurrentUser } from '@nestjs/authentication';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { toProfile } from './profile.js';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

// 응답 자격이 없는 사용자도 사유를 알아야 하므로 로그인만 요구한다
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: User) {
    return toProfile(user);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@CurrentUser() user: User) {
    return toProfile(await this.users.refresh(user));
  }
}
