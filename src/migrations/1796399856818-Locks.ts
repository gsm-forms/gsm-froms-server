import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Locks1796399856818 implements MigrationInterface {
  name = 'Locks1796399856818';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`locks\` (\`keyHash\` char(64) NOT NULL, \`owner\` varchar(255) NULL, \`fencingToken\` bigint UNSIGNED NOT NULL, \`expiresAt\` datetime(3) NOT NULL, PRIMARY KEY (\`keyHash\`)) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`locks\``);
  }
}
