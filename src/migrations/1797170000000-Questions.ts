import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Questions1797170000000 implements MigrationInterface {
  name = 'Questions1797170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`form_sections\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`title\` varchar(120) NOT NULL, \`description\` varchar(5000) NULL, \`position\` int UNSIGNED NOT NULL, INDEX \`idx_form_sections_form\` (\`formId\`, \`position\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`questions\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`sectionId\` int UNSIGNED NOT NULL, \`type\` varchar(20) NOT NULL, \`title\` varchar(500) NOT NULL, \`description\` varchar(5000) NULL, \`required\` tinyint NOT NULL DEFAULT 0, \`options\` json NULL, \`rows\` json NULL, \`validation\` json NULL, \`position\` int UNSIGNED NOT NULL, INDEX \`idx_questions_section\` (\`sectionId\`, \`position\`), INDEX \`idx_questions_form\` (\`formId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_sections\` ADD CONSTRAINT \`fk_form_sections_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`questions\` ADD CONSTRAINT \`fk_questions_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`questions\` ADD CONSTRAINT \`fk_questions_section\` FOREIGN KEY (\`sectionId\`) REFERENCES \`form_sections\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`questions\` DROP FOREIGN KEY \`fk_questions_section\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`questions\` DROP FOREIGN KEY \`fk_questions_form\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_sections\` DROP FOREIGN KEY \`fk_form_sections_form\``,
    );
    await queryRunner.query(`DROP TABLE \`questions\``);
    await queryRunner.query(`DROP TABLE \`form_sections\``);
  }
}
