import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../../common/storage/storage.module';
import { EnrollmentApprovalService } from './enrollment-approval.service';
import { EnrollmentStateMachineService } from './enrollment-state-machine.service';
import { EnrollmentsController } from './enrollments.controller';
import { EnrollmentsService } from './enrollments.service';
import { Enrollment } from './entities/enrollment.entity';
import { Occupation } from './entities/occupation.entity';

@Module({
  imports: [MikroOrmModule.forFeature([Enrollment, Occupation]), AuthModule, StorageModule],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService, EnrollmentStateMachineService, EnrollmentApprovalService],
  exports: [EnrollmentsService, EnrollmentStateMachineService, EnrollmentApprovalService],
})
export class EnrollmentsModule {}
