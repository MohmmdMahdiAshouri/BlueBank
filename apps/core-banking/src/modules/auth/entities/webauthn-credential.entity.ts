import { BigIntType, type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Index, ManyToOne, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { User } from '../../users/entities/user.entity';

@Entity({ tableName: 'webauthn_credentials' })
export class WebAuthnCredential extends BaseEntity {
  [OptionalProps]?: 'counter' | 'transports' | 'deviceType' | 'backedUp';

  @ManyToOne(() => User, { deleteRule: 'restrict' })
  @Index({ name: 'webauthn_credentials_user_id_index' })
  user!: User;

  @Property({ type: 'text', unique: true })
  credentialId!: string;

  @Property({ type: 'blob' })
  publicKey!: Buffer;

  @Property({ type: new BigIntType('number'), default: 0 })
  counter: Opt<number> = 0;

  @Property({ type: 'json' })
  transports: Opt<string[]> = [];

  @Property({ type: 'string', length: 32, default: 'singleDevice' })
  deviceType: Opt<string> = 'singleDevice';

  @Property({ type: 'boolean', default: false })
  backedUp: Opt<boolean> = false;

  @Property({ type: 'string', length: 36, nullable: true })
  aaguid: string | null = null;

  @Property({ type: 'string', length: 100 })
  deviceName!: string;

  @Property({ type: 'datetime', nullable: true })
  revokedAt: Date | null = null;

  @Property({ type: 'datetime', nullable: true })
  lastUsedAt: Date | null = null;
}
