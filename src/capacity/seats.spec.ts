import type { Answer } from '../responses/form-response.entity.js';
import { limitableQuestion, pickers, seatOf } from './seats.js';

describe('seats', () => {
  it('단일·복수 선택에서 그 질문의 선택지를 고른 응답만 순서대로 센다', () => {
    const response = (
      id: string,
      questionId: number,
      value: Answer['value'],
    ) => ({
      id,
      answers: [{ questionId, value }],
      submittedAt: new Date(0),
      updatedAt: null,
      history: null,
    });
    const responses = [
      response('단일', 1, 'a'),
      response('다른 선택지', 1, 'b'),
      response('복수', 1, ['b', 'a']),
      response('다른 질문에 id를 적음', 2, 'a'),
      response('표', 1, { row: 'a' }),
    ];
    // 고른 시각이 같으면 id 순
    expect(pickers(responses, { questionId: 1, optionId: 'a' })).toEqual(
      ['단일', '복수'].sort((a, b) => a.localeCompare(b)),
    );
  });

  it('수정해도 그대로 둔 선택지는 순번을 지키고, 새로 고른 선택지는 뒤에 선다', () => {
    const at = (ms: number) => new Date(ms).toISOString();
    const answers = (value: string) => [{ questionId: 1, value }];
    const response = (id: string, first: string, now: string) => ({
      id,
      answers: answers(now),
      submittedAt: new Date(1),
      updatedAt: new Date(9),
      history: [{ version: 1, answers: answers(first), submittedAt: at(1) }],
    });
    const later = {
      id: 'later',
      answers: answers('a'),
      submittedAt: new Date(5),
      updatedAt: null,
      history: null,
    };
    const responses = [
      response('moved', 'b', 'a'),
      later,
      response('kept', 'a', 'a'),
    ];
    expect(pickers(responses, { questionId: 1, optionId: 'a' })).toEqual([
      'kept',
      'later',
      'moved',
    ]);
  });

  it('선택형이 아니거나 없는 선택지에는 정원을 둘 수 없다', () => {
    const options = [{ id: 'a', label: 'A' }];
    const find = (type: 'DROPDOWN' | 'RANKING' | 'GRID', id = 'a') =>
      limitableQuestion([{ id: 1, type, options }], id)?.id;
    expect(find('DROPDOWN')).toBe(1);
    expect(find('DROPDOWN', 'b')).toBeUndefined();
    expect(find('RANKING')).toBeUndefined();
    expect(find('GRID')).toBeUndefined();
  });

  it('정원 안은 확정, 넘으면 1번부터 대기다', () => {
    const seats = { capacity: 1, responseIds: ['x', 'y', 'z'] };
    expect(seatOf(seats, 'x')).toEqual({
      status: 'CONFIRMED',
      waitingNumber: null,
    });
    expect(seatOf(seats, 'z')).toEqual({ status: 'WAITING', waitingNumber: 2 });
    expect(seatOf(seats, '없음')).toBeNull();
    expect(seatOf(seats, undefined)).toBeNull();
  });
});
