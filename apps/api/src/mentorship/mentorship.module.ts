import { Module } from '@nestjs/common';
import { AdminApplicationsController, ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { MentorProfileController } from './mentor-profile.controller';
import { MentorProfileService } from './mentor-profile.service';

@Module({
  controllers: [ApplicationsController, AdminApplicationsController, MentorProfileController],
  providers: [ApplicationsService, MentorProfileService],
  exports: [ApplicationsService],
})
export class MentorshipModule {}
