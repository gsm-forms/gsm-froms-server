import { INestApplication } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { StoredFile } from './../src/files/file.entity.js';
import { MAX_USER_UPLOADS } from './../src/files/files.rules.js';
import { FilesService, UPLOAD_TMP_DIR } from './../src/files/files.service.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

// 0번은 폼 작성자, 1번은 응답자, 2번은 공동작업자
const DATAGSM_IDS = ['987654361', '987654362', '987654363'];
const PNG = Buffer.from('\x89PNG\r\n\x1A\nfake', 'latin1');

describe('Files (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const sids: string[] = [];
  const formIds: number[] = [];

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
    await db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });
    for (const [i, datagsmId] of DATAGSM_IDS.entries()) {
      const { id } = await db.getRepository(User).save({
        datagsmId,
        email: `files-e2e${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: `파일학생${i}`,
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 1201 + i,
        grade: 1,
        classNum: 2,
        syncedAt: new Date(),
      });
      const sid = randomBytes(32).toString('base64url');
      sids.push(sid);
      await db.getRepository(Session).insert({
        tokenHash: createHash('sha256').update(sid).digest('base64url'),
        userId: id,
        expiresAt: new Date(Date.now() + 60_000),
      });
    }
  });

  // 거절·실패한 업로드도 임시 파일을 남기지 않는다
  afterEach(() => expect(readdirSync(UPLOAD_TMP_DIR)).toEqual([]));

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await app.get(FilesService).sweep();
    await db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });
    await app.close();
  });

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    sid = sids[0],
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  const createForm = async () => {
    const res = await call('post', '/forms')
      .send({ title: '파일 폼' })
      .expect(201);
    formIds.push(res.body.data.id);
    return res.body.data.id as number;
  };

  it('표지를 올려 폼에 연결하고, 이미지가 아니면 거절한다', async () => {
    const formId = await createForm();
    const bad = await call('post', `/forms/${formId}/cover`)
      .attach('file', Buffer.from('<svg/>'), 'a.png')
      .expect(400);
    expect(bad.body.error.code).toBe('FILE_NOT_ALLOWED');
    await call('post', `/forms/${formId}/cover`, sids[1])
      .attach('file', PNG, 'a.png')
      .expect(404);

    const { fileId, url } = (
      await call('post', `/forms/${formId}/cover`)
        .attach('file', PNG, 'a.png')
        .expect(201)
    ).body.data;
    const detail = await call('get', `/forms/${formId}`).expect(200);
    await call('patch', `/forms/${formId}`)
      .set('If-Match', detail.headers.etag)
      .send({ coverFileId: randomUUID() })
      .expect(400);
    const patched = await call('patch', `/forms/${formId}`)
      .set('If-Match', detail.headers.etag)
      .send({ coverFileId: fileId })
      .expect(200);
    expect(patched.body.data.cover).toEqual({ fileId, url });
    const image = await call('get', `/files/${fileId}`, sids[1]).expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['content-disposition']).toMatch(/^inline/);
  });

  const publishFileForm = async (settings?: object, validation?: object) => {
    const formId = await createForm();
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    const { id: questionId } = (
      await call('post', `/forms/${formId}/questions`)
        .send({
          sectionId,
          type: 'FILE',
          title: '과제',
          required: true,
          validation,
          order: 0,
        })
        .expect(201)
    ).body.data;
    if (settings) await changeSettings(formId, settings);
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    return {
      formId,
      upload: (name: string, body = Buffer.from('내용')) =>
        call('post', `/forms/${formId}/respond/files`, sids[1])
          .field('questionId', String(questionId))
          .attach('file', body, name),
      submit: (ids: string[], sid = sids[1]) =>
        call('post', `/forms/${formId}/responses`, sid)
          .set('Idempotency-Key', randomUUID())
          .send({ version: 1, answers: [{ questionId, value: ids }] }),
      edit: (ids: string[]) =>
        call('put', `/forms/${formId}/responses/me`, sids[1]).send({
          answers: [{ questionId, value: ids }],
        }),
    };
  };
  const changeSettings = async (formId: number, settings: object) => {
    const detail = await call('get', `/forms/${formId}`).expect(200);
    await call('patch', `/forms/${formId}/settings`)
      .set('If-Match', detail.headers.etag)
      .send(settings)
      .expect(200);
  };

  it('응답 파일은 제출해야 붙고 올린 사람과 관리자만 받는다', async () => {
    const { formId, upload, submit } = await publishFileForm();

    await upload('virus.exe').expect(400);
    const big = await upload('a.pdf', Buffer.alloc(20 * 1024 * 1024 + 1));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('FILE_TOO_LARGE');

    // 하나만 받는 질문은 새 파일로 바뀐다
    const old = (await upload('old.pdf').expect(201)).body.data.fileId;
    const { fileId, name } = (await upload('과제.pdf').expect(201)).body.data;
    expect(name).toBe('과제.pdf');
    await call('get', `/files/${old}`, sids[1]).expect(404);
    await call('get', `/files/${fileId}`).expect(404); // 제출 전에는 OWNER도 못 본다

    await submit([fileId], sids[0]).expect(400); // 남이 올린 파일
    await submit([old]).expect(400);
    await submit([fileId]).expect(201);

    const file = await call('get', `/files/${fileId}`).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^attachment/);
    const { exportId } = (
      await call('post', `/forms/${formId}/exports`)
        .send({ format: 'CSV' })
        .expect(202)
    ).body.data;
    const csv = await call(
      'get',
      `/forms/${formId}/exports/${exportId}/file`,
    ).expect(200);
    expect(csv.text).toContain('"과제.pdf"');
    await upload('late.pdf').expect(409);
    await call('delete', `/files/${fileId}`, sids[1]).expect(404);

    // 제출한 파일은 정리해도 남고, 쓰지 않는 표지는 지워진다
    const unused = (
      await call('post', `/forms/${formId}/cover`)
        .attach('file', PNG, 'b.png')
        .expect(201)
    ).body.data.fileId;
    await app.get(FilesService).sweep(new Date(Date.now() + 2 * 86_400_000));
    const files = db.getRepository(StoredFile);
    expect(await files.existsBy({ id: fileId })).toBe(true);
    expect(await files.existsBy({ id: unused })).toBe(false);
  });

  it('결과 관리자도 졸업·탈퇴하면 응답 파일과 정원을 볼 수 없다', async () => {
    const { formId, upload, submit } = await publishFileForm();
    const { fileId } = (await upload('과제.pdf').expect(201)).body.data;
    await submit([fileId]).expect(201);
    const users = db.getRepository(User);
    const { id: userId } = await users.findOneByOrFail({
      datagsmId: DATAGSM_IDS[2],
    });
    const file = () => call('get', `/files/${fileId}`, sids[2]);
    const capacity = () =>
      call('get', `/forms/${formId}/options/capacity`, sids[2]);

    await file().expect(404); // 멤버가 아니다
    const members = db.getRepository(FormMember);
    await members.insert({ formId, userId, role: 'EDITOR' });
    await file().expect(404);
    await members.update({ formId, userId }, { role: 'RESULT_MANAGER' });
    await file().expect(200);
    await capacity().expect(200);
    await users.update(userId, { studentRole: 'WITHDRAWN' });
    await file().expect(404);
    await capacity().expect(403);
  });

  it('여러 개를 받는 질문은 넘치면 거절하고, 지운 뒤 다시 올린다', async () => {
    const { upload, submit } = await publishFileForm(undefined, {
      maxFiles: 2,
    });
    const id = async (name: string) =>
      (await upload(name).expect(201)).body.data.fileId as string;
    const a = await id('a.pdf');
    const b = await id('b.pdf');
    const full = await upload('c.pdf').expect(409);
    expect(full.body.error.code).toBe('FILE_LIMIT_EXCEEDED');
    expect(
      full.body.error.details.map((f: { fileId: string }) => f.fileId).sort(),
    ).toEqual([a, b].sort());
    await call('delete', `/files/${b}`).expect(404); // 남의 파일
    await call('delete', `/files/${b}`, sids[1]).expect(204);
    await submit([a, await id('c.pdf')]).expect(201);
  });

  it('한 사람이 제출 전에 올리는 파일은 설정만큼, 최대 100MB까지다', async () => {
    const twenty = Buffer.alloc(20 * 1024 * 1024);
    const { upload } = await publishFileForm(undefined, { maxFiles: 10 });
    const { fileId } = (await upload('a.pdf', twenty).expect(201)).body.data;
    for (const name of ['b.pdf', 'c.pdf', 'd.pdf', 'e.pdf']) {
      await upload(name, twenty).expect(201);
    }
    const over = await upload('f.pdf', twenty).expect(413);
    expect(over.body.error.code).toBe('FILE_TOO_LARGE');
    await call('delete', `/files/${fileId}`, sids[1]).expect(204);
    await upload('f.pdf', twenty).expect(201);

    // 하나만 받는 질문에서 바꿔 올릴 때는 이전 파일을 세지 않는다
    const single = await publishFileForm();
    for (const name of ['a.pdf', 'b.pdf', 'c.pdf']) {
      await single.upload(name, twenty).expect(201);
    }
  });

  it('제출한 파일은 1인 한도에 넣지 않아 계속 바꿀 수 있다', async () => {
    const twenty = Buffer.alloc(20 * 1024 * 1024);
    const { upload, submit, edit } = await publishFileForm({ allowEdit: true });
    const id = async (name: string) =>
      (await upload(name, twenty).expect(201)).body.data.fileId as string;
    await submit([await id('a.pdf')]).expect(201);
    for (const name of ['b.pdf', 'c.pdf', 'd.pdf']) {
      await edit([await id(name)]).expect(200);
    }
  });

  it('제출을 수정하면 새 파일이 붙고, 임의의 파일 ID는 거절한다', async () => {
    const { formId, upload, submit, edit } = await publishFileForm({
      allowEdit: true,
    });
    const id = async (name: string) =>
      (await upload(name).expect(201)).body.data.fileId as string;
    const first = await id('a.pdf');
    await submit([first]).expect(201);
    const second = await id('b.pdf');
    await edit([randomUUID()]).expect(400);
    await edit([second]).expect(200);
    await edit([first]).expect(200); // 이미 붙은 파일은 다시 고를 수 있다
    await call('get', `/files/${second}`).expect(200);
    const files = db.getRepository(StoredFile);
    await app.get(FilesService).sweep(new Date(Date.now() + 2 * 86_400_000));
    expect(await files.countBy({ formId })).toBe(2);
  });

  it('익명 폼은 관리자에게 파일 이름을 숨기고, 비연결이면 저장도 하지 않는다', async () => {
    const name = '1202홍길동.pdf';
    const files = db.getRepository(StoredFile);
    const respond = async (settings?: object) => {
      const { formId, upload, submit } = await publishFileForm(settings);
      const { fileId } = (await upload(name).expect(201)).body.data;
      await submit([fileId]).expect(201);
      return { formId, fileId };
    };
    const shown = async (fileId: string) => {
      const res = await call('get', `/files/${fileId}`).expect(200);
      expect(res.headers['last-modified']).toBeUndefined();
      return decodeURIComponent(res.headers['content-disposition']);
    };

    const named = await respond();
    expect(await shown(named.fileId)).toContain(name);
    // 응답을 받은 뒤 익명으로 바꿔도 숨긴다
    await changeSettings(named.formId, { anonymity: 'CREATOR_ANONYMOUS' });
    expect(await shown(named.fileId)).toMatch(/filename="?file\.pdf/);

    const { fileId } = await respond({ anonymity: 'UNLINKED' });
    expect(await shown(fileId)).toMatch(/filename="?file\.pdf/);
    expect(await files.findOneBy({ id: fileId })).toMatchObject({
      name: 'file.pdf',
      uploaderId: null,
    });
  });

  it('한 사람이 동시에 너무 많이 올리면 429, 끝나면 다시 올릴 수 있다', async () => {
    const { upload } = await publishFileForm();
    const disk = app.get(StorageDisk);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const put = disk.put.bind(disk);
    const spy = vi.spyOn(disk, 'put').mockImplementation(async (...args) => {
      await gate;
      return put(...args);
    });
    const held = Array.from({ length: MAX_USER_UPLOADS }, () =>
      upload('a.pdf').then((res) => res.status),
    );
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(MAX_USER_UPLOADS));
    const over = await upload('a.pdf').expect(429);
    expect(over.headers['retry-after']).toBe('5');
    release();
    expect(await Promise.all(held)).toEqual(held.map(() => 201));
    spy.mockRestore();
    await upload('a.pdf').expect(201);
    // 남기면 뒤 테스트의 정리 대상에 섞인다
    await app.get(FilesService).sweep(new Date(Date.now() + 2 * 86_400_000));
  });

  it('거절되거나 끊긴 업로드도 자리를 돌려준다', async () => {
    const { formId, upload } = await publishFileForm();
    for (let i = 0; i <= MAX_USER_UPLOADS; i++) {
      await upload('virus.exe').expect(400);
    }

    // 본문을 보내다 끊는다. 두 번째에도 모두 받아지면 자리가 전부 돌아온 것이다
    const server = app.getHttpServer() as http.Server;
    if (!server.listening) await once(server.listen(0), 'listening');
    const { port } = server.address() as AddressInfo;
    for (let round = 0; round < 2; round++) {
      const partial = Array.from({ length: MAX_USER_UPLOADS }, () => {
        const req = http.request({
          port,
          method: 'POST',
          path: `/api/v1/forms/${formId}/respond/files`,
          headers: {
            Cookie: `__Host-sid=${sids[1]}`,
            'X-CSRF-Token': csrfToken(sids[1]),
            'Content-Type': 'multipart/form-data; boundary=x',
            'Content-Length': 1000,
          },
        });
        req.on('error', () => {});
        req.write(
          '--x\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\na',
        );
        return req;
      });
      await vi.waitFor(() =>
        expect(readdirSync(UPLOAD_TMP_DIR)).toHaveLength(MAX_USER_UPLOADS),
      );
      partial.forEach((req) => req.destroy());
      await vi.waitFor(() => expect(readdirSync(UPLOAD_TMP_DIR)).toEqual([]));
    }
  });

  it('서버가 죽으며 남긴 오래된 임시 파일만 정리한다', async () => {
    const old = join(UPLOAD_TMP_DIR, 'old');
    const fresh = join(UPLOAD_TMP_DIR, 'fresh');
    writeFileSync(old, 'x');
    writeFileSync(fresh, 'x');
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(old, twoHoursAgo, twoHoursAgo);
    await app.get(FilesService).sweep();
    expect(readdirSync(UPLOAD_TMP_DIR)).toEqual(['fresh']);
    rmSync(fresh);
  });

  it('저장소가 실패하면 행을 남기지 않고, 못 지운 파일은 다음에 다시 지운다', async () => {
    const files = db.getRepository(StoredFile);
    const disk = app.get(StorageDisk);
    const { formId, upload } = await publishFileForm();
    const put = vi.spyOn(disk, 'put').mockRejectedValueOnce(new Error('disk'));
    await upload('a.pdf').expect(500);
    put.mockRestore();
    expect(await files.countBy({ formId })).toBe(0);

    const { fileId } = (await upload('a.pdf').expect(201)).body.data;
    const later = new Date(Date.now() + 2 * 86_400_000);
    const del = vi
      .spyOn(disk, 'delete')
      .mockRejectedValueOnce(new Error('disk'));
    await app.get(FilesService).sweep(later);
    del.mockRestore();
    expect(await files.existsBy({ id: fileId })).toBe(true);
    await app.get(FilesService).sweep(later);
    expect(await files.existsBy({ id: fileId })).toBe(false);
  });
});
