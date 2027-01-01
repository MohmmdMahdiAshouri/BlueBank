import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { StorageModule } from '../../common/storage/storage.module';
import { EnrollmentStateMachineService } from './services/enrollment-state-machine.service';
import { EnrollmentsController } from './enrollments.controller';
import { EnrollmentsService } from './services/enrollments.service';
import { Enrollment } from './entities/enrollment.entity';
import { Occupation } from './entities/occupation.entity';

@Module({
  imports: [MikroOrmModule.forFeature([Enrollment, Occupation]), StorageModule],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsService, EnrollmentStateMachineService],
  exports: [EnrollmentsService, EnrollmentStateMachineService],
})
export class EnrollmentsModule {}
