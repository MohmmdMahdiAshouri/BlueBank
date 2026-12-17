import { type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Enum, Index, ManyToOne, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { EnrollmentStatus, EnrollmentStep } from './enrollment.enums';
import { Occupation } from './occupation.entity';

@Entity({ tableName: 'enrollments' })
@Index({
  name: 'enrollments_phone_number_active_unique',
  expression: `create unique index "enrollments_phone_number_active_unique" on "enrollments" ("phone_number") where status <> 'EXPIRED'`,
})
@Index({
  name: 'enrollments_national_code_active_unique',
  expression: `create unique index "enrollments_national_code_active_unique" on "enrollments" ("national_code") where national_code is not null and status <> 'EXPIRED'`,
})
@Index({
  name: 'enrollments_username_active_unique',
  expression: `create unique index "enrollments_username_active_unique" on "enrollments" ("username") where username is not null and status <> 'EXPIRED'`,
})
export class Enrollment extends BaseEntity {
  [OptionalProps]?: 'status' | 'currentStep';

  @Property({ type: 'uuid', unique: true, defaultRaw: 'uuidv7()' })
  publicId!: Opt<string>;

  @Property({ type: 'string', length: 11 })
  phoneNumber!: string;

  @Property({ type: 'datetime', defaultRaw: "now() + interval '1 day'" })
  expiresAt!: Opt<Date>;

  @Enum({ items: () => EnrollmentStatus, default: EnrollmentStatus.INITIAL })
  status: EnrollmentStatus = EnrollmentStatus.INITIAL;

  @Enum({ items: () => EnrollmentStep, default: EnrollmentStep.NATIONAL_CODE })
  currentStep: EnrollmentStep = EnrollmentStep.NATIONAL_CODE;

  @Property({ version: true, type: 'integer' })
  version!: Opt<number>;

  @Property({ type: 'string', length: 10, nullable: true })
  nationalCode: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  firstName: string | null = null;

  @Property({ type: 'string', length: 50, nullable: true })
  lastName: string | null = null;

  @Property({ type: 'date', nullable: true })
  birthDate: string | null = null;

  @Property({ type: 'string', length: 20, nullable: true })
  referralCode: string | null = null;

  @Property({ type: 'string', length: 30, nullable: true })
  username: string | null = null;

  @Property({ type: 'text', nullable: true })
  passwordHash: string | null = null;

  @ManyToOne(() => Occupation, { nullable: true, deleteRule: 'restrict' })
  occupation: Occupation | null = null;

  @Property({ type: 'string', length: 500, nullable: true })
  videoKey: string | null = null;
}
