import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Enrollment } from './entities/enrollment.entity';
import { EnrollmentStateMachineService } from './enrollment-state-machine.service';
import { EnrollmentsController } from './enrollments.controller';
import { EnrollmentsService } from './enrollments.service';

@Module({
  imports: [MikroOrmModule.forFeature([Enrollment])],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService, EnrollmentStateMachineService],
  exports: [EnrollmentsService, EnrollmentStateMachineService],
})
export class EnrollmentsModule {}
