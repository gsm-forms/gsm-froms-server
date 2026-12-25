import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // 모든 파일이 같은 DB를 쓰고 명단 동기화 기록을 '최신 행'으로 읽어서, 병렬로 돌리면 서로 간섭한다
    fileParallelism: false,
    // .env에 키가 있어도 서버 시작 시 자동 동기화가 실제 DataGSM을 부르지 않게 비운다
    env: { DATAGSM_OPENAPI_KEY: '' },
  },
});
