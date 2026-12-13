import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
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
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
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
} from './questions.schema.js';
import { QuestionsService } from './questions.service.js';

type Edited<T> = Promise<{ result: T; revision: number }>;

@Controller('forms/:formId')
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Post('sections')
  async createSection(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: createSectionSchema }) body: CreateSection,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.questions.createSection(user, formId, body));
  }

  @Patch('sections/:sectionId')
  async updateSection(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('sectionId', { schema: sectionIdSchema }) sectionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateSectionSchema }) body: UpdateSection,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.questions.updateSection(
        user,
        formId,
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
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('sectionId', { schema: sectionIdSchema }) sectionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.questions.deleteSection(
        user,
        formId,
        sectionId,
        parseIfMatch(ifMatch),
      ),
    );
  }

  @Post('questions')
  async createQuestion(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: createQuestionSchema }) body: CreateQuestion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(res, this.questions.createQuestion(user, formId, body));
  }

  // :questionId보다 먼저 선언해야 "order"가 id로 해석되지 않는다
  @Put('questions/order')
  @HttpCode(204)
  async reorder(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: reorderQuestionsSchema }) body: ReorderQuestions,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.questions.reorderQuestions(
        user,
        formId,
        parseIfMatch(ifMatch),
        body,
      ),
    );
  }

  @Patch('questions/:questionId')
  async updateQuestion(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: updateQuestionSchema }) body: UpdateQuestion,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.questions.updateQuestion(
        user,
        formId,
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
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.reply(
      res,
      this.questions.deleteQuestion(
        user,
        formId,
        questionId,
        parseIfMatch(ifMatch),
      ),
    );
  }

  @Post('questions/:questionId/duplicate')
  async duplicate(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('questionId', { schema: questionIdSchema }) questionId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.reply(
      res,
      this.questions.duplicateQuestion(user, formId, questionId),
    );
  }

  /** 폼이 바뀌었으니 새 ETag를 내려준다 */
  private async reply<T>(res: Response, edited: Edited<T>) {
    const { result, revision } = await edited;
    res.setHeader('ETag', etag(revision));
    return result;
  }
}
