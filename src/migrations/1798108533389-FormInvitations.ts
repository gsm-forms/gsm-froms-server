import { MigrationInterface, QueryRunner } from 'typeorm';

export class FormInvitations1798108533389 implements MigrationInterface {
  name = 'FormInvitations1798108533389';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`form_invitations\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`studentId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NULL, \`role\` varchar(20) NOT NULL, \`status\` varchar(10) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`idx_form_invitations_student\` (\`studentId\`, \`status\`), UNIQUE INDEX \`uq_form_invitations_form_student\` (\`formId\`, \`studentId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` ADD CONSTRAINT \`fk_form_invitations_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` ADD CONSTRAINT \`fk_form_invitations_student\` FOREIGN KEY (\`studentId\`) REFERENCES \`roster_students\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` ADD CONSTRAINT \`fk_form_invitations_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` DROP FOREIGN KEY \`fk_form_invitations_user\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` DROP FOREIGN KEY \`fk_form_invitations_student\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`form_invitations\` DROP FOREIGN KEY \`fk_form_invitations_form\``,
    );
    await queryRunner.query(
      `DROP INDEX \`uq_form_invitations_form_student\` ON \`form_invitations\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_form_invitations_student\` ON \`form_invitations\``,
    );
    await queryRunner.query(`DROP TABLE \`form_invitations\``);
  }
}
