import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Logic1797250000000 implements MigrationInterface {
  name = 'Logic1797250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`logic_rules\` (\`formId\` int UNSIGNED NOT NULL, \`id\` varchar(36) NOT NULL, \`sourceQuestionId\` int UNSIGNED NOT NULL, \`operator\` varchar(20) NOT NULL, \`value\` json NOT NULL, \`action\` varchar(20) NOT NULL, \`targetId\` int UNSIGNED NOT NULL, \`combine\` varchar(3) NOT NULL, \`position\` int UNSIGNED NOT NULL, PRIMARY KEY (\`formId\`, \`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`logic_rules\` ADD CONSTRAINT \`fk_logic_rules_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`logic_rules\` DROP FOREIGN KEY \`fk_logic_rules_form\``,
    );
    await queryRunner.query(`DROP TABLE \`logic_rules\``);
  }
}
