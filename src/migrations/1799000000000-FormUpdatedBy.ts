import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FormUpdatedBy1799000000000 implements MigrationInterface {
  name = 'FormUpdatedBy1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`updatedById\` int UNSIGNED NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` DROP COLUMN \`updatedById\``,
    );
  }
}
