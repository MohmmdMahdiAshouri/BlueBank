import { BigIntType, type Opt } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';

@Entity({ abstract: true })
export abstract class BaseEntity {
  @PrimaryKey({ type: new BigIntType('string') })
  id!: Opt<string>;

  @Property({ type: 'datetime', onCreate: () => new Date() })
  createdAt!: Opt<Date>;

  @Property({
    type: 'datetime',
    nullable: true,
    onCreate: () => null,
    onUpdate: () => new Date(),
  })
  updatedAt!: Date | null;

  @Property({ type: new BigIntType('string'), nullable: true, onCreate: () => null })
  createdBy!: string | null;

  @Property({
    type: new BigIntType('string'),
    nullable: true,
    onCreate: () => null,
    onUpdate: () => null,
  })
  updatedBy!: string | null;
}
