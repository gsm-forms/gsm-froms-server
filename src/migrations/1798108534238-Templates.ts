import { MigrationInterface, QueryRunner } from 'typeorm';

export class Templates1798108534238 implements MigrationInterface {
  name = 'Templates1798108534238';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`templates\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`ownerId\` int UNSIGNED NOT NULL, \`name\` varchar(120) NOT NULL, \`content\` json NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`idx_templates_owner\` (\`ownerId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`templates\` ADD CONSTRAINT \`fk_templates_owner\` FOREIGN KEY (\`ownerId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`templates\` DROP FOREIGN KEY \`fk_templates_owner\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_templates_owner\` ON \`templates\``,
    );
    await queryRunner.query(`DROP TABLE \`templates\``);
  }
}
