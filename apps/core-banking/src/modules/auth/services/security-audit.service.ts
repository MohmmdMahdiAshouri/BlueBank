import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable } from '@nestjs/common';
import { SecurityAuditEventType } from '../entities/auth.enums';
import { SecurityAuditLog } from '../entities/security-audit-log.entity';

export interface RecordSecurityAuditInput {
  userId?: string | null;
  sessionId?: string | null;
  eventType: SecurityAuditEventType;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class SecurityAuditService {
  constructor(private readonly em: EntityManager) {}

  stage(input: RecordSecurityAuditInput, em: EntityManager = this.em): SecurityAuditLog {
    return em.create(SecurityAuditLog, {
      userId: input.userId ?? null,
      sessionId: input.sessionId ?? null,
      eventType: input.eventType,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      requestId: input.requestId ?? null,
      metadata: input.metadata ?? null,
    });
  }

  async record(input: RecordSecurityAuditInput, em: EntityManager = this.em): Promise<void> {
    this.stage(input, em);
    await em.flush();
  }
}
