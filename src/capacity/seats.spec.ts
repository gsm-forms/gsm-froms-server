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
    });
    const responses = [
      response('단일', 1, 'a'),
      response('다른 선택지', 1, 'b'),
      response('복수', 1, ['b', 'a']),
      response('다른 질문에 id를 적음', 2, 'a'),
      response('표', 1, { row: 'a' }),
    ];
    expect(pickers(responses, { questionId: 1, optionId: 'a' })).toEqual([
      '단일',
      '복수',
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
