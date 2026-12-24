import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { formIdSchema } from '../forms/forms.schema.js';
import { questionIdSchema } from '../questions/questions.schema.js';
import type { User } from '../users/user.entity.js';
import { MAX_FILE_BYTES } from './files.rules.js';
import { FilesService, type Upload } from './files.service.js';

const fileIdSchema = z.uuid();
const respondFileSchema = z.strictObject({ questionId: questionIdSchema });

// 메모리에 받아 권한을 확인한 뒤에 저장한다. defParamCharset이 없으면 한글 파일 이름이 깨진다
const single = FileInterceptor('file', {
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 2 },
  defParamCharset: 'utf8',
});

@Controller()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('forms/:formId/cover')
  @UseInterceptors(single)
  uploadCover(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.files.uploadCover(user, formId, file);
  }

  @Post('forms/:formId/respond/files')
  @UseInterceptors(single)
  uploadResponseFile(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @UploadedFile() file: Upload | undefined,
    @Body({ schema: respondFileSchema })
    { questionId }: z.infer<typeof respondFileSchema>,
  ) {
    return this.files.uploadResponseFile(user, formId, questionId, file);
  }

  @Get('files/:fileId')
  download(
    @CurrentUser() user: User,
    @Param('fileId', { schema: fileIdSchema }) fileId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.files.download(user, fileId, req, res);
  }

  @Delete('files/:fileId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: User,
    @Param('fileId', { schema: fileIdSchema }) fileId: string,
  ) {
    return this.files.removeOwn(user, fileId);
  }
}
