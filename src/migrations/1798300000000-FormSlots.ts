import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FormSlots1798300000000 implements MigrationInterface {
  name = 'FormSlots1798300000000';

  // 중간에 멈춰도 다시 실행되게: 인덱스·FK까지 한 문장 + IF NOT EXISTS
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`form_slots\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`formId\` int UNSIGNED NOT NULL, \`startAt\` datetime NOT NULL, \`endAt\` datetime NOT NULL, \`capacity\` int UNSIGNED NOT NULL, INDEX \`idx_form_slots_form_start\` (\`formId\`, \`startAt\`), PRIMARY KEY (\`id\`), CONSTRAINT \`fk_form_slots_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_slots\``);
  }
}
