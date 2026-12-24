import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { linkedStudents } from '../discord/linked-students.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { targetStudents } from '../publishing/target-students.js';
import { lastDmStatuses } from '../reminders/last-dm-status.js';
import { rosterState, rosterUnverified } from '../roster/roster-state.js';
import type { User } from '../users/user.entity.js';
import { matchesSearch, statistics } from './results.rules.js';
import type { ListResponses, NonSubmitters } from './results.schema.js';

// 익명 폼은 respondent 자체를 담지 않는다
const toRow = (
  { id, version, respondent, submittedAt, answers }: FormResponse,
  named: boolean,
) => ({
  responseId: id,
  version,
  ...(named && {
    respondent: respondent && {
      name: respondent.name,
      studentNumber: respondent.studentNumber,
    },
  }),
  submittedAt,
  answers,
});

@Injectable()
export class ResultsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  async list(user: User, formId: number, query: ListResponses) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { page, size, columns } = query;
    return this.dataSource.transaction(async (tx) => {
      const named = (await this.form(tx, formId)).anonymity === 'NAMED';
      // shortcut: 답이 JSON이라 전부 읽어 메모리에서 거른다. 1인 1응답이라 전교생 수가 상한이고, 그보다 커지면 SQL로 옮긴다
      const all = await tx.find(FormResponse, {
        relations: { respondent: named },
        where: { formId },
        order: {
          submittedAt: query.sort === 'submittedAt,asc' ? 'ASC' : 'DESC',
          id: 'ASC',
        },
      });
      const contents = new Map(
        (await tx.findBy(FormVersion, { formId })).map((v) => [
          v.version,
          v.content,
        ]),
      );
      const found = all.filter((r) =>
        matchesSearch(
          contents.get(r.version)!,
          r.answers,
          query,
          named && r.respondent
            ? [r.respondent.name ?? '', String(r.respondent.studentNumber)]
            : [],
        ),
      );
      const rows = found.slice((page - 1) * size, page * size).map((r) => {
        const row = toRow(r, named);
        return columns
          ? {
              ...row,
              answers: row.answers.filter((a) =>
                columns.includes(a.questionId),
              ),
            }
          : row;
      });
      return new Page(rows, { page, size, totalCount: found.length });
    });
  }

  async detail(user: User, formId: number, responseId: string) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const named = (await this.form(tx, formId)).anonymity === 'NAMED';
      const found = await tx.findOne(FormResponse, {
        relations: { respondent: named },
        where: { id: responseId, formId },
      });
      if (!found) throw new NotFoundException('응답을 찾을 수 없습니다');
      return toRow(found, named);
    });
  }

  async statistics(user: User, formId: number) {
    const role = await this.access.require(formId, user);
    return this.dataSource.transaction(async (tx) =>
      statistics(
        await tx.findBy(FormVersion, { formId }),
        await tx.find(FormResponse, {
          select: { version: true, answers: true },
          where: { formId },
        }),
        role === 'OWNER' || role === 'RESULT_MANAGER',
      ),
    );
  }

  async submissionStatus(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      const roster = await rosterState(tx);
      if (!roster.syncedAt) throw rosterUnverified();
      const targets = await targetStudents(tx, formId);
      // 익명 폼은 대상을 좁혀 가며 누가 냈는지 알아낼 수 있어, 대상과 대조하지 않고 전체 제출 수만 쓴다
      let submittedCount: number;
      if (form.anonymity === 'NAMED') {
        const submitted = new Set(await submittedStudentIds(tx, formId));
        submittedCount = targets.filter((s) => submitted.has(s.id)).length;
      } else {
        submittedCount = Math.min(
          await tx.countBy(FormSubmission, { formId }),
          targets.length,
        );
      }
      const linked = await linkedStudents(tx);
      const discordLinkedCount = targets.filter((s) => linked.has(s.id)).length;
      return {
        targetCount: targets.length,
        submittedCount,
        notSubmittedCount: targets.length - submittedCount,
        discordLinkedCount,
        notLinkedCount: targets.length - discordLinkedCount,
        rosterSyncedAt: roster.syncedAt,
        rosterStatus: roster.status,
      };
    });
  }

  async nonSubmitters(user: User, formId: number, query: NonSubmitters) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { grade, classNum, dmStatus: wanted, page, size } = query;
    return this.dataSource.transaction(async (tx) => {
      // 작성자 익명도 미제출자를 빼면 누가 냈는지 드러나므로 실명 폼만 준다
      if ((await this.form(tx, formId)).anonymity !== 'NAMED') {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼은 미제출자를 볼 수 없습니다',
        });
      }
      // 개인 명단은 오래된 명단(PARTIAL)으로도 내주지 않는다
      if ((await rosterState(tx)).status !== 'VERIFIED') {
        throw rosterUnverified();
      }
      const submitted = new Set(await submittedStudentIds(tx, formId));
      const linked = await linkedStudents(tx);
      const dmStatus = await lastDmStatuses(tx, formId);
      const found = (await targetStudents(tx, formId)).filter(
        (s) =>
          !submitted.has(s.id) &&
          (!grade || s.grade === grade) &&
          (!classNum || s.classNum === classNum) &&
          (!wanted || dmStatus.get(s.id) === wanted),
      );
      const rows = found
        .slice((page - 1) * size, page * size)
        .map(({ id, name, studentNumber }) => ({
          studentId: id,
          name,
          studentNumber,
          discordLinked: linked.has(id),
          lastDmStatus: dmStatus.get(id) ?? null,
        }));
      return new Page(rows, { page, size, totalCount: found.length });
    });
  }

  private async form(tx: EntityManager, formId: number) {
    const form = await tx.findOneBy(Form, { id: formId });
    if (!form) throw formNotFound();
    return form;
  }
}
