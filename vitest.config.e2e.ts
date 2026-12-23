import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // 모든 파일이 같은 DB를 쓰고 명단 동기화 기록을 '최신 행'으로 읽어서, 병렬로 돌리면 서로 간섭한다
    fileParallelism: false,
  },
});
