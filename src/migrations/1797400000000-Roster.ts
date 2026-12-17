import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Roster1797400000000 implements MigrationInterface {
  name = 'Roster1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`roster_students\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`datagsmId\` bigint UNSIGNED NOT NULL, \`name\` varchar(100) NOT NULL, \`studentNumber\` smallint UNSIGNED NULL, \`grade\` tinyint UNSIGNED NULL, \`classNum\` tinyint UNSIGNED NULL, \`active\` tinyint NOT NULL, \`syncedAt\` datetime(3) NOT NULL, UNIQUE INDEX \`uq_roster_students_datagsm_id\` (\`datagsmId\`), INDEX \`idx_roster_students_grade_class\` (\`grade\`, \`classNum\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`roster_syncs\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`state\` varchar(10) NOT NULL, \`startedAt\` datetime(3) NOT NULL, \`finishedAt\` datetime(3) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`roster_syncs\``);
    await queryRunner.query(`DROP TABLE \`roster_students\``);
  }
}
