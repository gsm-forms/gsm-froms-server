import { MigrationInterface, QueryRunner } from 'typeorm';

export class OidcStates1796397033538 implements MigrationInterface {
  name = 'OidcStates1796397033538';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`oidc_states\` (\`state\` varchar(64) NOT NULL, \`provider\` varchar(50) NOT NULL, \`nonce\` varchar(64) NULL, \`codeVerifier\` varchar(128) NOT NULL, \`redirectTo\` varchar(2048) NULL, \`link\` json NULL, \`createdAt\` datetime(3) NOT NULL, \`expiresAt\` datetime(3) NOT NULL, INDEX \`idx_oidc_states_expires_at\` (\`expiresAt\`), PRIMARY KEY (\`state\`)) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`idx_oidc_states_expires_at\` ON \`oidc_states\``,
    );
    await queryRunner.query(`DROP TABLE \`oidc_states\``);
  }
}
