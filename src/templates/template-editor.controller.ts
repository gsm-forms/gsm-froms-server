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
  Post,
  Put,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { etag, parseIfMatch } from '../forms/etag.js';
import { type SaveLogic, saveLogicSchema } from '../logic/logic.schema.js';
import {
  createQuestionSchema,
  createSectionSchema,
  questionIdSchema,
  reorderQuestionsSchema,
  sectionIdSchema,
  updateQuestionSchema,
  updateSectionSchema,
  type CreateQuestion,
  type CreateSection,
  type ReorderQuestions,
  type UpdateQuestion,
  type UpdateSection,
} from '../questions/questions.schema.js';
import type { User } from '../users/user.entity.js';
import { TemplateEditorService } from './template-editor.service.js';
import {
  templateIdSchema,
  type UpdateTemplate,
  updateTemplateSchema,
} from './templates.schema.js';

// 경로·본문·ETag는 폼 편집 API(forms/:formId/…)와 같다
@Controller('templates/:templateId')
export class TemplateEditorController {
  constructor(private readonly editor: TemplateEditorService) {}

  @Get()
  detail(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.editor.detail(user, id));
  }

  @Patch()
  update(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateTemplateSchema }) body: UpdateTemplate,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.editor.update(user, id, parseIfMatch(ifMatch), body),
    );
  }

  @Delete()
  @HttpCode(204)
  remove(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
  ) {
    return this.editor.remove(user, id);
  }

  @Post('sections')
  createSection(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Body({ schema: createSectionSchema }) body: CreateSection,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.editor.createSection(user, id, body));
  }

  @Patch('sections/:sectionId')
  updateSection(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Param('sectionId', { schema: sectionIdSchema }) sectionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateSectionSchema }) body: UpdateSection,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.editor.updateSection(
        user,
        id,
        sectionId,
        parseIfMatch(ifMatch),
        body,
      ),
    );
  }

  @Delete('sections/:sectionId')
  @HttpCode(204)
  async deleteSection(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Param('sectionId', { schema: sectionIdSchema }) sectionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.editor.deleteSection(user, id, sectionId, parseIfMatch(ifMatch)),
    );
  }

  @Post('questions')
  createQuestion(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Body({ schema: createQuestionSchema }) body: CreateQuestion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.editor.createQuestion(user, id, body));
  }

  // :questionId보다 먼저 선언해야 "order"가 id로 해석되지 않는다
  @Put('questions/order')
  @HttpCode(204)
  async reorder(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: reorderQuestionsSchema }) body: ReorderQuestions,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.editor.reorderQuestions(user, id, parseIfMatch(ifMatch), body),
    );
  }

  @Patch('questions/:questionId')
  updateQuestion(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateQuestionSchema }) body: UpdateQuestion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.editor.updateQuestion(
        user,
        id,
        questionId,
        parseIfMatch(ifMatch),
        body,
      ),
    );
  }

  @Delete('questions/:questionId')
  @HttpCode(204)
  async deleteQuestion(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.editor.deleteQuestion(user, id, questionId, parseIfMatch(ifMatch)),
    );
  }

  @Post('questions/:questionId/duplicate')
  duplicate(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.editor.duplicateQuestion(user, id, questionId));
  }

  @Put('logic')
  @HttpCode(204)
  async saveLogic(
    @CurrentUser() user: User,
    @Param('templateId', { schema: templateIdSchema }) id: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: saveLogicSchema }) body: SaveLogic,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.editor.saveLogic(user, id, parseIfMatch(ifMatch), body),
    );
  }

  private async reply<T>(
    res: Response,
    edited: Promise<{ result: T; revision: number }>,
  ) {
    const { result, revision } = await edited;
    res.setHeader('ETag', etag(revision));
    return result;
  }
}
