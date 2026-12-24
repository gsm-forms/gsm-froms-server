import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// 계정 하나에 Discord 하나, Discord 하나에 계정 하나
@Entity('discord_links')
@Unique('uq_discord_links_discord_id', ['discordId'])
export class DiscordLink {
  @PrimaryColumn({ type: 'int', unsigned: true })
  userId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'fk_discord_links_user',
  })
  user: Relation<User>;

  // snowflake. 응답에 담지 않는다
  @Column({ type: 'varchar', length: 20 })
  discordId: string;

  @Column({ type: 'datetime', precision: 3 })
  linkedAt: Date;
}
