import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TemplateRevision1799200000000 implements MigrationInterface {
  name = 'TemplateRevision1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`templates\` ADD \`revision\` int UNSIGNED NOT NULL DEFAULT '1'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`templates\` DROP COLUMN \`revision\``,
    );
  }
}
