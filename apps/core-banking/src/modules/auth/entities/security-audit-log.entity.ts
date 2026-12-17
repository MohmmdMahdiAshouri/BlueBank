import { BigIntType } from '@mikro-orm/core';
import { Entity, Enum, Index, Property } from '@mikro-orm/decorators/legacy';
import { BaseEntity } from '../../../common/database/base.entity';
import { SecurityAuditEventType } from './auth.enums';

@Entity({ tableName: 'security_audit_logs' })
export class SecurityAuditLog extends BaseEntity {
  @Property({ type: new BigIntType('string'), nullable: true })
  @Index({ name: 'security_audit_logs_user_id_index' })
  userId: string | null = null;

  @Property({ type: 'uuid', nullable: true })
  @Index({ name: 'security_audit_logs_session_id_index' })
  sessionId: string | null = null;

  @Enum({ items: () => SecurityAuditEventType })
  @Index({ name: 'security_audit_logs_event_type_index' })
  eventType!: SecurityAuditEventType;

  @Property({ type: 'string', length: 45, nullable: true })
  ipAddress: string | null = null;

  @Property({ type: 'string', length: 512, nullable: true })
  userAgent: string | null = null;

  @Property({ type: 'string', length: 64, nullable: true })
  requestId: string | null = null;

  @Property({ type: 'json', nullable: true })
  metadata: Record<string, unknown> | null = null;
}
