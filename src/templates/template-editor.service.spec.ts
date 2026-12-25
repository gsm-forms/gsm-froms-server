import type { StorageDisk } from '@nestjs/storage';
import type { DataSource } from 'typeorm';
import type { User } from '../users/user.entity.js';
import { TemplateEditorService } from './template-editor.service.js';
import type { Template } from './template.entity.js';

const user = { id: 1 } as User;

function setup(questionCount: number) {
  const template = {
    id: 7,
    revision: 1,
    content: {
      description: null,
      sections: [{ id: 1, title: 's', description: null, order: 0 }],
      questions: Array.from({ length: questionCount }, (_, i) => ({
        id: i + 1,
        sectionId: 1,
        type: 'SHORT_TEXT',
        title: 'q',
        options: [],
        rows: [],
        order: i,
      })),
      logic: [],
    },
  } as unknown as Template;
  const manager = {
    findOne: vi.fn().mockResolvedValue(template),
    save: vi.fn(),
  };
  const dataSource = {
    manager,
    transaction: (fn: (tx: typeof manager) => unknown) => fn(manager),
  } as unknown as DataSource;
  return new TemplateEditorService(dataSource, {} as StorageDisk);
}

const question = {
  sectionId: 1,
  type: 'SHORT_TEXT' as const,
  title: 'new',
  required: false,
  order: 0,
};

describe('TemplateEditorService', () => {
  it('지운 질문의 id를 다시 쓰지 않는다', async () => {
    const service = setup(3);
    await service.deleteQuestion(user, 7, 3, 1);
    const { result } = await service.createQuestion(user, 7, question);
    expect(result).toEqual({ id: 4 });
  });

  it('한도 에러는 템플릿 기준으로 알려 준다', async () => {
    await expect(setup(200).createQuestion(user, 7, question)).rejects.toThrow(
      '템플릿당 200개',
    );
  });
});
