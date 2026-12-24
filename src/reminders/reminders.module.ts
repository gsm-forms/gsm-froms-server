import { Module } from '@nestjs/common';
import { DiscordModule } from '../discord/discord.module.js';
import { FormsModule } from '../forms/forms.module.js';
import { ReminderSender } from './reminder-sender.service.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [FormsModule, DiscordModule],
  controllers: [RemindersController],
  providers: [RemindersService, ReminderSender],
})
export class RemindersModule {}
