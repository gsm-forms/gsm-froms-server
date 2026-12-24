import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import { type Submit, submitSchema } from '../responses/responses.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type Duplicate,
  duplicateSchema,
  type FromTemplate,
  fromTemplateSchema,
  type SaveTemplate,
  saveTemplateSchema,
  templateIdSchema,
} from './templates.schema.js';
import { TemplatesService } from './templates.service.js';

@Controller()
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get('templates')
  list(@CurrentUser() user: User) {
    return this.templates.list(user);
  }

  @Post('templates/:templateId/forms')
  createForm(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) templateId: number,
    @Body({ schema: fromTemplateSchema }) body: FromTemplate,
  ) {
    return this.templates.createForm(user, templateId, body);
  }

  @Post('forms/:formId/template')
  save(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: saveTemplateSchema }) body: SaveTemplate,
  ) {
    return this.templates.save(user, formId, body);
  }

  @Post('forms/:formId/duplicate')
  duplicate(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: duplicateSchema }) body: Duplicate,
  ) {
    return this.templates.duplicate(user, formId, body);
  }

  @Post('forms/:formId/preview')
  @HttpCode(200)
  preview(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.templates.preview(user, formId);
  }

  @Post('forms/:formId/preview/responses')
  testSubmit(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: submitSchema }) body: Submit,
  ) {
    return this.templates.testSubmit(user, formId, body);
  }
}
