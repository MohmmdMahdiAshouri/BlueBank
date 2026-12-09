import { Entity, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../common/database/base.entity';

@Entity({ tableName: 'enrollments' })
export class Enrollment extends BaseEntity {
  @Property({ type: 'string', length: 11 })
  phoneNumber!: string;
}
