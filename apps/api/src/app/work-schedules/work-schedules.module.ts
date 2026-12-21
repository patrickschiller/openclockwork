import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ShiftPlansController } from './shift-plans.controller';
import { ShiftPlansService } from './shift-plans.service';
import { WorkSchedulesController } from './work-schedules.controller';
import { WorkSchedulesService } from './work-schedules.service';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [WorkSchedulesController, ShiftPlansController],
  providers: [WorkSchedulesService, ShiftPlansService],
  exports: [WorkSchedulesService],
})
export class WorkSchedulesModule {}
