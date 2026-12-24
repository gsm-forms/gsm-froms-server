import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ApplicationsModule } from './applications/applications.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CapacityModule } from './capacity/capacity.module.js';
import { CollaboratorsModule } from './collaborators/collaborators.module.js';
import { DatabaseModule } from './config/database.module.js';
import { envSchema } from './config/env.schema.js';
import { DiscordModule } from './discord/discord.module.js';
import { FilesModule } from './files/files.module.js';
import { FormsModule } from './forms/forms.module.js';
import { LogicModule } from './logic/logic.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PublishingModule } from './publishing/publishing.module.js';
import { RemindersModule } from './reminders/reminders.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { ResponsesModule } from './responses/responses.module.js';
import { ResultsModule } from './results/results.module.js';
import { RosterModule } from './roster/roster.module.js';
import { SlotsModule } from './slots/slots.module.js';
import { TemplatesModule } from './templates/templates.module.js';
import { QuestionsModule } from './questions/questions.module.js';
import { ApiExceptionFilter } from './http/api-exception.filter.js';
import { ApiResponseInterceptor } from './http/api-response.interceptor.js';
import { createValidationPipe } from './http/validation.pipe.js';
import { DatabaseLocksModule } from './locks/database-locks.module.js';
import { UsersModule } from './users/users.module.js';
import { VotesModule } from './votes/votes.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    DatabaseLocksModule,
    AuthModule,
    UsersModule,
    DiscordModule,
    NotificationsModule,
    FormsModule,
    QuestionsModule,
    LogicModule,
    RosterModule,
    PublishingModule,
    ResponsesModule,
    ResultsModule,
    ApplicationsModule,
    CollaboratorsModule,
    ReportsModule,
    TemplatesModule,
    FilesModule,
    CapacityModule,
    SlotsModule,
    VotesModule,
    RemindersModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ApiResponseInterceptor },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class AppModule {}
