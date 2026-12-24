import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExportSnapshot1798700000000 implements MigrationInterface {
  name = 'ExportSnapshot1798700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`result_exports\` ADD \`snapshot\` json NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`result_exports\` DROP COLUMN \`snapshot\``,
    );
  }
}
