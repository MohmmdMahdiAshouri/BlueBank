import { type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Enum, Index, ManyToOne, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { User } from '../../users/entities/user.entity';
import { AuthSessionStatus } from './auth.enums';

@Entity({ tableName: 'auth_sessions' })
@Index({ name: 'auth_sessions_user_status_index', properties: ['user', 'status'] })
@Index({ name: 'auth_sessions_family_status_index', properties: ['familyId', 'status'] })
export class AuthSession extends BaseEntity {
  [OptionalProps]?: 'status';

  @Property({ type: 'uuid', unique: true, defaultRaw: 'uuidv7()' })
  sid!: Opt<string>;

  @ManyToOne(() => User, { deleteRule: 'restrict' })
  user!: User;

  @Property({ type: 'uuid' })
  @Index({ name: 'auth_sessions_family_id_index' })
  familyId!: string;

  @Property({ type: 'uuid', nullable: true })
  parentSid: string | null = null;

  @Property({ type: 'string', length: 64, unique: true })
  refreshTokenHash!: string;

  @Property({ type: 'string', length: 64 })
  @Index({ name: 'auth_sessions_dpop_jkt_index' })
  dpopJkt!: string;

  @Property({ type: 'string', length: 512, nullable: true })
  userAgent: string | null = null;

  @Property({ type: 'string', length: 45 })
  ipAddress!: string;

  @Enum({ items: () => AuthSessionStatus, default: AuthSessionStatus.ACTIVE })
  status: AuthSessionStatus = AuthSessionStatus.ACTIVE;

  @Property({ type: 'datetime' })
  @Index({ name: 'auth_sessions_expires_at_index' })
  expiresAt!: Date;

  @Property({ type: 'datetime', nullable: true })
  rotatedAt: Date | null = null;

  @Property({ type: 'datetime', nullable: true })
  revokedAt: Date | null = null;

  @Property({ type: 'string', length: 100, nullable: true })
  revokedReason: string | null = null;
}
