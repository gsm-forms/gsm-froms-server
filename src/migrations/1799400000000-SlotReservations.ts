import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SlotReservations1799400000000 implements MigrationInterface {
  name = 'SlotReservations1799400000000';

  // 중간에 멈춰도 다시 실행되게: 인덱스·FK까지 한 문장 + IF NOT EXISTS
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`slot_reservations\` (\`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`slotId\` int UNSIGNED NOT NULL, INDEX \`idx_slot_reservations_slot\` (\`slotId\`), PRIMARY KEY (\`formId\`, \`userId\`), CONSTRAINT \`fk_slot_reservations_submission\` FOREIGN KEY (\`formId\`, \`userId\`) REFERENCES \`form_submissions\`(\`formId\`, \`userId\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_slot_reservations_slot\` FOREIGN KEY (\`slotId\`) REFERENCES \`form_slots\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`slot_reservations\``);
  }
}
