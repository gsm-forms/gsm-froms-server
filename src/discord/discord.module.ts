import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OidcState } from '../auth/oidc-state.entity.js';
import { DiscordLink } from './discord-link.entity.js';
import { DiscordController } from './discord.controller.js';
import { DiscordService } from './discord.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([DiscordLink, OidcState])],
  controllers: [DiscordController],
  providers: [DiscordService],
  exports: [DiscordService],
})
export class DiscordModule {}
