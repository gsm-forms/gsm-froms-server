import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { openForm } from '../publishing/open-form.js';
import type { User } from '../users/user.entity.js';
import { SlotsService } from './slots.service.js';

vi.mock('../publishing/open-form.js', () => ({ openForm: vi.fn() }));

const user = { id: 1 } as User;
const slot = {
  startAt: new Date('2026-01-01T00:00:00Z'),
  endAt: new Date('2026-01-01T01:00:00Z'),
  capacity: 3,
};

/** existing: existsBy가 true를 줄 엔티티 */
function setup(existing: unknown[]) {
  const tx = {
    findOne: vi.fn().mockResolvedValue({ id: 7 }),
    findOneBy: vi.fn().mockResolvedValue({ id: 7 }),
    findBy: vi.fn().mockResolvedValue([{ slotId: 5, userId: 1 }]),
    find: vi.fn().mockResolvedValue([{ id: 5, formId: 7, ...slot }]),
    existsBy: vi.fn(async (entity: unknown) => existing.includes(entity)),
    save: vi.fn().mockResolvedValue({ id: 5 }),
  };
  const access = { require: vi.fn(), requireIn: vi.fn() };
  const open = vi.mocked(openForm).mockReset();
  const service = new SlotsService(
    {
      transaction: (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
  );
  return { service, tx, access, open };
}

describe('SlotsService', () => {
  it('겹치는 슬롯이 있으면 저장하지 않는다', async () => {
    const { service, tx } = setup([]);
    await expect(service.create(user, 7, slot)).resolves.toEqual({ slotId: 5 });
    tx.existsBy.mockResolvedValue(true);
    await expect(service.create(user, 7, slot)).rejects.toMatchObject({
      response: { code: 'SLOT_OVERLAP' },
    });
    expect(tx.save).toHaveBeenCalledOnce();
  });

  it('잠근 뒤에 회수된 권한이면 저장하지 않는다', async () => {
    const { service, tx, access } = setup([]);
    access.requireIn.mockRejectedValue(new Error('회수됨'));
    await expect(service.create(user, 7, slot)).rejects.toThrow('회수됨');
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('멤버는 역할을, 나머지는 응답할 수 있는지를 확인하고 준다', async () => {
    const member = setup([FormMember]);
    await expect(member.service.list(user, 7)).resolves.toEqual([
      { slotId: 5, remaining: 2, mine: true, ...slot },
    ]);
    expect(member.access.requireIn).toHaveBeenCalled();
    expect(member.open).not.toHaveBeenCalled();

    const other = setup([]);
    other.open.mockRejectedValue(new Error('대상 아님'));
    await expect(other.service.list(user, 7)).rejects.toThrow('대상 아님');
  });
});
