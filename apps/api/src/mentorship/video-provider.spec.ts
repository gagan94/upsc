import { PlaceholderVideoProvider } from './video-provider';

describe('PlaceholderVideoProvider', () => {
  const p = new PlaceholderVideoProvider();
  const user = { id: 'u1', role: 'student' as const };
  it('returns the mentor link', () => {
    expect(p.describe({ id: 'b1', mentorMeetingLink: 'https://meet.example/abc' }, user)).toEqual({
      kind: 'placeholder',
      meetingLink: 'https://meet.example/abc',
      message: "Live video is coming soon. Join using the mentor's meeting link.",
    });
  });
  it('returns null when no link is set', () => {
    expect(p.describe({ id: 'b1', mentorMeetingLink: null }, user).meetingLink).toBeNull();
  });
});
