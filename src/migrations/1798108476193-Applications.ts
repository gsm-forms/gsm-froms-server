import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Applications1798108476193 implements MigrationInterface {
  name = 'Applications1798108476193';

  // 중간에 멈춰도 다시 실행되게: FK까지 한 문장 + IF NOT EXISTS
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`application_reviews\` (\`responseId\` char(64) NOT NULL, \`status\` varchar(20) NOT NULL, \`reason\` varchar(1000) NULL, \`reviewedById\` int UNSIGNED NULL, \`reviewedAt\` datetime(3) NOT NULL, PRIMARY KEY (\`responseId\`), CONSTRAINT \`fk_application_reviews_response\` FOREIGN KEY (\`responseId\`) REFERENCES \`form_responses\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_application_reviews_reviewer\` FOREIGN KEY (\`reviewedById\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`application_reviews\``);
  }
}
