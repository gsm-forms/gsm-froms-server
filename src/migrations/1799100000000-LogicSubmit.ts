import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LogicSubmit1799100000000 implements MigrationInterface {
  name = 'LogicSubmit1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`logic_rules\` MODIFY \`targetId\` int UNSIGNED NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 이전 코드는 SUBMIT 규칙을 다룰 수 없어 되돌리면 지운다
    await queryRunner.query(
      `DELETE FROM \`logic_rules\` WHERE \`targetId\` IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`logic_rules\` MODIFY \`targetId\` int UNSIGNED NOT NULL`,
    );
  }
}
