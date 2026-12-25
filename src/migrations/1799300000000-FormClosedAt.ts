import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FormClosedAt1799300000000 implements MigrationInterface {
  name = 'FormClosedAt1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`closedAt\` datetime(3) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`forms\` DROP COLUMN \`closedAt\``);
  }
}
