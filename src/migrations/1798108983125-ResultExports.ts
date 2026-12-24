import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ResultExports1798108983125 implements MigrationInterface {
  name = 'ResultExports1798108983125';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`result_exports\` (\`id\` char(36) NOT NULL, \`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`format\` varchar(4) NOT NULL, \`columns\` json NULL, \`filter\` json NULL, \`named\` tinyint NOT NULL, \`createdAt\` datetime(3) NOT NULL, \`expiresAt\` datetime(3) NOT NULL, \`downloadedAt\` datetime(3) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`resultPublishAt\` datetime(3) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` DROP COLUMN \`resultPublishAt\``,
    );
    await queryRunner.query(`DROP TABLE \`result_exports\``);
  }
}
