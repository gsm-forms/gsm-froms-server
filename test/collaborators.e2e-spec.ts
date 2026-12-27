import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const BASE = 987654500;

describe('Collaborators (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let ownerSid: string;
  let guestSid: string;
  let studentIds: number[];
  let formId: number;
  let otherFormId: number;

  const cleanUsers = () =>
    db
      .getRepository(User)
      .delete([
        { datagsmId: String(BASE + 1) },
        { datagsmId: String(BASE + 2) },
      ]);

  const login = async (n: number) => {
    const { id } = await db.getRepository(User).save({
      datagsmId: String(BASE + n),
      email: `collab-e2e-${n}@gsm.hs.kr`,
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: `협업학생${n}`,
      studentRole: 'GENERAL_STUDENT' as const,
      studentNumber: 3400 + n,
      grade: 3,
      classNum: 4,
      syncedAt: new Date(),
    });
    const sid = randomBytes(32).toString('base64url');
    await db.getRepository(Session).insert({
      tokenHash: createHash('sha256').update(sid).digest('base64url'),
      userId: id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    return sid;
  };

  const call = (
    sid: string,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
    await cleanUsers();
    ownerSid = await login(1);
    guestSid = await login(2);
    const students = await db.getRepository(RosterStudent).save(
      [1, 2].map((n) => ({
        datagsmId: String(BASE + n),
        name: `협업학생${n}`,
        studentNumber: 3400 + n,
        grade: 3,
        classNum: 4,
        active: true,
        syncedAt: new Date(),
      })),
    );
    studentIds = students.map((s) => s.id);
    const createForm = async (title: string): Promise<number> =>
      (await call(ownerSid, 'post', '/forms').send({ title }).expect(201)).body
        .data.id;
    formId = await createForm('협업 폼');
    otherFormId = await createForm('다른 폼');
  });

  afterAll(async () => {
    await db.getRepository(Form).delete([formId, otherFormId]);
    await db.getRepository(RosterStudent).delete(studentIds);
    await cleanUsers();
    await app.close();
  });

  it('초대 → 수락 → 역할 변경 → 회수 → 재초대 → 거절', async () => {
    const path = `/forms/${formId}/collaborators`;
    const invite = () =>
      call(ownerSid, 'post', path).send({
        studentId: studentIds[1],
        role: 'VIEWER',
      });
    await call(ownerSid, 'post', path)
      .send({ studentId: studentIds[0], role: 'VIEWER' })
      .expect(400);
    const { id } = (await invite().expect(201)).body.data;
    expect((await invite().expect(409)).body.error.code).toBe(
      'ALREADY_INVITED',
    );
    const inbox = await call(guestSid, 'get', '/notifications').expect(200);
    expect(inbox.body.data).toMatchObject([
      { type: 'COLLABORATOR_INVITED', link: '/' },
    ]);
    // 수락하기 전에는 권한이 없다
    await call(guestSid, 'get', `/forms/${formId}`).expect(404);
    const received = await call(guestSid, 'get', '/invitations').expect(200);
    expect(received.body.data).toContainEqual({
      id,
      formId,
      formTitle: '협업 폼',
      invitedBy: '협업학생1',
      invitedByStudentNumber: 3401,
      role: 'VIEWER',
    });
    // 남의 초대는 수락할 수 없다
    await call(ownerSid, 'post', `/invitations/${id}/accept`).expect(404);

    const accepted = await call(
      guestSid,
      'post',
      `/invitations/${id}/accept`,
    ).expect(200);
    expect(accepted.body.data).toEqual({ formId, role: 'VIEWER' });
    await call(guestSid, 'get', `/forms/${formId}`).expect(200);
    await call(guestSid, 'get', path).expect(403);

    await call(ownerSid, 'patch', `${path}/${id}`)
      .send({ role: 'EDITOR' })
      .expect(200);
    const detail = await call(guestSid, 'get', `/forms/${formId}`).expect(200);
    expect(detail.body.data.role).toBe('EDITOR');
    expect((await call(ownerSid, 'get', path).expect(200)).body.data).toEqual([
      {
        id,
        studentId: studentIds[1],
        name: '협업학생2',
        studentNumber: 3402,
        role: 'EDITOR',
        status: 'ACCEPTED',
      },
    ]);

    await call(ownerSid, 'delete', `${path}/${id}`).expect(204);
    await call(guestSid, 'get', `/forms/${formId}`).expect(404);
    const revoked = await call(
      guestSid,
      'post',
      `/invitations/${id}/accept`,
    ).expect(410);
    expect(revoked.body.error.code).toBe('INVITATION_REVOKED');
    await call(ownerSid, 'delete', `${path}/${id}`).expect(404);

    expect((await invite().expect(201)).body.data.id).toBe(id);
    await call(guestSid, 'post', `/invitations/${id}/decline`).expect(204);
    await call(guestSid, 'post', `/invitations/${id}/accept`).expect(404);
    expect((await call(ownerSid, 'get', path).expect(200)).body.data).toEqual(
      [],
    );
  });

  it('수락 전에 취소한 초대는 수락할 수 없다', async () => {
    const path = `/forms/${otherFormId}/collaborators`;
    const { id } = (
      await call(ownerSid, 'post', path)
        .send({ studentId: studentIds[1], role: 'VIEWER' })
        .expect(201)
    ).body.data;
    await call(ownerSid, 'delete', `${path}/${id}`).expect(204);
    const received = await call(guestSid, 'get', '/invitations').expect(200);
    expect(received.body.data).toEqual([]);
    await call(guestSid, 'post', `/invitations/${id}/accept`).expect(410);
  });

  it('권한은 초대받은 폼에만, 재학 중에만, 회수 전까지만 있다', async () => {
    const { id } = (
      await call(ownerSid, 'post', `/forms/${formId}/collaborators`)
        .send({ studentId: studentIds[1], role: 'EDITOR' })
        .expect(201)
    ).body.data;
    await call(guestSid, 'post', `/invitations/${id}/accept`).expect(200);
    await call(guestSid, 'get', `/forms/${otherFormId}`).expect(404);
    // 다른 폼의 경로로는 이 공동작업자를 고칠 수 없다
    await call(
      ownerSid,
      'delete',
      `/forms/${otherFormId}/collaborators/${id}`,
    ).expect(404);
    for (const path of ['responses', 'non-submitters']) {
      await call(guestSid, 'get', `/forms/${formId}/${path}`).expect(403);
    }

    const users = db.getRepository(User);
    const guest = { datagsmId: String(BASE + 2) };
    await users.update(guest, { studentRole: 'WITHDRAWN' });
    const denied = await call(guestSid, 'get', `/forms/${formId}`).expect(403);
    expect(denied.body.error.code).toBe('NOT_ELIGIBLE');
    const shared = await call(guestSid, 'get', '/forms').expect(200);
    expect(shared.body.data).toEqual([]);
    await users.update(guest, { studentRole: 'GENERAL_STUDENT' });

    // 권한 확인을 통과한 뒤 잠금을 기다리는 동안 회수되면 저장하지 않는다
    const { id: userId } = await users.findOneByOrFail(guest);
    const edits = await db.transaction(async (tx) => {
      await tx.findOneOrFail(Form, {
        where: { id: formId },
        lock: { mode: 'pessimistic_write' },
      });
      const pending = Promise.all([
        call(guestSid, 'post', `/forms/${formId}/sections`).send({
          title: '섹션',
          order: 0,
        }),
        call(guestSid, 'patch', `/forms/${formId}`)
          .set('If-Match', '"1"')
          .send({ title: '회수 뒤 제목' }),
      ]);
      await setTimeout(500);
      await tx.delete(FormMember, { formId, userId });
      return { pending };
    });
    expect((await edits.pending).map((r) => r.status)).toEqual([404, 404]);
  });
});
