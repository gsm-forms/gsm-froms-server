import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { etag, parseIfMatch } from '../forms/etag.js';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type Audience,
  audiencePreviewSchema,
  audienceSchema,
  type ChangeStatus,
  changeStatusSchema,
  type Settings,
  settingsSchema,
  versionSchema,
} from './publishing.schema.js';
import { PublishingService } from './publishing.service.js';

@Controller('forms/:formId')
export class PublishingController {
  constructor(private readonly publishing: PublishingService) {}

  @Patch('status')
  changeStatus(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: changeStatusSchema }) body: ChangeStatus,
  ) {
    return this.publishing.changeStatus(user, formId, body);
  }

  @Patch('settings')
  async updateSettings(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: settingsSchema }) body: Settings,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { settings, revision } = await this.publishing.updateSettings(
      user,
      formId,
      parseIfMatch(ifMatch),
      body,
    );
    res.setHeader('ETag', etag(revision));
    return settings;
  }

  @Put('audience')
  setAudience(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: audienceSchema }) body: Audience,
  ) {
    return this.publishing.setAudience(user, formId, body);
  }

  @Get('audience')
  audience(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.publishing.audience(user, formId);
  }

  @Get('audience/preview')
  previewAudience(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: audiencePreviewSchema }) query: Audience,
  ) {
    return this.publishing.previewAudience(user, formId, query);
  }

  @Get('share')
  share(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.publishing.share(user, formId);
  }

  @Get('versions')
  versions(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.publishing.versions(user, formId);
  }

  @Get('versions/:version')
  version(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('version', { schema: versionSchema }) version: number,
  ) {
    return this.publishing.version(user, formId, version);
  }
}
