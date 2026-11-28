import { Module } from '@nestjs/common';
import { AdminApplicationsController, ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { MentorProfileController } from './mentor-profile.controller';
import { MentorProfileService } from './mentor-profile.service';
import { MentorsController } from './mentors.controller';
import { MentorsService } from './mentors.service';

@Module({
  controllers: [ApplicationsController, AdminApplicationsController, MentorProfileController, MentorsController],
  providers: [ApplicationsService, MentorProfileService, MentorsService],
  exports: [ApplicationsService, MentorsService],
})
export class MentorshipModule {}
