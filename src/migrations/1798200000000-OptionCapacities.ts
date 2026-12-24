import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OptionCapacities1798200000000 implements MigrationInterface {
  name = 'OptionCapacities1798200000000';

  // 중간에 멈춰도 다시 실행되게: FK까지 한 문장 + IF NOT EXISTS
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`option_capacities\` (\`formId\` int UNSIGNED NOT NULL, \`optionId\` char(36) NOT NULL, \`questionId\` int UNSIGNED NOT NULL, \`capacity\` int UNSIGNED NOT NULL, \`waitlist\` tinyint NOT NULL DEFAULT 1, PRIMARY KEY (\`formId\`, \`optionId\`), CONSTRAINT \`fk_option_capacities_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`option_capacities\``);
  }
}
