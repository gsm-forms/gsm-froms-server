import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VoteMode1798400000000 implements MigrationInterface {
  name = 'VoteMode1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`forms\` ADD \`voteMode\` tinyint NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`forms\` DROP COLUMN \`voteMode\``);
  }
}
