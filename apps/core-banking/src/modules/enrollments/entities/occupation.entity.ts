import { type Opt, OptionalProps } from '@mikro-orm/core';
import { Entity, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';

@Entity({ tableName: 'occupations' })
export class Occupation extends BaseEntity {
  [OptionalProps]?: 'sortOrder' | 'isActive';

  @Property({ type: 'string', length: 64, unique: true })
  code!: string;

  @Property({ type: 'string', length: 100, unique: true })
  title!: string;

  @Property({ type: 'string', length: 64 })
  category!: string;

  @Property({ type: 'integer', default: 0 })
  sortOrder: Opt<number> = 0;

  @Property({ type: 'boolean', default: true })
  isActive: Opt<boolean> = true;
}
