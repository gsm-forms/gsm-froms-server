import { MigrationInterface, QueryRunner } from 'typeorm';

export class Reminders1798108630493 implements MigrationInterface {
  name = 'Reminders1798108630493';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`reminder_campaigns\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`type\` varchar(10) NOT NULL, \`status\` varchar(10) NOT NULL, \`willSend\` int UNSIGNED NOT NULL, \`idempotencyKey\` char(36) NULL, \`createdAt\` datetime(3) NOT NULL, UNIQUE INDEX \`uq_reminder_campaigns_key\` (\`formId\`, \`idempotencyKey\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`reminder_recipients\` (\`campaignId\` int UNSIGNED NOT NULL, \`studentId\` int UNSIGNED NOT NULL, \`status\` varchar(12) NOT NULL, \`reason\` varchar(20) NULL, \`attempts\` tinyint UNSIGNED NOT NULL DEFAULT 0, INDEX \`idx_reminder_recipients_student\` (\`studentId\`), PRIMARY KEY (\`campaignId\`, \`studentId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`reminder_schedules\` (\`formId\` int UNSIGNED NOT NULL, \`enabled\` tinyint NOT NULL, \`sendAt\` datetime(3) NULL, PRIMARY KEY (\`formId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_campaigns\` ADD CONSTRAINT \`fk_reminder_campaigns_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` ADD CONSTRAINT \`fk_reminder_recipients_campaign\` FOREIGN KEY (\`campaignId\`) REFERENCES \`reminder_campaigns\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` ADD CONSTRAINT \`fk_reminder_recipients_student\` FOREIGN KEY (\`studentId\`) REFERENCES \`roster_students\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_schedules\` ADD CONSTRAINT \`fk_reminder_schedules_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`reminder_schedules\` DROP FOREIGN KEY \`fk_reminder_schedules_form\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` DROP FOREIGN KEY \`fk_reminder_recipients_student\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` DROP FOREIGN KEY \`fk_reminder_recipients_campaign\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`reminder_campaigns\` DROP FOREIGN KEY \`fk_reminder_campaigns_form\``,
    );
    await queryRunner.query(`DROP TABLE \`reminder_schedules\``);
    await queryRunner.query(
      `DROP INDEX \`idx_reminder_recipients_student\` ON \`reminder_recipients\``,
    );
    await queryRunner.query(`DROP TABLE \`reminder_recipients\``);
    await queryRunner.query(
      `DROP INDEX \`uq_reminder_campaigns_key\` ON \`reminder_campaigns\``,
    );
    await queryRunner.query(`DROP TABLE \`reminder_campaigns\``);
  }
}
