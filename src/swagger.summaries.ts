// 키: `METHOD 경로`. 라우트를 추가하면 여기에도 적는다 (test/app.e2e-spec.ts가 빠진 것을 잡는다).
export const SUMMARIES: Record<string, string> = {
  'GET /api/v1/health': '헬스체크 (DB 연결 확인)',

  'GET /api/v1/auth/login': 'DataGSM 로그인 시작 (OAuth 동의 화면으로 이동)',
  'GET /api/v1/auth/callback': 'DataGSM 로그인 콜백 (세션 발급)',
  'POST /api/v1/auth/logout': '로그아웃',

  'GET /api/v1/users/me': '내 프로필 조회',
  'POST /api/v1/users/me/refresh': 'DataGSM에서 내 프로필 다시 가져오기',
  'GET /api/v1/users/me/notification-settings': '내 알림 설정 조회',
  'PATCH /api/v1/users/me/notification-settings': '내 알림 설정 변경',

  'GET /api/v1/users/me/discord/authorize': 'Discord 연동 시작',
  'GET /api/v1/users/me/discord/callback': 'Discord 연동 콜백',
  'GET /api/v1/users/me/discord': 'Discord 연동 상태 조회',
  'DELETE /api/v1/users/me/discord': 'Discord 연동 해제',

  'GET /api/v1/notifications': '알림 목록',
  'PATCH /api/v1/notifications/{notificationId}/read': '알림 읽음 처리',
  'POST /api/v1/notifications/read-all': '알림 모두 읽음 처리',

  'POST /api/v1/forms': '폼 생성',
  'GET /api/v1/forms': '내 폼 목록',
  'GET /api/v1/forms/listed': '응답할 수 있는 공개 목록 폼',
  'GET /api/v1/forms/{formId}': '폼 상세 (ETag 반환)',
  'PATCH /api/v1/forms/{formId}': '폼 수정 (If-Match 필요)',
  'DELETE /api/v1/forms/{formId}': '폼 삭제',
  'POST /api/v1/forms/{formId}/duplicate': '폼 복제',
  'POST /api/v1/forms/{formId}/cover': '폼 커버 이미지 업로드',

  'POST /api/v1/forms/{formId}/sections': '섹션 추가',
  'PATCH /api/v1/forms/{formId}/sections/{sectionId}': '섹션 수정',
  'DELETE /api/v1/forms/{formId}/sections/{sectionId}': '섹션 삭제',

  'POST /api/v1/forms/{formId}/questions': '질문 추가',
  'PUT /api/v1/forms/{formId}/questions/order': '질문 순서 변경',
  'PATCH /api/v1/forms/{formId}/questions/{questionId}': '질문 수정',
  'DELETE /api/v1/forms/{formId}/questions/{questionId}': '질문 삭제',
  'POST /api/v1/forms/{formId}/questions/{questionId}/duplicate': '질문 복제',
  'PUT /api/v1/forms/{formId}/logic': '조건부 로직 저장',

  'PATCH /api/v1/forms/{formId}/status': '폼 상태 변경 (게시·마감 등)',
  'PATCH /api/v1/forms/{formId}/settings': '폼 설정 변경',
  'GET /api/v1/forms/{formId}/audience': '저장한 응답 대상 조회',
  'PUT /api/v1/forms/{formId}/audience': '응답 대상 지정',
  'GET /api/v1/forms/{formId}/audience/preview': '응답 대상 미리보기',
  'GET /api/v1/forms/{formId}/share': '공유 링크 조회',
  'GET /api/v1/forms/{formId}/versions': '폼 버전 목록',
  'GET /api/v1/forms/{formId}/versions/{version}': '폼 버전 상세',

  'GET /api/v1/roster/status': '학생 명단 동기화 상태',
  'POST /api/v1/admin/roster/sync': '학생 명단 동기화 (관리자)',
  'GET /api/v1/students': '학생 검색',

  'GET /api/v1/forms/{formId}/respond': '응답할 폼 조회',
  'GET /api/v1/forms/{formId}/respond/draft': '임시 저장 조회',
  'PUT /api/v1/forms/{formId}/respond/draft': '임시 저장',
  'POST /api/v1/forms/{formId}/respond/files': '응답 첨부파일 업로드',
  'POST /api/v1/forms/{formId}/responses': '응답 제출',
  'GET /api/v1/forms/{formId}/responses/me': '내 응답 조회',
  'PUT /api/v1/forms/{formId}/responses/me': '내 응답 수정',
  'DELETE /api/v1/forms/{formId}/responses/me': '내 응답 취소',
  'GET /api/v1/forms/{formId}/responses': '폼의 응답 목록',
  'GET /api/v1/forms/{formId}/responses/{responseId}': '응답 상세',
  'GET /api/v1/responses/me': '내가 제출한 응답 목록',

  'GET /api/v1/forms/{formId}/statistics': '응답 통계',
  'GET /api/v1/forms/{formId}/submission-status': '제출 현황',
  'GET /api/v1/forms/{formId}/non-submitters': '미제출자 목록',
  'PATCH /api/v1/forms/{formId}/result-visibility': '결과 공개 범위 변경',
  'GET /api/v1/forms/{formId}/results/public': '공개 결과 조회',
  'POST /api/v1/forms/{formId}/exports': '결과 내보내기 요청',
  'GET /api/v1/forms/{formId}/exports/{exportId}': '내보내기 진행 상태',
  'GET /api/v1/forms/{formId}/exports/{exportId}/file':
    '내보내기 파일 다운로드',

  'GET /api/v1/forms/{formId}/applications': '신청 목록',
  'POST /api/v1/forms/{formId}/applications/{responseId}/review':
    '신청 승인·거절',
  'GET /api/v1/forms/{formId}/options/capacity': '선택지별 정원 조회',
  'PUT /api/v1/forms/{formId}/options/{optionId}/capacity': '선택지 정원 설정',
  'POST /api/v1/forms/{formId}/responses/{responseId}/promote':
    '대기자가 확정됐는지 확인 (승격은 자동)',
  'GET /api/v1/forms/{formId}/slots': '시간대 슬롯 목록',
  'POST /api/v1/forms/{formId}/slots': '시간대 슬롯 생성',
  'PUT /api/v1/forms/{formId}/slots/{slotId}': '시간대 슬롯 수정',
  'DELETE /api/v1/forms/{formId}/slots/{slotId}': '시간대 슬롯 삭제',
  'GET /api/v1/forms/{formId}/reservations': '시간대 예약자 목록',
  'PUT /api/v1/forms/{formId}/reservations/me': '시간대 예약·변경',
  'DELETE /api/v1/forms/{formId}/reservations/me': '내 시간대 예약 취소',
  'POST /api/v1/forms/{formId}/votes': '투표 제출',
  'GET /api/v1/forms/{formId}/votes/result': '투표 결과',

  'GET /api/v1/forms/{formId}/collaborators': '공동 작업자 목록',
  'POST /api/v1/forms/{formId}/collaborators': '공동 작업자 초대',
  'PATCH /api/v1/forms/{formId}/collaborators/{collaboratorId}':
    '공동 작업자 역할 변경',
  'DELETE /api/v1/forms/{formId}/collaborators/{collaboratorId}':
    '공동 작업자 제거',
  'GET /api/v1/invitations': '받은 초대 목록',
  'POST /api/v1/invitations/{invitationId}/accept': '초대 수락',
  'POST /api/v1/invitations/{invitationId}/decline': '초대 거절',

  'POST /api/v1/forms/{formId}/reports': '폼 신고',
  'GET /api/v1/admin/reports': '신고 목록 (관리자)',
  'PATCH /api/v1/admin/reports/{reportId}': '신고 처리 (관리자)',

  'GET /api/v1/templates': '템플릿 목록',
  'GET /api/v1/templates/{templateId}': '템플릿 상세',
  'PATCH /api/v1/templates/{templateId}': '템플릿 이름·설명 수정',
  'DELETE /api/v1/templates/{templateId}': '템플릿 삭제',
  'POST /api/v1/templates/{templateId}/sections': '템플릿 섹션 추가',
  'PATCH /api/v1/templates/{templateId}/sections/{sectionId}':
    '템플릿 섹션 수정',
  'DELETE /api/v1/templates/{templateId}/sections/{sectionId}':
    '템플릿 섹션 삭제',
  'POST /api/v1/templates/{templateId}/questions': '템플릿 질문 추가',
  'PUT /api/v1/templates/{templateId}/questions/order': '템플릿 질문 순서 변경',
  'PATCH /api/v1/templates/{templateId}/questions/{questionId}':
    '템플릿 질문 수정',
  'DELETE /api/v1/templates/{templateId}/questions/{questionId}':
    '템플릿 질문 삭제',
  'POST /api/v1/templates/{templateId}/questions/{questionId}/duplicate':
    '템플릿 질문 복제',
  'PUT /api/v1/templates/{templateId}/logic': '템플릿 조건부 로직 저장',
  'POST /api/v1/templates/{templateId}/forms': '템플릿으로 폼 생성',
  'POST /api/v1/forms/{formId}/template': '폼을 템플릿으로 저장',
  'POST /api/v1/forms/{formId}/preview': '폼 미리보기',
  'POST /api/v1/forms/{formId}/preview/responses': '미리보기 테스트 제출',

  'GET /api/v1/files/{fileId}': '파일 다운로드',
  'DELETE /api/v1/files/{fileId}': '파일 삭제',

  'GET /api/v1/forms/{formId}/reminders/preview': '미제출자 알림 대상 미리보기',
  'POST /api/v1/forms/{formId}/reminders': '미제출자 알림 발송',
  'GET /api/v1/forms/{formId}/reminders': '알림 발송 내역',
  'GET /api/v1/forms/{formId}/reminders/{campaignId}': '알림 발송 상세',
  'GET /api/v1/forms/{formId}/reminder-schedule': '알림 예약 조회',
  'PUT /api/v1/forms/{formId}/reminder-schedule': '알림 예약 설정',
};
