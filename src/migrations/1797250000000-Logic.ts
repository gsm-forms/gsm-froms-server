import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Logic1797250000000 implements MigrationInterface {
  name = 'Logic1797250000000';

  // FK를 CREATE TABLE 안에 둔다: MySQL DDL은 문장마다 커밋돼서, 나눠 두면 중간에 멈췄을 때 FK 없는 테이블만 남는다
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`logic_rules\` (\`formId\` int UNSIGNED NOT NULL, \`id\` varchar(36) COLLATE utf8mb4_0900_bin NOT NULL, \`sourceQuestionId\` int UNSIGNED NOT NULL, \`operator\` varchar(20) NOT NULL, \`value\` json NOT NULL, \`action\` varchar(20) NOT NULL, \`targetId\` int UNSIGNED NOT NULL, \`combine\` varchar(3) NOT NULL, \`position\` int UNSIGNED NOT NULL, PRIMARY KEY (\`formId\`, \`id\`), CONSTRAINT \`fk_logic_rules_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`logic_rules\``);
  }
}
