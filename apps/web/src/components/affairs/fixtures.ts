import type { ArticleCard, ArticleDetail } from "@/lib/types";

export const card = (id: string, o: Partial<ArticleCard> = {}): ArticleCard => ({
  id,
  title: `Article ${id}`,
  source: "the_hindu",
  publishedAt: "2026-12-14T03:00:00Z",
  gsPapers: ["GS2"],
  subjects: [{ id: "s1", title: "Indian Polity" }],
  examUse: ["prelims", "mains"],
  readMinutes: 4,
  brief: `Brief ${id}`,
  status: "published",
  mappingPending: false,
  isSample: false,
  read: false,
  bookmarked: false,
  retracted: false,
  ...o,
});

export const detail = (id: string, o: Partial<ArticleDetail> = {}): ArticleDetail => ({
  ...card(id),
  url: "https://example.com/a",
  author: null,
  summary: "Summary",
  blocks: [
    { id: "b1", type: "paragraph", text: "The Finance Commission recommends the share of states." },
    { id: "b2", type: "paragraph", text: "A second paragraph about devolution." },
  ],
  bodyAvailable: true,
  retractReason: null,
  verificationStatus: "pending",
  analysis: { overview: "Overview text", prelimsPoints: ["Prelims point"], mainsAngles: ["Mains angle"] },
  syllabus: [{ nodeId: "n1", title: "Federalism", paper: "GS2", examUse: "mains", confidence: 0.9, origin: "keyword" }],
  state: { readAt: null, bookmarkedAt: null, lastPosition: null, highlights: [] },
  next: null,
  prev: null,
  ...o,
});
