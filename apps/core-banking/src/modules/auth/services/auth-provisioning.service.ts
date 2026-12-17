import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { Enrollment } from '../../enrollments/entities/enrollment.entity';
import { EnrollmentStatus } from '../../enrollments/entities/enrollment.enums';
import { User } from '../../users/entities/user.entity';
import { UserStatus } from '../../users/entities/user.enums';
import { AuthCredential } from '../entities/auth-credential.entity';
import { SecurityAuditEventType } from '../entities/auth.enums';
import type { RequestClientMeta } from './auth-session.service';
import { SecurityAuditService } from './security-audit.service';

@Injectable()
export class AuthProvisioningService {
  constructor(
    private readonly em: EntityManager,
    private readonly securityAuditService: SecurityAuditService,
  ) {}

  async isUsernameTaken(username: string, em: EntityManager = this.em): Promise<boolean> {
    const normalized = username.trim().toLowerCase();
    const existing = await em.findOne(AuthCredential, { username: normalized });
    return existing !== null;
  }

  async isPhoneNumberRegistered(
    phoneNumber: string,
    em: EntityManager = this.em,
  ): Promise<boolean> {
    const existing = await em.findOne(User, { phoneNumber });
    return existing !== null;
  }

  async provisionFromEnrollment(
    enrollment: Enrollment,
    clientMeta?: RequestClientMeta,
    externalEm?: EntityManager,
  ): Promise<{ user: User; credential: AuthCredential }> {
    if (enrollment.status !== EnrollmentStatus.APPROVED) {
      throw new AppException(
        'ENROLLMENT_NOT_APPROVED',
        HttpStatus.CONFLICT,
        'پرونده ثبت‌نام هنوز تایید نهایی نشده است',
      );
    }

    if (!enrollment.username || !enrollment.passwordHash) {
      throw new AppException(
        'ENROLLMENT_CREDENTIALS_INCOMPLETE',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'نام کاربری یا رمز عبور در پرونده ثبت‌نام تکمیل نشده است',
      );
    }

    const normalizedUsername = enrollment.username.trim().toLowerCase();
    const passwordHash = enrollment.passwordHash;

    const executeProvisioning = async (
      txEm: EntityManager,
    ): Promise<{ user: User; credential: AuthCredential }> => {
      const existingUser = await txEm.findOne(User, {
        $or: [{ enrollment }, { phoneNumber: enrollment.phoneNumber }],
      });
      if (existingUser) {
        throw new AppException(
          'USER_ALREADY_PROVISIONED',
          HttpStatus.CONFLICT,
          'حساب کاربری برای این شماره یا پرونده ثبت‌نام قبلاً ایجاد شده است',
        );
      }

      const existingCredential = await txEm.findOne(AuthCredential, {
        $or: [{ username: normalizedUsername }, { phoneNumber: enrollment.phoneNumber }],
      });
      if (existingCredential) {
        throw new AppException(
          'CREDENTIAL_ALREADY_EXISTS',
          HttpStatus.CONFLICT,
          'نام کاربری یا شماره موبایل قبلاً ثبت شده است',
        );
      }

      const user = txEm.create(User, {
        enrollment,
        phoneNumber: enrollment.phoneNumber,
        nationalCode: enrollment.nationalCode,
        firstName: enrollment.firstName,
        lastName: enrollment.lastName,
        birthDate: enrollment.birthDate,
        status: UserStatus.ACTIVE,
      });

      const credential = txEm.create(AuthCredential, {
        user,
        username: normalizedUsername,
        phoneNumber: enrollment.phoneNumber,
        passwordHash,
        passwordUpdatedAt: new Date(),
      });

      await txEm.flush();

      await this.securityAuditService.record(
        {
          userId: user.id,
          eventType: SecurityAuditEventType.ACCOUNT_PROVISIONED,
          ipAddress: clientMeta?.ipAddress ?? null,
          userAgent: clientMeta?.userAgent ?? null,
          requestId: clientMeta?.requestId ?? null,
          metadata: {
            enrollmentPublicId: enrollment.publicId,
            userPublicId: user.publicId,
          },
        },
        txEm,
      );

      return { user, credential };
    };

    if (externalEm) {
      return executeProvisioning(externalEm);
    }

    return this.em.transactional(executeProvisioning);
  }
}
