import type { StorageDisk } from '@nestjs/storage';
import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import type { User } from '../users/user.entity.js';
import { FilesService } from './files.service.js';

describe('FilesService', () => {
  it('잠근 뒤에 회수된 권한이면 표지를 저장하지 않는다', async () => {
    const tx = {
      findOne: vi.fn().mockResolvedValue({ id: 7 }),
      insert: vi.fn(),
    };
    const disk = { put: vi.fn() };
    const service = new FilesService(
      {
        transaction: (fn: (t: unknown) => unknown) => fn(tx),
      } as unknown as DataSource,
      disk as unknown as StorageDisk,
      {
        require: vi.fn(),
        requireIn: vi.fn().mockRejectedValue(new Error('회수됨')),
      } as unknown as FormAccess,
    );
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await expect(
      service.uploadCover({ id: 1 } as User, 7, {
        originalname: 'a.png',
        size: png.length,
        buffer: png,
      }),
    ).rejects.toThrow('회수됨');
    expect(tx.insert).not.toHaveBeenCalled();
    expect(disk.put).not.toHaveBeenCalled();
  });
});
