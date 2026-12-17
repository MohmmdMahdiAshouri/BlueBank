import { type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Index, OneToOne, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { User } from '../../users/entities/user.entity';

@Entity({ tableName: 'auth_credentials' })
export class AuthCredential extends BaseEntity {
  [OptionalProps]?: 'failedLoginAttempts';

  @OneToOne(() => User, { unique: true, deleteRule: 'restrict' })
  user!: User;

  @Property({ type: 'string', length: 30, unique: true })
  username!: string;

  @Property({ type: 'string', length: 11, unique: true })
  @Index({ name: 'auth_credentials_phone_number_index' })
  phoneNumber!: string;

  @Property({ type: 'text' })
  passwordHash!: string;

  @Property({ type: 'datetime', nullable: true })
  passwordUpdatedAt: Date | null = null;

  @Property({ type: 'integer', default: 0 })
  failedLoginAttempts: Opt<number> = 0;

  @Property({ type: 'datetime', nullable: true })
  lockedUntil: Date | null = null;
}
