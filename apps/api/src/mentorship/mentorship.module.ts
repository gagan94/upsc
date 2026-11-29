import { Module } from '@nestjs/common';
import { PlannerModule } from '../planner/planner.module';
import { AdminApplicationsController, ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { BookingsController, MentorBookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { BookingFeedbackController, MentorFeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';
import { MentorProfileController } from './mentor-profile.controller';
import { MentorProfileService } from './mentor-profile.service';
import { MentorsController } from './mentors.controller';
import { MentorsService } from './mentors.service';
import { AdminReviewsController, ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';
import { PlaceholderVideoProvider, VIDEO_PROVIDER } from './video-provider';

@Module({
  imports: [PlannerModule],
  controllers: [
    ApplicationsController,
    AdminApplicationsController,
    MentorProfileController,
    MentorsController,
    BookingsController,
    MentorBookingsController,
    MentorFeedbackController,
    BookingFeedbackController,
    ReviewsController,
    AdminReviewsController,
  ],
  providers: [
    ApplicationsService, MentorProfileService, MentorsService,
    BookingsService, FeedbackService, ReviewsService,
    { provide: VIDEO_PROVIDER, useClass: PlaceholderVideoProvider },
  ],
  exports: [ApplicationsService, MentorsService, BookingsService],
})
export class MentorshipModule {}
