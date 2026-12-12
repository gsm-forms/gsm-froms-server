import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Forms1797081007765 implements MigrationInterface {
  name = 'Forms1797081007765';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`forms\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`title\` varchar(120) NOT NULL, \`description\` varchar(5000) NULL, \`status\` varchar(20) NOT NULL DEFAULT 'DRAFT', \`revision\` int UNSIGNED NOT NULL DEFAULT '1', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`form_members\` (\`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`role\` varchar(20) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`idx_form_members_user\` (\`userId\`), PRIMARY KEY (\`formId\`, \`userId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_members\` ADD CONSTRAINT \`fk_form_members_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_members\` ADD CONSTRAINT \`fk_form_members_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`form_members\` DROP FOREIGN KEY \`fk_form_members_user\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_members\` DROP FOREIGN KEY \`fk_form_members_form\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_form_members_user\` ON \`form_members\``,
    );
    await queryRunner.query(`DROP TABLE \`form_members\``);
    await queryRunner.query(`DROP TABLE \`forms\``);
  }
}
