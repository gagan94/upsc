export const VIDEO_PROVIDER = Symbol('VIDEO_PROVIDER');

/** Extended by real providers (e.g. { kind: 'livekit'; url: string; token: string }) in Phase 9. */
export type VideoJoin = { kind: 'placeholder'; meetingLink: string | null; message: string };

export interface VideoProvider {
  describe(
    booking: { id: string; mentorMeetingLink: string | null },
    user: { id: string; role: 'student' | 'mentor' },
  ): VideoJoin;
}

export class PlaceholderVideoProvider implements VideoProvider {
  describe(
    booking: { id: string; mentorMeetingLink: string | null },
    _user: { id: string; role: 'student' | 'mentor' },
  ): VideoJoin {
    return {
      kind: 'placeholder',
      meetingLink: booking.mentorMeetingLink,
      message: "Live video is coming soon. Join using the mentor's meeting link.",
    };
  }
}
