import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Responses1798007252712 implements MigrationInterface {
  name = 'Responses1798007252712';

  // 중간에 멈춰도 다시 실행되게: FK까지 한 문장 + IF NOT EXISTS
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_responses\` (\`id\` char(64) NOT NULL, \`formId\` int UNSIGNED NOT NULL, \`version\` int UNSIGNED NOT NULL, \`respondentId\` int UNSIGNED NULL, \`answers\` json NOT NULL, \`requestHash\` char(64) NOT NULL, \`submittedAt\` datetime(3) NOT NULL, INDEX \`idx_form_responses_form\` (\`formId\`, \`version\`), PRIMARY KEY (\`id\`), CONSTRAINT \`fk_form_responses_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_form_responses_respondent\` FOREIGN KEY (\`respondentId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_submissions\` (\`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, PRIMARY KEY (\`formId\`, \`userId\`), CONSTRAINT \`fk_form_submissions_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_form_submissions_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_submissions\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_responses\``);
  }
}
