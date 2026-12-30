import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { FilesService } from './../src/files/files.service.js';
import { Session } from './../src/auth/session.entity.js';
import {
  FormMember,
  type FormRole,
} from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { FormResponse } from './../src/responses/form-response.entity.js';
import { FormSubmission } from './../src/responses/form-submission.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_IDS = ['987654361', '987654362'];

describe('Templates (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const sids: string[] = [];
  const userIds: number[] = [];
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
    for (const datagsmId of DATAGSM_IDS) {
      const { id } = await db.getRepository(User).save({
        datagsmId,
        email: `templates-${datagsmId}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        // 공동작업자는 재학생이어야 한다
        name: '템플릿학생',
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 3101,
        grade: 3,
        classNum: 1,
        syncedAt: new Date(),
      });
      const sid = randomBytes(32).toString('base64url');
      await db.getRepository(Session).insert({
        tokenHash: createHash('sha256').update(sid).digest('base64url'),
        userId: id,
        expiresAt: new Date(Date.now() + 60_000),
      });
      sids.push(sid);
      userIds.push(id);
    }
  });

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    // 템플릿은 FK cascade로 함께 지워진다
    await db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });
    await app.close();
  });

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    user = 0,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sids[user]}`)
      .set('X-CSRF-Token', csrfToken(sids[user]));

  const detail = async (formId: number) =>
    (await call('get', `/forms/${formId}`).expect(200)).body.data;

  /** 분기 세 종류(SHOW, GO_TO_SECTION, SUBMIT)가 있는 폼 */
  const createForm = async () => {
    const { id } = (
      await call('post', '/forms').send({ title: '원본' }).expect(201)
    ).body.data;
    formIds.push(id);
    const section = async (order: number) =>
      (
        await call('post', `/forms/${id}/sections`)
          .send({ title: `섹션${order}`, order })
          .expect(201)
      ).body.data.id as number;
    const sections = [await section(0), await section(1), await section(2)];
    const question = async (sectionId: number, order: number, body: object) =>
      (
        await call('post', `/forms/${id}/questions`)
          .send({ sectionId, order, title: '질문', ...body })
          .expect(201)
      ).body.data.id as number;
    const choice = await question(sections[0], 0, {
      type: 'SINGLE_CHOICE',
      required: true,
      options: [{ label: '예' }, { label: '아니오' }],
    });
    const text = await question(sections[0], 1, { type: 'SHORT_TEXT' });
    await question(sections[2], 0, { type: 'SHORT_TEXT' });
    const { options } = (await detail(id)).questions[0];
    const { headers } = await call('get', `/forms/${id}`).expect(200);
    const rule = {
      sourceQuestionId: choice,
      operator: 'EQUALS',
      value: options[0].id,
      combine: 'AND',
    };
    await call('put', `/forms/${id}/logic`)
      .set('If-Match', headers.etag)
      .send({
        rules: [
          { ...rule, id: 'show', action: 'SHOW', targetId: text },
          {
            ...rule,
            id: 'jump',
            action: 'GO_TO_SECTION',
            targetId: sections[2],
          },
          { ...rule, id: 'submit', action: 'SUBMIT' },
        ],
      })
      .expect(204);
    return id as number;
  };

  /** id를 섹션·질문 순번으로 바꿔 두 폼의 구조를 비교한다 */
  const shape = async (formId: number) => {
    const { description, settings, sections, questions, logic } =
      await detail(formId);
    const omitId = (x: object) => ({ ...x, id: undefined });
    const s = sections.map((x: { id: number }) => x.id);
    const q = questions.map((x: { id: number }) => x.id);
    return {
      description,
      settings,
      sections: sections.map(omitId),
      questions: questions.map((x: { sectionId: number }) => ({
        ...omitId(x),
        sectionId: s.indexOf(x.sectionId),
      })),
      logic: logic.map(
        (r: {
          action: string;
          sourceQuestionId: number;
          targetId: number;
        }) => ({
          ...r,
          sourceQuestionId: q.indexOf(r.sourceQuestionId),
          targetId: (r.action === 'SHOW' ? q : s).indexOf(r.targetId),
        }),
      ),
    };
  };

  it('복제와 템플릿은 섹션·질문·분기를 새 id로 옮긴다', async () => {
    const source = await createForm();
    const settings = {
      visibility: 'LISTED',
      anonymity: 'UNLINKED',
      resultVisibility: 'AFTER_CLOSE',
      allowEdit: true,
      voteMode: false,
    } as const;
    await db.getRepository(Form).update(source, {
      ...settings,
      description: '설명',
      openAt: new Date(Date.now() + 60_000),
      closeAt: new Date(Date.now() + 120_000),
      editUntil: new Date(Date.now() + 120_000),
    });
    // 기간은 옮기지 않는다
    const original = {
      ...(await shape(source)),
      settings: {
        ...settings,
        openAt: null,
        closeAt: null,
        editUntil: null,
        resultPublishAt: null,
      },
    };

    const copy = (await call('post', `/forms/${source}/duplicate`).expect(201))
      .body.data;
    formIds.push(copy.id);
    expect(copy).toMatchObject({ title: '원본 (사본)', status: 'DRAFT' });
    expect(await shape(copy.id)).toEqual(original);

    const { templateId } = (
      await call('post', `/forms/${source}/template`)
        .send({ name: '내 템플릿' })
        .expect(201)
    ).body.data;
    // 원본을 지워도 템플릿은 남는다
    await db.getRepository(Form).delete(source);
    const list = await call('get', '/templates').expect(200);
    expect(list.body.data).toEqual([
      { id: templateId, name: '내 템플릿', createdAt: expect.any(String) },
    ]);
    const made = (
      await call('post', `/templates/${templateId}/forms`)
        .send({ title: '새 폼' })
        .expect(201)
    ).body.data;
    formIds.push(made.id);
    expect(await shape(made.id)).toEqual(original);

    // POST /forms의 templateId도 같다. 설명은 보냈을 때만 바꾼다
    const viaForms = async (body: object) => {
      const { id } = (
        await call('post', '/forms')
          .send({ title: '새 폼', templateId, ...body })
          .expect(201)
      ).body.data;
      formIds.push(id);
      return id as number;
    };
    expect(await shape(await viaForms({}))).toEqual(original);
    const described = await viaForms({ description: '새 설명' });
    expect((await detail(described)).description).toBe('새 설명');
    await call('post', '/forms', 1)
      .send({ title: '훔친 폼', templateId })
      .expect(404);

    // 남의 템플릿·폼은 보이지 않는다
    expect((await call('get', '/templates', 1).expect(200)).body.data).toEqual(
      [],
    );
    await call('post', `/templates/${templateId}/forms`, 1)
      .send({ title: '훔친 폼' })
      .expect(404);
    await call('post', `/forms/${made.id}/duplicate`, 1).expect(404);
    await call('post', `/forms/${made.id}/preview`, 1).expect(404);
  });

  it('복제·템플릿·미리보기에 표지가 있고 원본을 지워도 남는다', async () => {
    const source = await createForm();
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const cover = (
      await call('post', `/forms/${source}/cover`)
        .attach('file', png, 'cover.png')
        .expect(201)
    ).body.data;
    const { headers } = await call('get', `/forms/${source}`).expect(200);
    await call('patch', `/forms/${source}`)
      .set('If-Match', headers.etag)
      .send({ coverFileId: cover.fileId })
      .expect(200);

    const preview = (await call('post', `/forms/${source}/preview`).expect(200))
      .body.data;
    expect(preview.form.cover).toEqual(cover);

    const copy = (await call('post', `/forms/${source}/duplicate`).expect(201))
      .body.data;
    formIds.push(copy.id);
    const { templateId } = (
      await call('post', `/forms/${source}/template`)
        .send({ name: '표지 템플릿' })
        .expect(201)
    ).body.data;
    await db.getRepository(Form).delete(source);
    await app.get(FilesService).sweep();
    const made = (
      await call('post', `/templates/${templateId}/forms`)
        .send({ title: '새 폼' })
        .expect(201)
    ).body.data;
    formIds.push(made.id);

    for (const id of [copy.id, made.id]) {
      const { fileId, url } = (await detail(id)).cover;
      expect(fileId).not.toBe(cover.fileId);
      const res = await request(app.getHttpServer())
        .get(url)
        .set('Cookie', `__Host-sid=${sids[0]}`)
        .expect(200);
      expect(res.body).toEqual(png);
    }
  });

  it('템플릿을 폼 편집 API처럼 고치고 지운다', async () => {
    const source = await createForm();
    const { templateId } = (
      await call('post', `/forms/${source}/template`)
        .send({ name: '고칠 템플릿' })
        .expect(201)
    ).body.data;
    const base = `/templates/${templateId}`;
    const read = () => call('get', base).expect(200);
    const first = await read();
    expect(first.headers.etag).toBe('"1"');
    const { sections, questions } = first.body.data;
    const [choice, text] = questions;

    // 남의 템플릿은 404, If-Match는 428·409
    await call('get', base, 1).expect(404);
    await call('delete', base, 1).expect(404);
    await call('patch', base).send({ name: 'x' }).expect(428);
    await call('patch', base)
      .set('If-Match', '"9"')
      .send({ name: 'x' })
      .expect(409);
    const renamed = await call('patch', base)
      .set('If-Match', '"1"')
      .send({ name: '새 이름', description: '새 설명' })
      .expect(200);
    expect(renamed.body.data).toMatchObject({
      name: '새 이름',
      description: '새 설명',
    });

    // 섹션·질문 추가, 복제, 수정
    const section = (
      await call('post', `${base}/sections`)
        .send({ title: '맨 앞', order: 0 })
        .expect(201)
    ).body.data.id;
    const added = (
      await call('post', `${base}/questions`)
        .send({
          sectionId: section,
          type: 'SHORT_TEXT',
          title: '추가',
          order: 0,
        })
        .expect(201)
    ).body.data.id;
    const copied = (
      await call('post', `${base}/questions/${added}/duplicate`).expect(201)
    ).body.data.id;
    const match = async () => (await read()).headers.etag;
    await call('patch', `${base}/questions/${copied}`)
      .set('If-Match', await match())
      .send({ title: '고친 사본' })
      .expect(200);

    // 분기가 쓰는 질문은 못 지우고, 앞으로 되돌아가는 순서는 거절한다
    const used = await call('delete', `${base}/questions/${choice.id}`)
      .set('If-Match', await match())
      .expect(409);
    expect(used.body.error.code).toBe('REFERENCED_BY_LOGIC');
    // 분기 조건으로 쓰는 선택지도 못 지운다
    const removed = await call('patch', `${base}/questions/${choice.id}`)
      .set('If-Match', await match())
      .send({ options: [choice.options[1], { label: '새 선택지' }] })
      .expect(409);
    expect(removed.body.error.code).toBe('REFERENCED_BY_LOGIC');
    const back = await call('patch', `${base}/sections/${sections[2].id}`)
      .set('If-Match', await match())
      .send({ order: 0 })
      .expect(400);
    expect(back.body.error.code).toBe('LOGIC_CYCLE');

    await call('put', `${base}/logic`)
      .set('If-Match', await match())
      .send({ rules: [] })
      .expect(204);
    await call('put', `${base}/questions/order`)
      .set('If-Match', await match())
      .send({
        items: (await read()).body.data.questions.map(
          (q: { id: number }, i: number) => ({
            questionId: q.id,
            sectionId: q.id === text.id ? section : sections[0].id,
            order: i,
          }),
        ),
      })
      .expect(204);
    await call('delete', `${base}/questions/${added}`)
      .set('If-Match', await match())
      .expect(204);
    await call('delete', `${base}/sections/${sections[1].id}`)
      .set('If-Match', await match())
      .expect(204);

    // 고친 내용으로 폼이 만들어진다
    const made = (
      await call('post', `${base}/forms`).send({ title: '새 폼' }).expect(201)
    ).body.data;
    formIds.push(made.id);
    const form = await detail(made.id);
    expect(form.description).toBe('새 설명');
    expect(form.sections.map((s: { order: number }) => s.order)).toEqual([
      0, 1, 2,
    ]);
    expect(form.questions.map((q: { title: string }) => q.title)).toEqual(
      (await read()).body.data.questions.map((q: { title: string }) => q.title),
    );
    expect(form.logic).toEqual([]);

    await call('delete', base).expect(204);
    await call('get', base).expect(404);
  });

  it('분기 조건으로 쓰는 선택지는 지우거나 유형을 바꿀 수 없다', async () => {
    const formId = await createForm();
    const { questions, logic } = await detail(formId);
    const [choice] = questions;
    const [used, unused] = choice.options;
    const patch = async (body: object, expected: number) => {
      const { headers } = await call('get', `/forms/${formId}`).expect(200);
      return call('patch', `/forms/${formId}/questions/${choice.id}`)
        .set('If-Match', headers.etag)
        .send(body)
        .expect(expected);
    };
    const res = await patch({ options: [unused, { label: '새것' }] }, 409);
    expect(res.body.error.code).toBe('REFERENCED_BY_LOGIC');
    await patch({ type: 'SHORT_TEXT' }, 409);
    expect((await detail(formId)).questions[0]).toEqual(choice);
    // 이름을 바꾸거나 안 쓰는 선택지를 지우는 것은 된다
    await patch(
      { options: [{ ...used, label: '네' }, { label: '새것' }] },
      200,
    );
    expect((await detail(formId)).logic).toEqual(logic);
  });

  it('테스트 제출은 검증만 하고 저장하지 않는다', async () => {
    const formId = await createForm();
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    const { previewToken, form } = (
      await call('post', `/forms/${formId}/preview`).expect(200)
    ).body.data;
    expect(previewToken).toBeTruthy();
    const statistics = async () =>
      (await call('get', `/forms/${formId}/statistics`).expect(200)).body.data;
    const before = await statistics();
    const [choice] = form.questions;
    const submit = (version: number, value: string) =>
      call('post', `/forms/${formId}/preview/responses`).send({
        version,
        answers: [{ questionId: choice.id, value }],
      });
    // 같은 사람이 동시에 여러 번 해도 된다
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        submit(form.version, choice.options[1].id),
      ),
    );
    for (const res of results) {
      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({ isTest: true });
    }
    const bad = await submit(form.version, '없는 선택지').expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    await submit(form.version + 1, choice.options[1].id).expect(409);
    expect(await db.getRepository(FormResponse).countBy({ formId })).toBe(0);
    expect(await db.getRepository(FormSubmission).countBy({ formId })).toBe(0);
    expect(await statistics()).toEqual(before);
  });

  it('졸업생은 폼을 만들 수 없다', async () => {
    const users = db.getRepository(User);
    await users.update(userIds[1], { studentRole: 'GRADUATE' });
    try {
      await call('post', '/forms', 1).send({ title: '폼' }).expect(403);
      await call('post', '/forms', 1)
        .send({ title: '폼', templateId: 1 })
        .expect(403);
      await call('post', '/templates/1/forms', 1)
        .send({ title: '폼' })
        .expect(403);
    } finally {
      await users.update(userIds[1], { studentRole: 'GENERAL_STUDENT' });
    }
  });

  it('교사는 새 폼·템플릿·복제로 폼을 만들고 학생을 검색할 수 있다', async () => {
    const users = db.getRepository(User);
    const { studentRole, studentNumber, grade, classNum } =
      await users.findOneByOrFail({ id: userIds[1] });
    await users.update(userIds[1], {
      objectType: 'TEACHER',
      studentRole: null,
      studentNumber: null,
      grade: null,
      classNum: null,
    });
    const make = async (path: string, body: object = {}) => {
      const { id } = (await call('post', path, 1).send(body).expect(201)).body
        .data;
      formIds.push(id);
      return id as number;
    };
    try {
      const id = await make('/forms', { title: '교사 폼' });
      await make(`/forms/${id}/duplicate`);
      const { templateId } = (
        await call('post', `/forms/${id}/template`, 1)
          .send({ name: '교사 템플릿' })
          .expect(201)
      ).body.data;
      await make(`/templates/${templateId}/forms`, { title: '템플릿 폼' });
      await call('get', '/students', 1).expect(200);
    } finally {
      await users.update(userIds[1], {
        objectType: 'STUDENT',
        studentRole,
        studentNumber,
        grade,
        classNum,
      });
    }
  });

  it('긴 제목을 복제해도 120자 안이고 이모지가 깨지지 않는다', async () => {
    const { id } = (
      await call('post', '/forms')
        .send({ title: `${'가'.repeat(114)}😀😀` })
        .expect(201)
    ).body.data;
    formIds.push(id);
    const copy = (await call('post', `/forms/${id}/duplicate`).expect(201)).body
      .data;
    formIds.push(copy.id);
    expect(copy.title).toBe(`${'가'.repeat(114)} (사본)`);
  });

  it('로그인과 역할을 확인한다', async () => {
    const formId = await createForm();
    const paths = ['template', 'duplicate', 'preview', 'preview/responses'];
    const statuses = (user?: number) =>
      Promise.all(
        paths.map(async (path) => {
          const url = `/forms/${formId}/${path}`;
          const req =
            user === undefined
              ? request(app.getHttpServer()).post(`/api/v1${url}`)
              : call('post', url, user);
          const body = {
            template: { name: '템플릿' },
            'preview/responses': { version: 1, answers: [] },
          }[path];
          const res = await req.send(body ?? {});
          if (path === 'duplicate' && res.status === 201) {
            formIds.push(res.body.data.id);
          }
          return res.status;
        }),
      );
    const setRole = (role: FormRole) =>
      db.getRepository(FormMember).save({ formId, userId: userIds[1], role });

    expect(await statuses()).toEqual([401, 401, 401, 401]);
    await request(app.getHttpServer()).get('/api/v1/templates').expect(401);
    await setRole('VIEWER');
    expect(await statuses(1)).toEqual([403, 403, 403, 403]);
    await setRole('RESULT_MANAGER');
    expect(await statuses(1)).toEqual([403, 403, 403, 403]);
    // EDITOR는 템플릿 저장만 못 한다. version 1은 지난 revision이라 409
    await setRole('EDITOR');
    expect(await statuses(1)).toEqual([403, 201, 200, 409]);
  });
});
