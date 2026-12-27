import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { isDeepStrictEqual } from 'node:util';
import QRCode from 'qrcode';
import { DataSource, type EntityManager, In, LessThanOrEqual } from 'typeorm';
import { loadSeats } from '../capacity/seats.js';
import type { Env } from '../config/env.schema.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { loadContent } from '../forms/form-content.js';
import { toCover, toSettings } from '../forms/form.view.js';
import { Form } from '../forms/form.entity.js';
import { toRule } from '../logic/logic.view.js';
import { toQuestion, toSection } from '../questions/questions.view.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { rosterUnverified } from '../roster/roster-state.js';
import { RosterSync } from '../roster/roster-sync.entity.js';
import { SlotReservation } from '../slots/slot-reservation.entity.js';
import type { User } from '../users/user.entity.js';
import { FormAudience } from './form-audience.entity.js';
import { FormVersion, type VersionContent } from './form-version.entity.js';
import {
  assertAnonymityKept,
  closedTime,
  checkPeriod,
  effectiveStatus,
  invalidPeriod,
  isEarlier,
  transition,
  voteQuestion,
} from './publishing.rules.js';
import type { Audience, ChangeStatus, Settings } from './publishing.schema.js';
import { respondUrl } from './publishing.view.js';
import { submittedStudentIds } from './submitted-students.js';
import {
  assertRevision,
  lockForm,
  requireIfMatch,
} from '../forms/form-edit.js';

@Injectable()
export class PublishingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** 게시·재개·예약할 때 내용이 마지막 버전과 다르면 새 버전을 발행한다 */
  async changeStatus(user: User, formId: number, dto: ChangeStatus) {
    await this.access.require(formId, user, 'OWNER');
    return this.locked(formId, async (tx, form) => {
      const now = new Date();
      const next = transition(form, dto.action, dto.publishAt, now);
      const latest = await this.latestVersion(tx, formId);
      let version = latest?.version ?? null;
      if (next.status === 'PUBLISHED' || next.status === 'SCHEDULED') {
        // 운영자가 신고로 정지한 폼은 신고가 기각될 때까지 다시 열 수 없다
        if (await tx.existsBy(FormReport, { formId, status: 'SUSPENDED' })) {
          throw new ConflictException({
            code: 'FORM_SUSPENDED',
            message:
              '신고 처리로 정지된 폼입니다. 서비스 운영자에게 문의해 주세요',
          });
        }
        const content = await this.snapshot(tx, form);
        if (!latest || !isDeepStrictEqual(latest.content, content)) {
          version = (version ?? 0) + 1;
          await tx.save(FormVersion, {
            formId,
            version,
            content,
            publishedById: user.id,
            publishedAt: now,
          });
        }
      }
      await tx.update(Form, formId, {
        ...next,
        ...(next.status === 'CLOSED' && { closedAt: now }),
        // 예정 시각이 지나 마감됐지만 아직 저장 전인 폼을 보관하는 경우
        ...(next.status === 'ARCHIVED' && { closedAt: closedTime(form) }),
        updatedById: user.id,
        revision: () => 'revision + 1',
      });
      return { status: next.status, version };
    });
  }

  /** `revision`(If-Match)이 현재 값일 때만 설정을 고친다 */
  async updateSettings(
    user: User,
    formId: number,
    revision: number | null,
    dto: Settings & { resultPublishAt?: Date | null },
  ) {
    const role = await this.access.require(formId, user, 'OWNER', 'EDITOR');
    requireIfMatch(revision);
    return this.locked(formId, async (tx, form) => {
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      await assertRevision(tx, form, revision!);
      // 설정 전체를 그대로 다시 보내는 편집자는 막지 않는다
      if (
        role !== 'OWNER' &&
        dto.resultVisibility !== undefined &&
        dto.resultVisibility !== form.resultVisibility
      ) {
        throw new ForbiddenException(
          '결과 공개 설정은 소유자만 바꿀 수 있습니다',
        );
      }
      // 시각을 당기면 소유자만 할 수 있는 게시·마감과 같아진다. 편집자는 미루기만 한다
      if (
        role !== 'OWNER' &&
        form.status !== 'DRAFT' &&
        (isEarlier(dto.openAt, form.openAt) ||
          isEarlier(dto.closeAt, form.closeAt))
      ) {
        throw new ForbiddenException(
          '게시한 폼의 시작·마감 시각은 소유자만 앞당길 수 있습니다',
        );
      }
      if (dto.resultVisibility === 'PRIVATE') {
        dto = { ...dto, resultPublishAt: null };
      }
      const now = new Date();
      if (dto.closeAt && dto.closeAt <= now) {
        throw invalidPeriod('마감 시각은 지금보다 뒤여야 합니다');
      }
      const next = { ...toSettings(form), ...dto };
      checkPeriod(next);
      // 게시·예약한 폼은 openAt이 게시 시각이라 비울 수 없고, 이미 열렸으면 바꿀 수 없다
      if (form.status !== 'DRAFT' && dto.openAt !== undefined) {
        if (!next.openAt) {
          throw invalidPeriod('게시한 폼은 시작 시각이 필요합니다');
        }
        const opened = form.openAt && form.openAt <= now;
        if (opened && next.openAt.getTime() !== form.openAt!.getTime()) {
          throw invalidPeriod('이미 열린 폼은 시작 시각을 바꿀 수 없습니다');
        }
      }
      const published = await tx.existsBy(FormVersion, { formId });
      // 게시한 뒤에 켜거나 끄면 일반 응답으로 낸 표를 취소·수정할 수 있게 된다
      if (published && next.voteMode !== form.voteMode) {
        throw new ConflictException({
          code: 'VOTE_MODE_LOCKED',
          message: '게시한 뒤에는 투표 모드를 바꿀 수 없습니다',
        });
      }
      assertAnonymityKept(
        form.anonymity,
        next.anonymity,
        published,
        await tx.existsBy(FormResponse, { formId }),
      );
      // 정원은 투표가 아닌 실명 폼에만 적용되므로, 설정을 바꿔 정원이 조용히 풀리지 않게 한다
      const unlimited = next.anonymity !== 'NAMED' || next.voteMode;
      if (unlimited && (await loadSeats(tx, formId)).length) {
        throw new ConflictException({
          code: next.voteMode ? 'VOTE_MODE_LOCKED' : 'ANONYMITY_LOCKED',
          message: `정원이 있는 폼은 ${next.voteMode ? '투표 폼' : '익명'}으로 바꿀 수 없습니다`,
        });
      }
      if (
        next.anonymity !== 'NAMED' &&
        (await tx.existsBy(SlotReservation, { formId }))
      ) {
        throw new ConflictException({
          code: 'ANONYMITY_LOCKED',
          message: '시간대 예약이 있는 폼은 익명으로 바꿀 수 없습니다',
        });
      }
      // 예약 작업이 돌기 전에 마감 시각을 미뤄도 다시 열리지 않게, 지난 마감을 여기서 확정한다
      const closed = effectiveStatus(form, now) === 'CLOSED';
      await tx.update(Form, formId, {
        ...dto,
        ...(closed && {
          status: 'CLOSED' as const,
          closedAt: closedTime(form),
        }),
        updatedById: user.id,
        revision: () => 'revision + 1',
      });
      return { settings: toSettings(next), revision: revision + 1 };
    });
  }

  async setAudience(user: User, formId: number, audience: Audience) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.locked(formId, async (tx) => {
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      const studentIds = await this.targets(tx, audience);
      const snapshotAt = new Date();
      await tx.save(FormAudience, {
        formId,
        type: audience.type,
        grades: audience.type === 'GRADE' ? audience.grades : null,
        classes: audience.type === 'CLASS' ? audience.classes : null,
        studentIds,
        snapshotAt,
      });
      return { targetCount: studentIds.length, snapshotAt };
    });
  }

  /** 저장한 대상 조건. CUSTOM이면 지정 학생(명단에서 빠진 학생 포함)의 이름·학번도 준다 */
  async audience(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    const saved = await this.dataSource
      .getRepository(FormAudience)
      .findOneBy({ formId });
    if (!saved) {
      return {
        type: 'ALL' as const,
        grades: null,
        classes: null,
        studentIds: [],
        targetCount: null,
        snapshotAt: null,
      };
    }
    const { type, grades, classes, studentIds, snapshotAt } = saved;
    const students =
      type === 'CUSTOM'
        ? await this.dataSource.getRepository(RosterStudent).find({
            select: { id: true, name: true, studentNumber: true },
            where: { id: In(studentIds) },
            order: { studentNumber: 'ASC', id: 'ASC' },
          })
        : undefined;
    return {
      type,
      grades,
      classes,
      studentIds,
      targetCount: studentIds.length,
      snapshotAt,
      ...(students && { students }),
    };
  }

  async previewAudience(user: User, formId: number, audience: Audience) {
    const role = await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      const after = await this.targets(tx, audience);
      const current = await tx.findOneBy(FormAudience, { formId });
      const before =
        current?.studentIds ?? (await this.targets(tx, { type: 'ALL' }));
      const [was, will] = [new Set(before), new Set(after)];
      // 대상을 한 명씩 빼 보면 누가 냈는지 알아낼 수 있다. 미제출자 명단처럼 실명 폼만, 명단을 못 보는 편집자는 빼고 준다
      const form = await tx.findOneByOrFail(Form, { id: formId });
      const submitted =
        role === 'OWNER' && form.anonymity === 'NAMED'
          ? await submittedStudentIds(tx, formId)
          : null;
      return {
        before: before.length,
        after: after.length,
        added: after.filter((id) => !was.has(id)).length,
        removed: before.filter((id) => !will.has(id)).length,
        alreadySubmittedRemoved:
          submitted &&
          submitted.filter((id) => was.has(id) && !will.has(id)).length,
      };
    });
  }

  async share(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    const form = await this.dataSource
      .getRepository(Form)
      .findOneBy({ id: formId });
    if (!form) throw formNotFound();
    const status = effectiveStatus(form, new Date());
    if (!['SCHEDULED', 'PUBLISHED', 'PAUSED'].includes(status)) {
      throw new ConflictException({
        code: 'FORM_NOT_PUBLISHED',
        message: '게시 중인 폼이 아닙니다',
      });
    }
    const url = respondUrl(
      this.config.get('FRONTEND_URL', { infer: true }),
      formId,
    );
    // 외부 QR 서비스에 링크를 넘기지 않고 data: URL로 직접 만든다
    return { url, qrCodeUrl: await QRCode.toDataURL(url, { width: 512 }) };
  }

  async versions(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    const rows = await this.dataSource.getRepository(FormVersion).find({
      select: {
        version: true,
        publishedAt: true,
        publishedBy: { id: true, name: true },
      },
      relations: { publishedBy: true },
      where: { formId },
      order: { version: 'DESC' },
    });
    const counts = await this.dataSource
      .getRepository(FormResponse)
      .createQueryBuilder('r')
      .select('r.version', 'version')
      .addSelect('COUNT(*)', 'count')
      .where('r.formId = :formId', { formId })
      .groupBy('r.version')
      .getRawMany<{ version: number; count: string }>();
    const countOf = new Map(counts.map((c) => [c.version, Number(c.count)]));
    return rows.map(({ version, publishedAt, publishedBy }) => ({
      version,
      publishedAt,
      publishedBy: publishedBy && {
        id: publishedBy.id,
        name: publishedBy.name,
      },
      responseCount: countOf.get(version) ?? 0,
    }));
  }

  async version(user: User, formId: number, version: number) {
    await this.access.require(
      formId,
      user,
      'OWNER',
      'EDITOR',
      'RESULT_MANAGER',
    );
    const row = await this.dataSource
      .getRepository(FormVersion)
      .findOneBy({ formId, version });
    if (!row) throw new NotFoundException('게시 버전을 찾을 수 없습니다');
    return { version, publishedAt: row.publishedAt, ...row.content };
  }

  /** 시간이 지난 폼의 상태를 바꾼다. 조건부 UPDATE라 인스턴스가 여럿이어도 겹쳐 돌 수 있다 */
  @Interval(30_000)
  async applySchedule(now = new Date()) {
    const forms = this.dataSource.getRepository(Form);
    const bump = { revision: () => 'revision + 1', updatedById: null };
    await forms.update(
      {
        status: In(['SCHEDULED', 'PUBLISHED', 'PAUSED']),
        closeAt: LessThanOrEqual(now),
      },
      { status: 'CLOSED', closedAt: () => 'closeAt', ...bump },
    );
    await forms.update(
      { status: 'SCHEDULED', openAt: LessThanOrEqual(now) },
      { status: 'PUBLISHED', ...bump },
    );
  }

  /** 폼 행을 잠그고 실행한다. 폼 편집(FormEditor)과 같은 잠금이라 게시 중에 내용이 바뀌지 않는다 */
  private locked<T>(
    formId: number,
    fn: (tx: EntityManager, form: Form) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForm(tx, formId);
      return fn(tx, form);
    });
  }

  private latestVersion(tx: EntityManager, formId: number) {
    return tx.findOne(FormVersion, {
      where: { formId },
      order: { version: 'DESC' },
    });
  }

  private async snapshot(
    tx: EntityManager,
    form: Form,
  ): Promise<VersionContent> {
    const { sections, questions, rules } = await loadContent(tx, form.id);
    if (!form.title.trim() || !questions.length) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: '제목과 질문이 있어야 게시할 수 있습니다',
      });
    }
    const cover = toCover(form);
    const content = {
      ...(cover && { cover }),
      title: form.title,
      description: form.description,
      sections: sections.map(toSection),
      questions: questions.map(toQuestion),
      logic: rules.map(toRule),
    };
    if (form.voteMode) voteQuestion(content);
    return content;
  }

  /** 조건에 맞는 재학생의 roster id. 명단을 한 번도 받지 못했으면 409 */
  private async targets(
    tx: EntityManager,
    audience: Audience,
  ): Promise<number[]> {
    // 마지막 동기화가 실패했어도 이전에 성공한 명단이 있으면 그것을 쓴다
    if (!(await tx.existsBy(RosterSync, { state: 'SUCCEEDED' }))) {
      throw rosterUnverified();
    }
    const active = { active: true };
    const where =
      audience.type === 'ALL'
        ? active
        : audience.type === 'GRADE'
          ? { ...active, grade: In(audience.grades) }
          : audience.type === 'CLASS'
            ? audience.classes.map((c) => ({ ...active, ...c }))
            : { ...active, id: In(audience.studentIds) };
    const found = await tx.find(RosterStudent, {
      select: { id: true },
      where,
      order: { id: 'ASC' },
    });
    if (
      audience.type === 'CUSTOM' &&
      found.length !== new Set(audience.studentIds).size
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: '재학생 명단에 없는 학생이 있습니다',
      });
    }
    return found.map((s) => s.id);
  }
}
