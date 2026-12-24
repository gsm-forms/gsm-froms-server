import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataGsmToken } from '../auth/datagsm-token.entity.js';
import { DiscordModule } from '../discord/discord.module.js';
import { User } from './user.entity.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([User, DataGsmToken]), DiscordModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
