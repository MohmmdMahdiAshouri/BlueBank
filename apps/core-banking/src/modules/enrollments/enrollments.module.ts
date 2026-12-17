import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../../common/storage/storage.module';
import { EnrollmentApprovalService } from './services/enrollment-approval.service';
import { EnrollmentStateMachineService } from './services/enrollment-state-machine.service';
import { EnrollmentsController } from './controllers/enrollments.controller';
import { EnrollmentsService } from './services/enrollments.service';
import { Enrollment } from './entities/enrollment.entity';
import { Occupation } from './entities/occupation.entity';

@Module({
  imports: [MikroOrmModule.forFeature([Enrollment, Occupation]), AuthModule, StorageModule],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService, EnrollmentStateMachineService, EnrollmentApprovalService],
  exports: [EnrollmentsService, EnrollmentStateMachineService, EnrollmentApprovalService],
})
export class EnrollmentsModule {}
