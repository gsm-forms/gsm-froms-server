import { MigrationInterface, QueryRunner } from 'typeorm';

export class DataGsmTokens1796395874742 implements MigrationInterface {
  name = 'DataGsmTokens1796395874742';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`datagsm_tokens\` (\`userId\` int UNSIGNED NOT NULL, \`refreshTokenEncrypted\` text NOT NULL, \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`userId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`datagsm_tokens\` ADD CONSTRAINT \`FK_38d661c37a3673b16083643e92d\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`datagsm_tokens\` DROP FOREIGN KEY \`FK_38d661c37a3673b16083643e92d\``,
    );
    await queryRunner.query(`DROP TABLE \`datagsm_tokens\``);
  }
}
