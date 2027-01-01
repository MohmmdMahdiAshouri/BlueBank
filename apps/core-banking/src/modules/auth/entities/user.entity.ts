import { Collection, type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Enum, ManyToMany, Property, Unique } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { Role } from './role.entity';
import { UserStatus } from './user.enums';

@Entity({ tableName: 'users' })
@Unique({ name: 'users_public_id_unique', properties: ['publicId'] })
@Unique({ name: 'users_username_unique', properties: ['username'] })
@Unique({ name: 'users_phone_number_unique', properties: ['phoneNumber'] })
@Unique({ name: 'users_national_code_unique', properties: ['nationalCode'] })
export class User extends BaseEntity {
  [OptionalProps]?: 'status';

  @Property({ type: 'uuid', defaultRaw: 'uuidv7()' })
  publicId!: Opt<string>;

  @Property({ type: 'string', length: 30 })
  username!: string;

  @Property({ type: 'string', length: 11 })
  phoneNumber!: string;

  @Property({ type: 'text' })
  passwordHash!: string;

  @Property({ type: 'string', length: 10, nullable: true })
  nationalCode: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  firstName: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  lastName: string | null = null;

  @Property({ type: 'date', nullable: true })
  birthDate: string | null = null;

  @Property({ type: 'datetime', nullable: true })
  lastLoginAt: Date | null = null;

  @Enum({ items: () => UserStatus, default: UserStatus.ACTIVE })
  status: UserStatus = UserStatus.ACTIVE;

  @ManyToMany({
    entity: () => Role,
    owner: true,
    pivotTable: 'user_roles',
    joinColumn: 'user_id',
    inverseJoinColumn: 'role_id',
    deleteRule: 'no action',
    updateRule: 'no action',
    index: 'user_roles_role_id_index',
  })
  roles = new Collection<Role>(this);
}
