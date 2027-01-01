import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  type CallHandler,
  Controller,
  Delete,
  type ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  type NestInterceptor,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { rmSync } from 'node:fs';
import { finalize } from 'rxjs';
import { z } from 'zod';
import { formIdSchema } from '../forms/forms.schema.js';
import { rateLimited } from '../http/rate-limited.js';
import { questionIdSchema } from '../questions/questions.schema.js';
import type { User } from '../users/user.entity.js';
import {
  MAX_CONCURRENT_UPLOADS,
  MAX_FILE_BYTES,
  MAX_USER_UPLOADS,
} from './files.rules.js';
import { FilesService, UPLOAD_TMP_DIR, type Upload } from './files.service.js';

const fileIdSchema = z.uuid();
const respondFileSchema = z.strictObject({ questionId: questionIdSchema });

// 동시 업로드가 몰려도 메모리가 늘지 않게 임시 파일로 받는다. defParamCharset이 없으면 한글 파일 이름이 깨진다
const single = FileInterceptor('file', {
  dest: UPLOAD_TMP_DIR,
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 2 },
  defParamCharset: 'utf8',
});

// 파일을 받기 전에 거절해야 임시 디스크가 (동시 업로드 수 × 파일 크기)로 묶인다. 서버가 하나라 메모리에 센다
@Injectable()
class LimitUploads implements NestInterceptor {
  private total = 0;
  private readonly byUser = new Map<number, number>();

  intercept(context: ExecutionContext, next: CallHandler) {
    const { user } = context.switchToHttp().getRequest<{ user: User }>();
    const mine = this.byUser.get(user.id) ?? 0;
    if (mine >= MAX_USER_UPLOADS || this.total >= MAX_CONCURRENT_UPLOADS) {
      throw rateLimited(
        '지금 올리는 파일이 많습니다. 잠시 뒤 다시 시도해 주세요',
        '5',
      );
    }
    this.total++;
    this.byUser.set(user.id, mine + 1);
    return next.handle().pipe(
      finalize(() => {
        this.total--;
        const left = this.byUser.get(user.id)! - 1;
        if (left) this.byUser.set(user.id, left);
        else this.byUser.delete(user.id);
      }),
    );
  }
}

// 성공·실패와 상관없이 요청이 끝나면 임시 파일을 지운다
@Injectable()
class RemoveTempFile implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const { file } = context.switchToHttp().getRequest<{ file?: Upload }>();
    return next.handle().pipe(
      finalize(() => {
        if (file) rmSync(file.path, { force: true });
      }),
    );
  }
}

@Controller()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('forms/:formId/cover')
  @UseInterceptors(LimitUploads, single, RemoveTempFile)
  uploadCover(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.files.uploadCover(user, formId, file);
  }

  @Post('forms/:formId/respond/files')
  @UseInterceptors(LimitUploads, single, RemoveTempFile)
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
