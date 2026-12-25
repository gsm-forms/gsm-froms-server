import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ReminderSentAt1798800000000 implements MigrationInterface {
  name = 'ReminderSentAt1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` ADD \`sentAt\` datetime(3) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`reminder_recipients\` DROP COLUMN \`sentAt\``,
    );
  }
}
