import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1796363299491 implements MigrationInterface {
  name = 'Init1796363299491';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`users\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`datagsmId\` bigint UNSIGNED NOT NULL, \`email\` varchar(255) NOT NULL, \`status\` varchar(20) NOT NULL, \`objectType\` varchar(20) NULL, \`name\` varchar(100) NULL, \`studentRole\` varchar(40) NULL, \`studentNumber\` smallint UNSIGNED NULL, \`grade\` tinyint UNSIGNED NULL, \`classNum\` tinyint UNSIGNED NULL, \`syncedAt\` datetime(3) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`uq_users_datagsm_id\` (\`datagsmId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`sessions\` (\`tokenHash\` char(64) NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`expiresAt\` datetime(3) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`idx_sessions_expires_at\` (\`expiresAt\`), PRIMARY KEY (\`tokenHash\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`sessions\` ADD CONSTRAINT \`FK_57de40bc620f456c7311aa3a1e6\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`sessions\` DROP FOREIGN KEY \`FK_57de40bc620f456c7311aa3a1e6\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_sessions_expires_at\` ON \`sessions\``,
    );
    await queryRunner.query(`DROP TABLE \`sessions\``);
    await queryRunner.query(`DROP INDEX \`uq_users_datagsm_id\` ON \`users\``);
    await queryRunner.query(`DROP TABLE \`users\``);
  }
}
