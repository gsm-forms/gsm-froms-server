import { MigrationInterface, QueryRunner } from 'typeorm';

export class CanceledApplications1798600000000 implements MigrationInterface {
  name = 'CanceledApplications1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` ADD \`respondentId\` int UNSIGNED NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` ADD \`submittedAt\` datetime(3) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` ADD \`review\` json NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` ADD CONSTRAINT \`fk_canceled_responses_respondent\` FOREIGN KEY (\`respondentId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` DROP FOREIGN KEY \`fk_canceled_responses_respondent\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` DROP COLUMN \`review\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` DROP COLUMN \`submittedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`canceled_responses\` DROP COLUMN \`respondentId\``,
    );
  }
}
