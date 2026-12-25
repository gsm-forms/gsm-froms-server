import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { User } from '../users/user.entity.js';
import { etag, parseIfMatch } from './etag.js';
import {
  formIdSchema,
  listFormsSchema,
  type ListForms,
  listListedSchema,
  type ListListed,
  updateFormSchema,
  type UpdateForm,
} from './forms.schema.js';
import { FormsService } from './forms.service.js';

@Controller('forms')
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get()
  list(
    @CurrentUser() user: User,
    @Query({ schema: listFormsSchema }) query: ListForms,
  ) {
    return this.forms.list(user, query);
  }

  // :formId보다 먼저 선언해야 "listed"가 id로 해석되지 않는다
  @Get('listed')
  listListed(
    @CurrentUser() user: User,
    @Query({ schema: listListedSchema }) query: ListListed,
  ) {
    return this.forms.listListed(user, query);
  }

  @Get(':formId')
  async detail(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { form, view } = await this.forms.detail(user, formId);
    res.setHeader('ETag', etag(form.revision));
    return view;
  }

  @Patch(':formId')
  async update(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateFormSchema }) body: UpdateForm,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { form, view } = await this.forms.update(
      user,
      formId,
      parseIfMatch(ifMatch),
      body,
    );
    res.setHeader('ETag', etag(form.revision));
    return view;
  }

  @Delete(':formId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.forms.remove(user, formId);
  }
}
