import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import type { User } from '../users/user.entity.js';
import { CapacityService } from './capacity.service.js';

describe('CapacityService', () => {
  it('잠근 뒤에 회수된 권한이면 정원을 저장하지 않는다', async () => {
    const tx = { findOne: vi.fn().mockResolvedValue({ id: 7 }), save: vi.fn() };
    const service = new CapacityService(
      {
        transaction: (fn: (t: unknown) => unknown) => fn(tx),
      } as unknown as DataSource,
      {
        require: vi.fn(),
        requireIn: vi.fn().mockRejectedValue(new Error('회수됨')),
      } as unknown as FormAccess,
    );
    await expect(
      service.set({ id: 1 } as User, 7, 'a', { capacity: 1, waitlist: false }),
    ).rejects.toThrow('회수됨');
    expect(tx.save).not.toHaveBeenCalled();
  });
});
