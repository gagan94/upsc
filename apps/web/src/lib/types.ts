export interface UserView {
  id: string;
  email: string;
  name: string;
  roles: string[];
  timezone: string;
  locale: string;
}

export interface SubjectSummary {
  id: string;
  slug: string;
  title: string;
  gsPaper: string;
  /** Syllabus node this subject maps to: the value planner/study APIs expect as `subjectNodeId` (not `id`). */
  syllabusNodeId: string;
  moduleCount: number;
  lessonCount: number;
}

/* ------------------------------------------------------------------ *
 * Phase 1 API view types (Tasks 2-9 of the Phase 1 plan).
 * Instants/dates are ISO strings; nullable fields are `T | null`.
 * ------------------------------------------------------------------ */

export type WeekStart = "monday" | "sunday";
export type StudyWindow = "morning" | "afternoon" | "evening" | "night";
export type OptionKey = "A" | "B" | "C" | "D";

/** GET /me/profile */
export interface ProfileView {
  name: string;
  email: string;
  bio: string | null;
  location: string | null;
  timezone: string;
}
/** PATCH /me body */
export interface ProfilePatch {
  name?: string;
  bio?: string | null;
  location?: string | null;
  timezone?: string;
}

export type PrepStage = "beginner" | "preparing" | "revision";
export type PrepPapers = "prelims" | "mains" | "both";
export type OnboardingStatus = "not_started" | "in_progress" | "completed" | "skipped";

/** GET|PUT /me/preparation-profile */
export interface PrepProfileView {
  targetYear: 2027 | 2028 | null;
  stage: PrepStage | null;
  attempt: string | null;
  focus: { papers?: PrepPapers; subjects?: string[] };
}

/** GET|PUT /me/study-preferences */
export interface StudyPrefsView {
  dailyGoalMin: number;
  weeklyGoalMin: number;
  windows: StudyWindow[];
  weekStart: WeekStart;
  defaultSessionMin: number;
  remindersEnabled: boolean;
}

/* ---- Planner ---- */
export type ActivityType =
  | "reading"
  | "revision"
  | "practice_mcq"
  | "answer_writing"
  | "current_affairs"
  | "notes"
  | "mock_test"
  | "mentor_session"
  | "other";
export type TaskPriority = "low" | "normal" | "high";
export type TaskStatus = "todo" | "in_progress" | "completed" | "skipped";
export type TaskSource = "manual" | "starter_plan" | "system" | "seed";

export interface TaskLink {
  type: "practice_set" | "lesson" | "note" | "mentor_session";
  id?: string;
  href?: string;
}

export interface TaskView {
  id: string;
  title: string;
  subjectNodeId: string | null;
  subjectTitle: string | null;
  activityType: ActivityType;
  durationMin: number | null;
  scheduledStart: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  completedAt: string | null;
  actualMin: number | null;
  source: TaskSource;
  linked: TaskLink | null;
  notes: string | null;
}

/** POST /planner/tasks body (also the starter-plan preview item). */
export interface NewTask {
  title: string;
  subjectNodeId?: string | null;
  activityType?: ActivityType;
  durationMin?: number | null;
  scheduledStart?: string | null;
  priority?: TaskPriority;
  linked?: TaskLink | null;
  notes?: string | null;
}

/** GET /planner/today */
export interface TodayView {
  date: string;
  tasks: TaskView[];
  overdue: TaskView[];
  stats: { plannedMin: number; recordedMin: number; completed: number; total: number };
  unscheduledCount: number;
  overloaded: boolean;
}

/* ---- Study sessions ---- */
export interface StudySessionView {
  id: string;
  status: "running" | "paused" | "ended" | "discarded";
  plannedMin: number;
  startedAt: string;
  activeSeconds: number;
  pausedSeconds: number;
  taskId: string | null;
  subjectNodeId: string | null;
  stale: boolean;
}
/** GET /study-sessions (ended sessions) */
export interface EndedStudySessionView extends StudySessionView {
  idleSeconds?: number;
  endedAt?: string | null;
  endReason?: "target_reached" | "user" | "recovered" | "discarded" | null;
  focusRating?: number | null;
  notes?: string | null;
}
/** POST /study-sessions body */
export interface StartSessionInput {
  plannedMin: number;
  taskId?: string;
  subjectNodeId?: string;
}
/** POST /study-sessions/:id/end body */
export interface EndSessionInput {
  focusRating?: number;
  notes?: string;
  completeTask?: boolean;
}
export type RecoverAction = "resume" | "end" | "discard";

/* ---- Goals, progress, home ---- */
export interface GoalsView {
  dailyMin: number;
  weeklyMin: number;
  monthlyMilestone: string | null;
  milestoneDate: string | null;
  subjectTargets: { subjectNodeId: string; weeklyMin: number }[];
}

export interface ProgressView {
  weekStart: string;
  days: { date: string; recordedMin: number; plannedMin: number; tasksDone: number; tasksTotal: number }[];
  totals: { recordedMin: number; plannedMin: number; goalMin: number; tasksDone: number; tasksTotal: number };
  subjects: {
    subjectNodeId: string;
    title: string;
    plannedMin: number;
    recordedMin: number;
    targetMin: number | null;
  }[];
}

export interface ExamDateView {
  exam: "prelims" | "mains";
  year: number;
  date: string;
  status: "illustrative" | "confirmed";
}

export interface HomeView {
  onboarding: { status: OnboardingStatus; step: number };
  countdown: { exam: "prelims" | "mains"; year: number; date: string; daysLeft: number; illustrative: boolean }[];
  plan: { done: number; total: number; tasks: TaskView[] };
  week: { recordedMin: number; goalMin: number; tasksDone: number; tasksTotal: number; streakDays: number };
  practice: {
    recentSessions: { id: string; title: string; accuracy: number | null; submittedAt: string }[];
    mistakesCount: number;
    bookmarksCount: number;
  };
}

/* ---- Onboarding ---- */
export interface OnboardingAnswers {
  targetYear?: 2027 | 2028 | null;
  stage?: PrepStage;
  attempt?: string | null;
  focus?: { papers?: PrepPapers; subjects?: string[] };
  routine?: { dailyMin: number; weeklyMin: number; windows: StudyWindow[] };
  support?: string[];
}
/** GET|PUT /me/onboarding */
export interface OnboardingView {
  status: OnboardingStatus;
  step: number;
  answers: OnboardingAnswers;
}

/** PUT /me/onboarding body */
export interface OnboardingSaveBody {
  step: number;
  answers: OnboardingAnswers;
  status?: "in_progress" | "skipped";
}
/** POST /me/onboarding/plan-preview */
export interface PlanPreview {
  tasks: NewTask[];
}
/** POST /me/onboarding/complete */
export interface OnboardingCompleteResult {
  createdTasks: number;
}

/** PATCH /me response wrapper */
export interface MeResponse {
  user: UserView;
}

/* ---- Question bank (admin) ---- */
export type QuestionFormat = "single" | "statements";
export type Difficulty = "easy" | "medium" | "hard";
export type QuestionSourceType = "platform" | "pyq" | "ai_generated";
export type VerificationStatus = "unverified" | "verified" | "platform_sample";
export type QuestionStatus = "draft" | "published" | "retired";

export interface QuestionOption {
  key: OptionKey;
  text: string;
}

export interface QuestionAdminView {
  id: string;
  format: QuestionFormat;
  stem: string;
  statements: string[] | null;
  options: QuestionOption[];
  correctOption: OptionKey;
  explanation: string;
  /** Only the options that have reasoning appear as keys (a draft may have none). */
  optionReasoning: Partial<Record<OptionKey, string>>;
  misconception: { option: OptionKey; text: string } | null;
  difficulty: Difficulty;
  subjectNodeId: string;
  topic: string | null;
  gsPaper: string;
  sourceType: QuestionSourceType;
  pyqYear: number | null;
  pyqPaper: string | null;
  verificationStatus: VerificationStatus;
  status: QuestionStatus;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}
/** POST /admin/questions body (status and verification are server-controlled and ignored). */
export type NewQuestion = Omit<
  QuestionAdminView,
  "id" | "version" | "createdBy" | "createdAt" | "updatedAt" | "status" | "verificationStatus"
>;

/** One entry of GET /admin/syllabus-nodes (published nodes only). */
export interface SyllabusNode {
  id: string;
  slug: string;
  title: string;
  paper: string;
  examStage: string;
  level: number;
  parentId: string | null;
}

/** GET /admin/questions */
export interface QuestionAdminPage {
  questions: QuestionAdminView[];
  nextCursor: string | null;
}

/** One entry of GET /admin/question-reports (stem is a short preview). */
export interface AdminQuestionReport {
  id: string;
  questionId: string;
  userId: string;
  type: "wrong_key" | "typo" | "ambiguous" | "other";
  text: string | null;
  status: string;
  createdAt: string;
  stem: string;
}

export interface QuestionImportResult {
  created: number;
  errors: { index: number; message: string }[];
}

/* ---- Practice ---- */
export type PracticeSource = "platform" | "pyq" | "mixed";
export type PracticeMode = "learning" | "test";
export type Confidence = "guess" | "fairly" | "sure";
export type PracticeStatus = "in_progress" | "submitted" | "expired";

export interface PracticeSubject {
  id: string;
  title: string;
  gsPaper: string;
  publishedCount: number;
  pyqVerifiedCount: number;
}

export interface PracticeAvailability {
  requested: number;
  available: number;
}

export interface CreatePracticeSession {
  subjectNodeIds: string[];
  source: PracticeSource;
  count: number;
  mode: PracticeMode;
  timed: boolean;
}

/** Revealed per question only per the leakage rules (never in test mode before submit). */
export interface QuestionFeedback {
  correctOption: OptionKey;
  correct: boolean;
  explanation: string;
}

export interface PracticeSessionHeader {
  id: string;
  mode: PracticeMode;
  timed: boolean;
  status: PracticeStatus;
  endsAt: string | null;
  remainingSeconds: number | null;
  total: number;
}

export interface PracticeQuestionView {
  ordinal: number;
  questionId: string;
  format: QuestionFormat;
  stem: string;
  statements: string[] | null;
  options: QuestionOption[];
  selected: OptionKey | null;
  flagged: boolean;
  confidence: Confidence | null;
  feedback?: QuestionFeedback;
}

/** POST /practice/sessions -> 201 */
export interface CreatedPracticeSession {
  session: PracticeSessionHeader;
  requested: number;
  got: number;
}

/** GET /practice/sessions/:id */
export interface PracticeSessionDetail {
  session: PracticeSessionHeader;
  questions: PracticeQuestionView[];
}

/** PUT /practice/sessions/:id/answers/:ordinal body */
export interface AnswerPayload {
  selected?: OptionKey | null;
  flagged?: boolean;
  confidence?: Confidence | null;
  timeMsDelta?: number;
}
export interface AnswerResult {
  saved: true;
  feedback?: QuestionFeedback;
}

export interface TopicBreakdown {
  subjectNodeId: string;
  title: string;
  correct: number;
  total: number;
}

export interface PracticeResults {
  session: {
    mode: PracticeMode;
    status: PracticeStatus;
    submittedAt: string;
    timeTakenSeconds: number;
    total: number;
  };
  /** null in learning mode */
  score: number | null;
  accuracy: number;
  correct: number;
  incorrect: number;
  skipped: number;
  byTopic: TopicBreakdown[];
  questions: {
    ordinal: number;
    questionId: string;
    selected: OptionKey | null;
    correctOption: OptionKey;
    correct: boolean | null;
    flagged: boolean;
    bookmarked: boolean;
  }[];
  nextAction: {
    kind: "review_mistakes" | "practise_weak_topic" | "see_progress";
    label: string;
    subjectNodeId?: string;
  };
}

/** GET /practice/sessions/:id/questions/:ordinal/review */
export interface QuestionReview {
  question: {
    stem: string;
    statements: string[] | null;
    options: QuestionOption[];
    format: QuestionFormat;
    difficulty: Difficulty;
    topic: string | null;
    isSample: boolean;
  };
  yourAnswer: OptionKey | null;
  correctOption: OptionKey;
  correct: boolean | null;
  confidence: Confidence | null;
  timeMs: number;
  explanation: string;
  optionReasoning: Record<OptionKey, string>;
  misconception: { option: OptionKey; text: string } | null;
  othersAnswered: { sample: number; pctByOption: Record<OptionKey, number> | null };
  bookmarked: boolean;
  reasoningText: string | null;
}

/** GET /practice/mistakes -> { items }. The API does not expose the subject node id, only its title. */
export interface MistakeItem {
  questionId: string;
  /** truncated server-side (~140 chars) */
  stem: string;
  subjectTitle: string;
  reason: "incorrect" | "guessed";
  timesWrong: number;
  lastSeen: string;
}
export interface MistakesResponse {
  items: MistakeItem[];
}

/** GET /practice/bookmarks -> { items } */
export interface BookmarkItem {
  questionId: string;
  stem: string;
  subjectTitle: string;
  createdAt: string;
}
export interface BookmarksResponse {
  items: BookmarkItem[];
}

export interface AttemptSummary {
  id: string;
  kind: "practice" | "retry";
  mode: PracticeMode;
  submittedAt: string;
  total: number;
  correct: number;
  accuracy: number;
  /** null in learning mode */
  score: number | null;
  title: string;
}
export interface AttemptsPage {
  attempts: AttemptSummary[];
  nextCursor: string | null;
}

export type ReportType = "wrong_key" | "typo" | "ambiguous" | "other";
export interface QuestionReportInput {
  type: ReportType;
  text?: string;
}

// ---- Mentorship (Phase 6) ----
export interface MentorCard {
  id: string;
  name: string;
  headline: string;
  expertiseTags: string[];
  languages: string[];
  sessionMinutes: number;
  ratingAvg: number | null;
  ratingCount: number;
  nextSlot: string | null;
  isSample: boolean;
}
export interface MentorReviewView {
  stars: number;
  body: string;
  createdAt: string;
  studentFirstName: string;
}
export interface MentorProfileView extends MentorCard {
  bio: string;
  reviews: MentorReviewView[];
}
export interface SlotView {
  start: string;
  end: string;
}
export interface BookingView {
  id: string;
  status: "confirmed" | "completed";
  startAt: string;
  endAt: string;
  goal: string;
  mentor: { id: string; name: string; headline: string; isSample: boolean };
  student: { id: string; name: string };
  feedbackPublished: boolean;
  reviewed: boolean;
  roomOpensAt: string;
}
export interface RoomView {
  booking: BookingView;
  video: { kind: "placeholder"; meetingLink: string | null; message: string };
  canEnd: boolean;
  now: string;
}
export interface FeedbackTaskView {
  id: string;
  title: string;
  dueDate: string | null;
  added: boolean;
}
export interface FeedbackView {
  wentWell: string;
  improve: string;
  nextAction: string;
  tasks: FeedbackTaskView[];
  publishedAt: string;
}
export interface ApplicationPayload {
  fullName: string;
  headline: string;
  background: string;
  expertiseTags: string[];
  languages: string[];
  bio: string;
  credentials: { label: string; link: string }[];
}
export interface ApplicationView {
  id: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  payload: ApplicationPayload;
  reviewNotes: string | null;
  submittedAt: string | null;
}
export type AdminApplicationView = ApplicationView & {
  userId: string;
  applicantName: string;
  applicantEmail: string;
};
export interface AvailabilityView {
  rules: { id: string; weekday: number; startMinute: number; endMinute: number }[];
  blocks: { id: string; date: string }[];
}
export interface MentorOwnProfile {
  headline: string;
  bio: string;
  expertiseTags: string[];
  languages: string[];
  sessionMinutes: 30 | 45 | 60;
  meetingLink: string | null;
  timezone: string;
  acceptsNew: boolean;
}

// --- Notes and search (Phase 2) ---
export interface NoteMark {
  type: "bold" | "italic" | "highlight";
}
export interface NoteNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: NoteNode[];
  text?: string;
  marks?: NoteMark[];
}
export interface NoteDoc {
  type: "doc";
  content: NoteNode[];
}
export interface Notebook {
  id: string;
  name: string;
  kind: "subject" | "custom" | "system";
  syllabusNodeId: string | null;
  noteCount: number;
}
export interface NodeRef {
  id: string;
  title: string;
}
/** A syllabus topic with its subject (`subject.id` is the subject's syllabus node id). */
export interface TopicRef extends NodeRef {
  subject: NodeRef | null;
}
export interface TopicOption extends NodeRef {
  unit: NodeRef | null;
  subject: NodeRef | null;
}
export interface NoteCard {
  id: string;
  title: string;
  notebook: { id: string; name: string };
  syllabusNodeId: string | null;
  topic: TopicRef | null;
  subject: NodeRef | null;
  tags: string[];
  /** Plain text; matched words are wrapped in `<<` and `>>` (never HTML). */
  snippet: string;
  sectionCount: number;
  sourceCount: number;
  pinned: boolean;
  updatedAt: string;
  deletedAt: string | null;
}
/** A passage saved from a lesson into a note section. */
export interface SourceExcerpt {
  id: string;
  sectionId: string;
  sourceType: "lesson";
  sourceId: string;
  quote: string;
  anchor: { blockId: string; start: number; end: number };
  status: "ok" | "changed" | "unavailable";
  lessonTitle: string;
  moduleTitle: string | null;
  subject: NodeRef | null;
  topic: NodeRef | null;
  lessonSection: { index: number | null; heading: string | null };
  capturedAt: string;
}
export interface NoteSection {
  id: string;
  noteId: string;
  title: string;
  position: number;
  doc: NoteDoc;
  version: number;
  syllabusNodeId: string | null;
  topic: TopicRef | null;
  updatedAt: string;
  excerpts: SourceExcerpt[];
}
export interface NoteDetail extends Omit<NoteCard, "snippet"> {
  /** Version of the note's own details; each section has its own version. */
  version: number;
  createdAt: string;
  sections: NoteSection[];
}
/** Where a piece of text comes from: subject, topic, lesson section, and where it sits in the user's notes. */
export interface Breadcrumb {
  subject: NodeRef | null;
  topic: NodeRef | null;
  lesson: { id: string; title: string; sectionHeading: string | null; sectionIndex: number | null } | null;
  note: NodeRef | null;
  section: NodeRef | null;
}
export interface SearchHit {
  id: string;
  kind: "note_title" | "section_title" | "section_text" | "excerpt" | "lesson_text";
  snippet: string;
  href: string;
  breadcrumb: Breadcrumb;
}
export interface SearchResult {
  type: "note" | "lesson" | "question";
  id: string;
  title: string;
  context: string;
  snippet: string;
  href: string;
  locked?: boolean;
  isSample?: boolean;
  /** Up to 3 best pieces of this note or lesson. */
  hits?: SearchHit[];
  breadcrumb?: Breadcrumb;
}
export interface SubjectCount extends NodeRef {
  notes: number;
  lessons: number;
  count: number;
}
export interface SearchResponse {
  results: SearchResult[];
  counts: { notes: number; lessons: number; questions: number };
  subjects: SubjectCount[];
  nextCursor: string | null;
  suggestions: string[];
}

/* ---- Lesson reader (GET /learn/subjects/:slug, GET /learn/lessons/:id) ---- */
export interface LessonBlock {
  /** Position in the lesson body; saved passages point at it. */
  index: number;
  type: string;
  text?: string;
  level?: number;
  style?: "bullet" | "numbered" | string;
  title?: string;
  items?: string[];
  [k: string]: unknown;
}
export interface LessonDetail {
  id: string;
  title: string;
  summary: string;
  subject: { id: string; slug: string; title: string };
  module: { id: string; title: string };
  topic: NodeRef | null;
  blocks: LessonBlock[];
  sections: { index: number; heading: string | null }[];
  previous: { id: string; title: string } | null;
  next: { id: string; title: string } | null;
  progress?: LessonState;
}
export interface SubjectDetail {
  subject: { id: string; slug: string; title: string; description: string; gsPaper: string; locked: boolean };
  modules: { id: string; title: string; summary: string; lessons: ({ id: string; title: string; estMinutes: number | null } & Partial<LessonState>)[] }[];
}

/* ---- Revision (GET /revision/*) ---- */
export type CardType = "qa" | "cloze" | "mistake";
export type CardState = "new" | "learning" | "review" | "relearning" | "suspended" | "archived";
export type Rating = "again" | "hard" | "good" | "easy";
export interface RevisionCard {
  id: string;
  type: CardType;
  front: string;
  back: string;
  state: CardState;
  isSample: boolean;
  tags: string[];
  createdBy: "user" | "rule";
  subject: { id: string; title: string } | null;
  topic: { id: string; title: string } | null;
  source: { type: "note_source" | "note_section" | "lesson" | "question" | "mistake"; ref: { id: string; parentId?: string; anchor?: Record<string, unknown> }; label: string; text: string } | null;
  dueAt: string | null;
  intervalDays: number;
  reps: number;
  lapses: number;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface RevisionOverview {
  today: { due: number; overdue: number; newCards: number; toReview: number; doneToday: number };
  limits: { dailyReviewLimit: number; newLimit: number; reviewsLeft: number; newLeft: number };
  scheduled: { total: number; upcoming: number };
  mistakes: { total: number; due: number };
  subjects: { id: string; title: string; total: number; due: number }[];
  items: RevisionCard[];
  resume: { id: string; status: "active" | "paused"; total: number; answered: number } | null;
}
export interface SessionCard extends RevisionCard {
  answeredAt: string | null;
  rating: Rating | null;
  /** Times rated Forgot in this session. */
  forgot?: number;
}
export interface RevisionSession {
  id: string;
  source: "due" | "subject" | "notes" | "wrong_questions" | "bookmarked" | "lesson";
  status: "active" | "paused" | "finished" | "abandoned";
  startedAt: string;
  total: number;
  answered: number;
  remaining: number;
  currentCardId: string | null;
  cards: SessionCard[];
}
export interface AnswerResult {
  session: { id: string; status: RevisionSession["status"]; total: number; answered: number; remaining: number; currentCardId: string | null };
  card: { id: string; state: CardState; dueAt: string; intervalDays: number };
  replayed: boolean;
}
export interface SessionRecap {
  session: { id: string; status: RevisionSession["status"]; source: RevisionSession["source"]; startedAt: string; endedAt: string | null };
  reviewed: number;
  ratings: Record<Rating, number>;
  timeMs: number;
  nextDueAt: string | null;
  difficult: RevisionCard[];
}
export interface ScheduleDay {
  date: string;
  count: number;
}
export interface CardDraft {
  key: string;
  type: CardType;
  front: string;
  back: string;
  existingCardId: string | null;
}
export interface RevisionPrefs {
  dailyReviewLimit: number;
  newLimit: number;
  reminderTime: string | null;
}

export interface RevisionTrends {
  days: number;
  enough: boolean;
  minReviews: number;
  reviews: number;
  timeMs: number;
  retention: number | null;
  streak: number;
  byDay: { date: string; count: number }[];
  hardest: { id: string; title: string; forgot: number }[];
}
export interface RevisionSchedule {
  days: { date: string; count: number }[];
  total: number;
}

export interface CardSourceStatus {
  status: "none" | "ok" | "changed" | "unavailable";
  openUrl: string | null;
  current: { text: string; label: string } | null;
}

/* ---- Learn progress (GET /learn/progress, /learn/modules/:id/recap) ---- */
export interface LessonState {
  status: "not_started" | "in_progress" | "completed";
  pct: number;
  lastSection: number;
}
export interface SubjectProgress {
  subjectId: string;
  completed: number;
  started: number;
  total: number;
}
export interface LearnProgress {
  continue: { lessonId: string; title: string; subject: string; module: string; pct: number; section: number } | null;
  subjects: SubjectProgress[];
}
export interface ModuleRecap {
  module: { id: string; title: string };
  subject: { slug: string; title: string; syllabusNodeId: string };
  lessons: { id: string; title: string; status: LessonState["status"]; pct: number; cards: number; due: number }[];
  completed: number;
  total: number;
  revision: { cards: number; due: number };
  nextModule: { id: string; title: string; firstLessonId: string } | null;
}
