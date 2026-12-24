import { MigrationInterface, QueryRunner } from 'typeorm';

export class Files1798108706901 implements MigrationInterface {
  name = 'Files1798108706901';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`files\` (\`id\` char(36) NOT NULL, \`formId\` int UNSIGNED NULL, \`questionId\` int UNSIGNED NULL, \`uploaderId\` int UNSIGNED NULL, \`responseId\` char(64) NULL, \`name\` varchar(255) NOT NULL, \`size\` int UNSIGNED NOT NULL, \`createdAt\` datetime(3) NOT NULL, INDEX \`idx_files_form\` (\`formId\`, \`questionId\`, \`uploaderId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`coverFileId\` char(36) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`files\` ADD CONSTRAINT \`fk_files_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`files\` ADD CONSTRAINT \`fk_files_uploader\` FOREIGN KEY (\`uploaderId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`files\` ADD CONSTRAINT \`fk_files_response\` FOREIGN KEY (\`responseId\`) REFERENCES \`form_responses\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`files\` DROP FOREIGN KEY \`fk_files_response\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`files\` DROP FOREIGN KEY \`fk_files_uploader\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`files\` DROP FOREIGN KEY \`fk_files_form\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`forms\` DROP COLUMN \`coverFileId\``,
    );
    await queryRunner.query(`DROP INDEX \`idx_files_form\` ON \`files\``);
    await queryRunner.query(`DROP TABLE \`files\``);
  }
}
