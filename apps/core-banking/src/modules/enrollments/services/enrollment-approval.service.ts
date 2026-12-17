import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthProvisioningService } from '../../auth/services/auth-provisioning.service';
import type { RequestClientMeta } from '../../auth/services/auth-session.service';
import { AppException } from '../../../common/exceptions/app.exception';
import type { User } from '../../users/entities/user.entity';
import type { AuthCredential } from '../../auth/entities/auth-credential.entity';
import { EnrollmentStateMachineService } from './enrollment-state-machine.service';
import { Enrollment } from '../entities/enrollment.entity';

@Injectable()
export class EnrollmentApprovalService {
  constructor(
    private readonly em: EntityManager,
    private readonly stateMachine: EnrollmentStateMachineService,
    private readonly authProvisioningService: AuthProvisioningService,
  ) {}

  async approveAndProvision(
    enrollmentPublicId: string,
    clientMeta?: RequestClientMeta,
  ): Promise<{ enrollment: Enrollment; user: User; credential: AuthCredential }> {
    return this.em.transactional(async (txEm) => {
      const enrollment = await txEm.findOne(Enrollment, { publicId: enrollmentPublicId });
      if (!enrollment) {
        throw new AppException(
          'ENROLLMENT_NOT_FOUND',
          HttpStatus.NOT_FOUND,
          'پرونده ثبت‌نام یافت نشد',
        );
      }

      this.stateMachine.approve(enrollment);
      const { user, credential } = await this.authProvisioningService.provisionFromEnrollment(
        enrollment,
        clientMeta,
        txEm,
      );

      return { enrollment, user, credential };
    });
  }
}
