import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Publishing1798005807604 implements MigrationInterface {
  name = 'Publishing1798005807604';

  // 중간에 멈춰도 다시 실행되게: 새 테이블은 FK까지 한 문장 + IF NOT EXISTS, forms 변경은 마지막에 한 문장
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_audiences\` (\`formId\` int UNSIGNED NOT NULL, \`type\` varchar(10) NOT NULL, \`grades\` json NULL, \`classes\` json NULL, \`studentIds\` json NOT NULL, \`snapshotAt\` datetime(3) NOT NULL, PRIMARY KEY (\`formId\`), CONSTRAINT \`fk_form_audiences_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_versions\` (\`formId\` int UNSIGNED NOT NULL, \`version\` int UNSIGNED NOT NULL, \`content\` json NOT NULL, \`publishedById\` int UNSIGNED NULL, \`publishedAt\` datetime(3) NOT NULL, PRIMARY KEY (\`formId\`, \`version\`), CONSTRAINT \`fk_form_versions_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_form_versions_publisher\` FOREIGN KEY (\`publishedById\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`visibility\` varchar(10) NOT NULL DEFAULT 'LINK', ADD \`openAt\` datetime(3) NULL, ADD \`closeAt\` datetime(3) NULL, ADD \`allowEdit\` tinyint NOT NULL DEFAULT 0, ADD \`editUntil\` datetime(3) NULL, ADD \`anonymity\` varchar(20) NOT NULL DEFAULT 'NAMED', ADD \`resultVisibility\` varchar(20) NOT NULL DEFAULT 'PRIVATE', ADD INDEX \`idx_forms_status_open\` (\`status\`, \`openAt\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_versions\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_audiences\``);
    await queryRunner.query(
      `ALTER TABLE \`forms\` DROP INDEX \`idx_forms_status_open\`, DROP COLUMN \`visibility\`, DROP COLUMN \`openAt\`, DROP COLUMN \`closeAt\`, DROP COLUMN \`allowEdit\`, DROP COLUMN \`editUntil\`, DROP COLUMN \`anonymity\`, DROP COLUMN \`resultVisibility\``,
    );
  }
}
