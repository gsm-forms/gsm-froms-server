import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Drafts1798108541453 implements MigrationInterface {
  name = 'Drafts1798108541453';

  // 중간에 멈춰도 다시 실행되게: 테이블은 FK까지 한 문장 + IF NOT EXISTS, 컬럼은 한 문장 + 있으면 건너뜀
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_drafts\` (\`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`answersEncrypted\` mediumtext NOT NULL, \`draftVersion\` int UNSIGNED NOT NULL, \`savedAt\` datetime(3) NOT NULL, INDEX \`idx_form_drafts_saved\` (\`savedAt\`), PRIMARY KEY (\`formId\`, \`userId\`), CONSTRAINT \`fk_form_drafts_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_form_drafts_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`canceled_responses\` (\`id\` char(64) NOT NULL, \`formId\` int UNSIGNED NOT NULL, PRIMARY KEY (\`id\`), CONSTRAINT \`fk_canceled_responses_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    if (!(await queryRunner.hasColumn('form_responses', 'history'))) {
      await queryRunner.query(
        `ALTER TABLE \`form_responses\` ADD \`updatedAt\` datetime(3) NULL, ADD \`history\` json NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('form_responses', 'history')) {
      await queryRunner.query(
        `ALTER TABLE \`form_responses\` DROP COLUMN \`history\`, DROP COLUMN \`updatedAt\``,
      );
    }
    await queryRunner.query(`DROP TABLE IF EXISTS \`canceled_responses\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_drafts\``);
  }
}
