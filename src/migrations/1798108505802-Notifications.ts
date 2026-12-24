import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Notifications1798108505802 implements MigrationInterface {
  name = 'Notifications1798108505802';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`notifications\` (\`id\` int UNSIGNED NOT NULL AUTO_INCREMENT, \`userId\` int UNSIGNED NOT NULL, \`type\` varchar(40) NOT NULL, \`title\` varchar(200) NOT NULL, \`body\` varchar(1000) NOT NULL, \`link\` varchar(500) NULL, \`dedupeKey\` varchar(100) NOT NULL, \`readAt\` datetime(3) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE INDEX \`uq_notifications_user_dedupe\` (\`userId\`, \`dedupeKey\`), PRIMARY KEY (\`id\`), CONSTRAINT \`fk_notifications_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS \`notification_settings\` (\`userId\` int UNSIGNED NOT NULL, \`inApp\` tinyint NOT NULL DEFAULT 1, \`discordDm\` tinyint NOT NULL DEFAULT 1, PRIMARY KEY (\`userId\`), CONSTRAINT \`fk_notification_settings_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`notification_settings\``);
    await queryRunner.query(`DROP TABLE IF EXISTS \`notifications\``);
  }
}
