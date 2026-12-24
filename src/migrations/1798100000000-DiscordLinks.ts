import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DiscordLinks1798100000000 implements MigrationInterface {
  name = 'DiscordLinks1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`discord_links\` (\`userId\` int UNSIGNED NOT NULL, \`discordId\` varchar(20) NOT NULL, \`linkedAt\` datetime(3) NOT NULL, UNIQUE INDEX \`uq_discord_links_discord_id\` (\`discordId\`), PRIMARY KEY (\`userId\`), CONSTRAINT \`fk_discord_links_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`discord_links\``);
  }
}
