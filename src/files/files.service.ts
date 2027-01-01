import {
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { serveFile, StorageDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import {
  DataSource,
  type EntityManager,
  type FindOptionsWhere,
  In,
  IsNull,
  LessThan,
  Not,
} from 'typeorm';
import { FormAccess } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { openForm } from '../publishing/open-form.js';
import {
  alreadySubmitted,
  editBlockReason,
} from '../responses/responses.rules.js';
import type { User } from '../users/user.entity.js';
import { fileUrl, storageKey } from './file-url.js';
import { StoredFile } from './file.entity.js';
import {
  anonymousName,
  checkResponseFile,
  cleanName,
  DEFAULT_MAX_FILES,
  imageType,
  MAX_FORM_BYTES,
  MAX_TOTAL_BYTES,
  notAllowed,
  tooLarge,
  uploaderLimit,
} from './files.rules.js';
import { lockForm } from '../forms/form-edit.js';

export type Upload = { originalname: string; size: number; path: string };

export const UPLOAD_TMP_DIR = join(tmpdir(), 'gsm-forms-uploads');
// 업로드 하나는 길어야 몇 분이라(서버 요청 제한 5분), 이보다 오래된 임시 파일은 서버가 죽으며 남긴 것이다
const KEEP_TMP_MS = 60 * 60 * 1000;

// 제출하지 않은 응답 파일과 쓰지 않는 표지를 남겨 두는 시간
const KEEP_UNUSED_MS = 24 * 60 * 60 * 1000;

const fileNotFound = () => new NotFoundException('파일을 찾을 수 없습니다');

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly disk: StorageDisk,
    private readonly access: FormAccess,
  ) {}

  async uploadCover(user: User, formId: number, file: Upload | undefined) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    const type =
      file && imageType(await buffer(createReadStream(file.path, { end: 11 })));
    if (!file || !type) {
      throw notAllowed('표지는 JPEG·PNG·GIF·WebP 이미지만 올릴 수 있습니다');
    }
    const { id } = await this.dataSource.transaction(async (tx) => {
      await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      return this.reserve(tx, file, {
        formId,
        questionId: null,
        uploaderId: user.id,
      });
    });
    await this.write(id, file, type);
    return { fileId: id, url: fileUrl(id) };
  }

  /** 지금 응답할 수 있는 사람이 게시 버전의 FILE 질문에 파일을 올린다. 제출해야 응답에 붙는다 */
  async uploadResponseFile(
    user: User,
    formId: number,
    questionId: number,
    file: Upload | undefined,
  ) {
    if (!file) throw notAllowed('file이 필요합니다');
    const { saved, replaced } = await this.dataSource.transaction(
      async (tx) => {
        // 폼 합계 용량을 동시 업로드가 함께 넘지 않게 폼 행을 잠근다
        const form = await lockForm(tx, formId);
        const { content } = await openForm(tx, user, form);
        if (await tx.existsBy(FormSubmission, { formId, userId: user.id })) {
          // 아직 수정할 수 있는 응답이면 바꿀 파일을 올릴 수 있다
          const editable =
            !editBlockReason(form, new Date()) &&
            (await tx.existsBy(FormResponse, {
              formId,
              respondentId: user.id,
            }));
          if (!editable) throw alreadySubmitted();
        }
        const question = content.questions.find((q) => q.id === questionId);
        if (question?.type !== 'FILE') {
          throw notAllowed('파일을 받는 질문이 아닙니다');
        }
        checkResponseFile(
          { name: cleanName(file.originalname), size: file.size },
          question.validation,
        );
        const { maxFiles = DEFAULT_MAX_FILES } = (question.validation ??
          {}) as {
          maxFiles?: number;
        };
        const pending = await tx.find(StoredFile, {
          select: { id: true, name: true, size: true },
          where: {
            formId,
            questionId,
            uploaderId: user.id,
            responseId: IsNull(),
          },
        });
        // 하나만 받는 질문은 새 파일로 바꾼다. 여럿이면 무엇을 뺐는지 몰라서 직접 지우게 한다
        if (maxFiles > 1 && pending.length >= maxFiles) {
          throw new ConflictException({
            code: 'FILE_LIMIT_EXCEEDED',
            message: `파일은 ${maxFiles}개까지 올릴 수 있습니다. 올린 파일을 지운 뒤 다시 시도해 주세요`,
            details: pending.map(({ id, name, size }) => ({
              fileId: id,
              name,
              size,
            })),
          });
        }
        const replaced = maxFiles > 1 ? [] : pending;
        const saved = await this.reserve(
          tx,
          file,
          { formId, questionId, uploaderId: user.id },
          replaced.map(({ id }) => id),
          uploaderLimit(content.questions),
        );
        return { saved, replaced };
      },
    );
    await this.write(saved.id, file, 'application/octet-stream');
    for (const { id } of replaced) await this.tryRemove(id);
    return { fileId: saved.id, name: saved.name, size: saved.size };
  }

  /** 표지는 로그인한 누구나, 응답 파일은 올린 사람과 폼의 OWNER·RESULT_MANAGER만 */
  async download(user: User, id: string, req: Request, res: Response) {
    const file = await this.dataSource
      .getRepository(StoredFile)
      .findOne({ where: { id }, relations: { form: true } });
    if (!file?.form) throw fileNotFound();
    const isCover = file.questionId === null;
    let filename = file.name;
    if (!isCover && file.uploaderId !== user.id) {
      // 제출하지 않은 파일은 폼 관리자에게도 보이지 않는다
      if (!file.responseId) throw fileNotFound();
      // 권한이 없으면 파일이 있는지도 알려주지 않으려고 사유와 상관없이 404
      await this.access
        .require(file.form.id, user, 'OWNER', 'RESULT_MANAGER')
        .catch((error: unknown) => {
          throw error instanceof HttpException ? fileNotFound() : error;
        });
      // 응답을 받은 뒤 익명으로 바꾼 폼도 있어 저장한 이름이 아니라 지금 설정으로 정한다
      if (file.form.anonymity !== 'NAMED') filename = anonymousName(file.name);
    }
    // 응답 파일은 octet-stream으로 저장해 항상 내려받기가 된다
    const body = await serveFile(this.disk, storageKey(id), {
      req,
      res,
      filename,
      disposition: isCover ? 'inline' : 'attachment',
    });
    // 올린 시각은 알려주지 않는다
    if (!isCover) res.removeHeader('Last-Modified');
    return body;
  }

  /** 본인이 올리고 아직 제출하지 않은 응답 파일만 지운다 */
  async removeOwn(user: User, id: string): Promise<void> {
    const removed = await this.remove(id, {
      uploaderId: user.id,
      questionId: Not(IsNull()),
    });
    if (!removed) throw fileNotFound();
  }

  /** 삭제된 폼의 파일, 하루 넘게 제출하지 않은 응답 파일, 어디에도 쓰지 않는 표지를 지운다 */
  @Interval(60 * 60 * 1000)
  async sweep(now = new Date()) {
    const createdAt = LessThan(new Date(now.getTime() - KEEP_UNUSED_MS));
    const stale = await this.dataSource.getRepository(StoredFile).find({
      select: { id: true },
      where: [{ formId: IsNull() }, { responseId: IsNull(), createdAt }],
    });
    for (const { id } of stale) await this.tryRemove(id);
    for (const name of await readdir(UPLOAD_TMP_DIR)) {
      const path = join(UPLOAD_TMP_DIR, name);
      // 그사이 요청이 끝나 지워졌을 수 있다
      const stats = statSync(path, { throwIfNoEntry: false });
      if (stats && now.getTime() - stats.mtimeMs > KEEP_TMP_MS) {
        await rm(path, { force: true });
      }
    }
  }

  private async coverInUse(tx: EntityManager, { id, formId }: StoredFile) {
    // 표지 연결(FormsService.update)·게시와 같은 폼 잠금이라 확인하고 지우는 사이에 연결되지 않는다
    const form = await tx.findOne(Form, {
      where: { id: formId! },
      lock: { mode: 'pessimistic_write' },
    });
    if (form?.coverFileId === id) return true;
    const versions = await tx.findBy(FormVersion, { formId: formId! });
    return versions.some((v) => v.content.cover?.fileId === id);
  }

  /**
   * 폼 행을 잠근 트랜잭션 안에서 용량을 확인하고 행부터 만든다.
   * 커밋한 뒤 write로 저장하므로, 중간에 실패해도 행이 남아 정리 작업이 지울 수 있다
   */
  private async reserve(
    tx: EntityManager,
    file: Upload,
    owner: Pick<StoredFile, 'formId' | 'questionId' | 'uploaderId'>,
    replacedIds: string[] = [],
    // 표지는 1인 한도를 보지 않는다
    limit = 0,
  ) {
    const used = await tx.sum(StoredFile, 'size', { formId: owner.formId! });
    if (Number(used) + file.size > MAX_FORM_BYTES) {
      throw tooLarge('이 폼에 올릴 수 있는 파일 용량을 넘었습니다');
    }
    // shortcut: 잠금이 폼 단위라 서로 다른 폼의 동시 업로드는 몇 개만큼 넘을 수 있다. 여유가 줄면 전역 잠금
    const total = await tx.sum(StoredFile, 'size');
    if (Number(total) + file.size > MAX_TOTAL_BYTES) {
      throw tooLarge('서버 저장 공간이 부족해 파일을 올릴 수 없습니다');
    }
    if (owner.questionId !== null) {
      const mine = await tx.sum(StoredFile, 'size', {
        formId: owner.formId!,
        uploaderId: owner.uploaderId!,
        questionId: Not(IsNull()),
        // 제출한 파일까지 세면 교체한 이전 파일이나 지금 파일 때문에 다음 교체가 막힌다
        responseId: IsNull(),
        // 곧 지워질 파일은 세지 않는다
        id: Not(In(replacedIds)),
      });
      if (Number(mine) + file.size > limit) {
        throw tooLarge(
          `제출하기 전에 올릴 수 있는 파일은 모두 합쳐 ${limit / 1024 / 1024}MB까지입니다`,
        );
      }
    }
    const saved = {
      ...owner,
      id: randomUUID(),
      name: cleanName(file.originalname),
      size: file.size,
      createdAt: new Date(),
    };
    await tx.insert(StoredFile, saved);
    return saved;
  }

  private async write(id: string, file: Upload, contentType: string) {
    const body = createReadStream(file.path);
    // put이 읽기 전에 열기가 실패하면 받는 곳이 없어 서버가 죽는다. 에러는 put이 읽을 때 다시 던져진다
    body.on('error', () => {});
    try {
      await this.disk.put(storageKey(id), body, { contentType });
    } catch (error) {
      await this.tryRemove(id);
      throw error;
    } finally {
      // put이 읽기 전에 실패하면 열린 채로 남는다
      body.destroy();
    }
  }

  /** 제출하지 않았고 쓰지 않는 파일을 지운다. 저장소 삭제가 실패하면 행도 남아 다음 정리 때 다시 지운다 */
  private remove(
    id: string,
    where: FindOptionsWhere<StoredFile> = {},
  ): Promise<boolean> {
    return this.dataSource.transaction(async (tx) => {
      const file = await tx.findOneBy(StoredFile, { id });
      if (!file) return false;
      if (file.formId && file.questionId === null) {
        if (await this.coverInUse(tx, file)) return false;
      }
      const { affected } = await tx.delete(StoredFile, {
        ...where,
        id,
        responseId: IsNull(),
      });
      if (!affected) return false;
      await this.disk.delete(storageKey(id));
      return true;
    });
  }

  private async tryRemove(id: string): Promise<void> {
    try {
      await this.remove(id);
    } catch (error) {
      this.logger.error(error);
    }
  }
}
