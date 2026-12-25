import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    // 파일마다 앱 모듈을 다시 읽지 않아 빠르다. 설정은 AppModule을 처음 import할 때 한 번만 읽으므로
    // 테스트 파일에서 process.env를 바꾸지 말고 아래 env에 넣는다. 전역을 바꾼 테스트는 되돌려 놓는다
    isolate: false,
    env: {
      DATAGSM_OPENAPI_KEY: '',
      OPERATOR_EMAILS: 'reports-operator@gsm.hs.kr',
      DISCORD_CLIENT_ID: 'discord-client',
      DISCORD_CLIENT_SECRET: 'discord-secret',
      DISCORD_REDIRECT_URI:
        'http://localhost:3000/api/v1/users/me/discord/callback',
      DISCORD_BOT_TOKEN: 'bot-token',
      DISCORD_GUILD_ID: '1000',
      STORAGE_DIR: mkdtempSync(join(tmpdir(), 'gsm-e2e-')),
    },
  },
});
