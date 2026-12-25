import { Authenticate, CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { etag, parseIfMatch } from '../forms/etag.js';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type CreateExport,
  createExportSchema,
  exportIdSchema,
  type ListResponses,
  listResponsesSchema,
  type NonSubmitters,
  nonSubmittersSchema,
  responseIdSchema,
  type ResultVisibility,
  resultVisibilitySchema,
} from './results.schema.js';
import { ExportsService } from './exports.service.js';
import { ResultsService } from './results.service.js';

@Controller('forms/:formId')
export class ResultsController {
  constructor(
    private readonly results: ResultsService,
    private readonly exports: ExportsService,
  ) {}

  @Get('responses')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: listResponsesSchema }) query: ListResponses,
  ) {
    return this.results.list(user, formId, query);
  }

  @Get('responses/:responseId')
  detail(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('responseId', { schema: responseIdSchema }) responseId: string,
  ) {
    return this.results.detail(user, formId, responseId);
  }

  @Get('statistics')
  statistics(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.results.statistics(user, formId);
  }

  @Get('submission-status')
  submissionStatus(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.results.submissionStatus(user, formId);
  }

  @Get('non-submitters')
  nonSubmitters(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: nonSubmittersSchema }) query: NonSubmitters,
  ) {
    return this.results.nonSubmitters(user, formId, query);
  }

  @Patch('result-visibility')
  async setVisibility(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: resultVisibilitySchema }) body: ResultVisibility,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { result, revision } = await this.results.setVisibility(
      user,
      formId,
      parseIfMatch(ifMatch),
      body,
    );
    res.setHeader('ETag', etag(revision));
    return result;
  }

  // 로그인하지 않아도 열린다. 볼 수 있는지는 서비스가 정한다
  @Authenticate({ optional: true })
  @Get('results/public')
  publicResults(
    @CurrentUser() user: User | null,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.results.publicResults(user, formId);
  }

  @Post('exports')
  @HttpCode(202)
  createExport(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: createExportSchema }) body: CreateExport,
  ) {
    return this.exports.create(user, formId, body);
  }

  @Get('exports/:exportId')
  async exportStatus(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('exportId', { schema: exportIdSchema }) exportId: string,
  ) {
    return {
      ...(await this.exports.status(user, formId, exportId)),
      downloadUrl: `/api/v1/forms/${formId}/exports/${exportId}/file`,
    };
  }

  // 파일은 { data, meta }로 감싸지 않고 그대로 보낸다
  @Get('exports/:exportId/file')
  async exportFile(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('exportId', { schema: exportIdSchema }) exportId: string,
    @Res() res: Response,
  ) {
    const { filename, body } = await this.exports.file(user, formId, exportId);
    res.setHeader('Cache-Control', 'no-store');
    res.attachment(filename).send(body);
  }
}
