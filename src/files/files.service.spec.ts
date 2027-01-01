import { HttpException } from '@nestjs/common';
import { serveFile, type StorageDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { openForm } from '../publishing/open-form.js';
import type { User } from '../users/user.entity.js';
import {
  MAX_FORM_BYTES,
  MAX_TOTAL_BYTES,
  MIN_UPLOADER_BYTES,
} from './files.rules.js';
import { FilesService } from './files.service.js';

vi.mock('@nestjs/storage', async (original) => ({
  ...(await original<typeof import('@nestjs/storage')>()),
  serveFile: vi.fn(),
}));
vi.mock('../publishing/open-form.js', () => ({ openForm: vi.fn() }));

const user = { id: 1 } as User;
const upload = { originalname: 'a.pdf', size: 10, path: 'unused' };

function setup(stored?: object) {
  vi.mocked(openForm)
    .mockReset()
    .mockResolvedValue({
      content: {
        questions: [{ id: 3, type: 'FILE', validation: { maxFiles: 2 } }],
      },
    } as never);
  const tx = {
    findOne: vi.fn().mockResolvedValue({ id: 7 }),
    findOneBy: vi.fn().mockResolvedValue(null),
    existsBy: vi.fn().mockResolvedValue(false),
    find: vi.fn().mockResolvedValue([]),
    sum: vi.fn().mockResolvedValue(0),
    insert: vi.fn(),
    delete: vi.fn().mockResolvedValue({ affected: 0 }),
  };
  const disk = { put: vi.fn(), delete: vi.fn() };
  const access = {
    require: vi.fn().mockRejectedValue(new HttpException('', 403)),
  };
  const service = new FilesService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      getRepository: () => ({ findOne: vi.fn().mockResolvedValue(stored) }),
    } as unknown as DataSource,
    disk as unknown as StorageDisk,
    access as unknown as FormAccess,
  );
  const download = () =>
    service.download(
      user,
      'f',
      {} as Request,
      {
        removeHeader: vi.fn(),
      } as unknown as Response,
    );
  return { service, tx, disk, access, download };
}

describe('FilesService', () => {
  it('잠근 뒤에 회수된 권한이면 표지를 저장하지 않는다', async () => {
    const tx = {
      findOne: vi.fn().mockResolvedValue({ id: 7 }),
      insert: vi.fn(),
    };
    const disk = { put: vi.fn() };
    const service = new FilesService(
      {
        transaction: (fn: (t: unknown) => unknown) => fn(tx),
      } as unknown as DataSource,
      disk as unknown as StorageDisk,
      {
        require: vi.fn(),
        requireIn: vi.fn().mockRejectedValue(new Error('회수됨')),
      } as unknown as FormAccess,
    );
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const path = join(tmpdir(), `files-spec-${randomUUID()}.png`);
    writeFileSync(path, png);
    await expect(
      service.uploadCover({ id: 1 } as User, 7, {
        originalname: 'a.png',
        size: png.length,
        path,
      }),
    ).rejects.toThrow('회수됨');
    rmSync(path);
    expect(tx.insert).not.toHaveBeenCalled();
    expect(disk.put).not.toHaveBeenCalled();
  });

  it.each([
    ['폼 합계', MAX_FORM_BYTES, 0, 0],
    ['전체 합계', 0, MAX_TOTAL_BYTES, 0],
    ['한 사람 합계', 0, 0, MIN_UPLOADER_BYTES],
  ])('%s 용량을 넘으면 413', async (_, form, total, mine) => {
    const { service, tx, disk } = setup();
    tx.sum
      .mockResolvedValueOnce(form)
      .mockResolvedValueOnce(total)
      .mockResolvedValueOnce(mine);
    await expect(
      service.uploadResponseFile(user, 7, 3, upload),
    ).rejects.toMatchObject({ status: 413 });
    expect(tx.insert).not.toHaveBeenCalled();
    expect(disk.put).not.toHaveBeenCalled();
  });

  it('개수를 채웠거나 고칠 수 없는 응답을 냈으면 올리지 않는다', async () => {
    const full = setup();
    full.tx.find.mockResolvedValue([{ id: 'x' }, { id: 'y' }]);
    await expect(
      full.service.uploadResponseFile(user, 7, 3, upload),
    ).rejects.toMatchObject({ response: { code: 'FILE_LIMIT_EXCEEDED' } });

    const submitted = setup();
    submitted.tx.existsBy.mockResolvedValue(true);
    await expect(
      submitted.service.uploadResponseFile(user, 7, 3, upload),
    ).rejects.toMatchObject({ response: { code: 'ALREADY_SUBMITTED' } });
    expect(submitted.tx.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['제출 전', null],
    ['제출 후', 'r'],
  ])('%s 남의 파일은 권한이 없으면 404', async (_, responseId) => {
    const { download } = setup({
      form: { id: 7 },
      questionId: 3,
      uploaderId: 2,
      responseId,
    });
    await expect(download()).rejects.toMatchObject({ status: 404 });
    expect(serveFile).not.toHaveBeenCalled();
  });

  it('익명 폼의 관리자에게는 파일 이름을 가린다', async () => {
    const { download, access } = setup({
      form: { id: 7, anonymity: 'ANONYMOUS_TO_CREATOR' },
      questionId: 3,
      uploaderId: 2,
      responseId: 'r',
      name: '1101 홍길동.pdf',
    });
    access.require.mockResolvedValue('OWNER');
    await download();
    expect(serveFile).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        filename: 'file.pdf',
        disposition: 'attachment',
      }),
    );
  });

  it('지운 행이 없으면 저장소도 지우지 않고 404', async () => {
    const { service, tx, disk } = setup();
    tx.findOneBy.mockResolvedValue({ formId: 7, questionId: 3 });
    await expect(service.removeOwn(user, 'f')).rejects.toMatchObject({
      status: 404,
    });
    expect(tx.delete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ uploaderId: 1, id: 'f' }),
    );
    expect(disk.delete).not.toHaveBeenCalled();
  });
});
