import { MigrationInterface, QueryRunner } from 'typeorm';

export class FormReports1798108556892 implements MigrationInterface {
  name = 'FormReports1798108556892';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`form_reports\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`reporterId\` int UNSIGNED NULL, \`reason\` varchar(20) NOT NULL, \`detail\` varchar(2000) NULL, \`status\` varchar(20) NOT NULL DEFAULT 'PENDING', \`note\` varchar(1000) NULL, \`handledById\` int UNSIGNED NULL, \`handledAt\` datetime(3) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`idx_form_reports_status\` (\`status\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` ADD CONSTRAINT \`fk_form_reports_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` ADD CONSTRAINT \`fk_form_reports_reporter\` FOREIGN KEY (\`reporterId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` ADD CONSTRAINT \`fk_form_reports_handler\` FOREIGN KEY (\`handledById\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` DROP FOREIGN KEY \`fk_form_reports_handler\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` DROP FOREIGN KEY \`fk_form_reports_reporter\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_reports\` DROP FOREIGN KEY \`fk_form_reports_form\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_form_reports_status\` ON \`form_reports\``,
    );
    await queryRunner.query(`DROP TABLE \`form_reports\``);
  }
}
