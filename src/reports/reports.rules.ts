import type { FormReport } from './form-report.entity.js';
import type { HandleReport } from './reports.schema.js';

/** 대기 중인 신고는 모두, 정지한 신고는 기각(정지 해제)만 할 수 있다 */
export const canHandle = (
  status: FormReport['status'],
  action: HandleReport['action'],
) => status === 'PENDING' || (status === 'SUSPENDED' && action === 'DISMISS');
