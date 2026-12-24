import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UserStudentId1798500000000 implements MigrationInterface {
  name = 'UserStudentId1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`users\` ADD \`datagsmStudentId\` bigint UNSIGNED NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`users\` DROP COLUMN \`datagsmStudentId\``,
    );
  }
}
