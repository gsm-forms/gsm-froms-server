import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropDrafts1799600000000 implements MigrationInterface {
  name = 'DropDrafts1799600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`form_drafts\``);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`form_drafts\` (\`formId\` int UNSIGNED NOT NULL, \`userId\` int UNSIGNED NOT NULL, \`answersEncrypted\` mediumtext NOT NULL, \`draftVersion\` int UNSIGNED NOT NULL, \`savedAt\` datetime(3) NOT NULL, INDEX \`idx_form_drafts_saved\` (\`savedAt\`), PRIMARY KEY (\`formId\`, \`userId\`), CONSTRAINT \`fk_form_drafts_form\` FOREIGN KEY (\`formId\`) REFERENCES \`forms\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT \`fk_form_drafts_user\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }
}
