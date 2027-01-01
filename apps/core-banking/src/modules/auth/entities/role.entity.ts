import { Entity, Property, Unique } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';

@Entity({ tableName: 'roles' })
@Unique({ name: 'roles_code_unique', properties: ['code'] })
export class Role extends BaseEntity {
  @Property({ type: 'string', length: 50 })
  code!: string;

  @Property({ type: 'string', length: 100 })
  title!: string;
}
