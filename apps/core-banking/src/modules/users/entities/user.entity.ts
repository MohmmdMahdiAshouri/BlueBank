import { type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Enum, OneToOne, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { Enrollment } from '../../enrollments/entities/enrollment.entity';
import { UserStatus } from './user.enums';

@Entity({ tableName: 'users' })
export class User extends BaseEntity {
  [OptionalProps]?: 'status';

  @Property({ type: 'uuid', unique: true, defaultRaw: 'uuidv7()' })
  publicId!: Opt<string>;

  @OneToOne(() => Enrollment, { nullable: true, unique: true, deleteRule: 'restrict' })
  enrollment: Enrollment | null = null;

  @Property({ type: 'string', length: 11, unique: true })
  phoneNumber!: string;

  @Property({ type: 'string', length: 10, unique: true, nullable: true })
  nationalCode: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  firstName: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  lastName: string | null = null;

  @Property({ type: 'date', nullable: true })
  birthDate: string | null = null;

  @Enum({ items: () => UserStatus, default: UserStatus.ACTIVE })
  status: UserStatus = UserStatus.ACTIVE;
}
