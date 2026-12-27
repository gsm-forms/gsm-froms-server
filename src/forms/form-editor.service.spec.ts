import type { DataSource } from 'typeorm';
import type { User } from '../users/user.entity.js';
import type { FormAccess } from './form-access.service.js';
import { FormEditor } from './form-editor.service.js';

const user = { id: 1 } as User;

function setup(status = 'DRAFT') {
  const tx = {
    findOne: vi.fn().mockResolvedValue({ status, revision: 4 }),
    update: vi.fn(),
  };
  const access = { require: vi.fn(), requireIn: vi.fn() };
  const editor = new FormEditor(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
  );
  const fn = vi.fn();
  return { editor, tx, access, fn };
}

describe('FormEditor.edit', () => {
  it.each(['DRAFT', 'PAUSED'])(
    '%s 폼은 고치고 revision을 올린다',
    async (s) => {
      const { editor, tx, fn } = setup(s);
      await expect(editor.edit(user, 7, 4, fn)).resolves.toMatchObject({
        revision: 5,
      });
      expect(fn).toHaveBeenCalled();
      expect(tx.update).toHaveBeenCalled();
    },
  );

  it.each([
    ['게시 중', 'PUBLISHED', 4, 409],
    ['지난 revision', 'DRAFT', 3, 409],
    ['If-Match 없음', 'DRAFT', null, 428],
  ])('%s이면 고치지 않는다', async (_, status, ifMatch, code) => {
    const { editor, fn } = setup(status);
    await expect(editor.edit(user, 7, ifMatch, fn)).rejects.toMatchObject({
      status: code,
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it('잠근 뒤에 회수된 권한이면 고치지 않는다', async () => {
    const { editor, access, fn } = setup();
    access.requireIn.mockRejectedValue(new Error('회수됨'));
    await expect(editor.edit(user, 7, 4, fn)).rejects.toThrow('회수됨');
    expect(fn).not.toHaveBeenCalled();
  });
});
