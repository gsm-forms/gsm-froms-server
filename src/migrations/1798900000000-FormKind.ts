import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FormKind1798900000000 implements MigrationInterface {
  name = 'FormKind1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`kind\` varchar(20) NOT NULL DEFAULT 'SURVEY'`,
    );
    // 이미 승인·반려를 한 폼은 신청 폼으로 쓰던 것이라 신청 검토 화면이 사라지지 않게 한다
    await queryRunner.query(
      `UPDATE \`forms\` SET \`kind\` = 'APPLICATION', \`updatedAt\` = \`updatedAt\` WHERE \`id\` IN (SELECT r.\`formId\` FROM \`form_responses\` r JOIN \`application_reviews\` a ON a.\`responseId\` = r.\`id\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`forms\` DROP COLUMN \`kind\``);
  }
}
