import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "../planner/user-shim";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import type { AdminArticleItem, SyllabusNode } from "@/lib/types";
import { AffairsAdmin } from "./AffairsAdmin";

const nodes: SyllabusNode[] = [
  { id: "n1", slug: "polity", title: "Polity", paper: "GS2", examStage: "prelims", level: 1, parentId: null },
  { id: "n2", slug: "economy", title: "Economy", paper: "GS3", examStage: "prelims", level: 1, parentId: null },
];
const item = (id: string, o: Partial<AdminArticleItem> = {}): AdminArticleItem => ({
  id,
  title: `Article ${id}`,
  source: "pib",
  publishedAt: "2026-12-14T03:00:00Z",
  status: "needs_review",
  isSample: true,
  verificationStatus: "pending",
  brief: "b",
  mapping: [],
  ...o,
});
const base = { queue: [item("1"), item("2")], reports: [], digests: [], log: [], nodes };

beforeEach(() => apiFetch.mockReset());

describe("AffairsAdmin", () => {
  it("blocks saving without a syllabus node, then saves and removes the row", async () => {
    apiFetch.mockResolvedValue(undefined);
    render(<AffairsAdmin {...base} />);
    await userEvent.click(screen.getByRole("button", { name: /Edit mapping.*Article 1/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(screen.getByText("Pick at least one syllabus node.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    await userEvent.selectOptions(screen.getByLabelText(/Syllabus nodes/), "n1");
    await userEvent.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(apiFetch).toHaveBeenCalledWith("/admin/affairs/articles/1", expect.objectContaining({ method: "PATCH" }));
    const body = JSON.parse(apiFetch.mock.calls[0][1].body);
    expect(body).toEqual({ syllabusNodeIds: ["n1"], examUse: ["prelims", "mains"], verificationStatus: "pending" });
    await waitFor(() => expect(screen.queryByText("Article 1")).toBeNull());
    expect(screen.getByText("Article 2")).toBeInTheDocument();
  });

  it("retract requires a reason", async () => {
    apiFetch.mockResolvedValue(undefined);
    render(<AffairsAdmin {...base} />);
    await userEvent.click(screen.getByRole("button", { name: /Retract.*Article 2/ }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm retract" }));
    expect(screen.getByText("Give a reason for retracting.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Reason for retracting"), "Withdrawn by PIB");
    await userEvent.click(screen.getByRole("button", { name: "Confirm retract" }));
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ status: "retracted", retractReason: "Withdrawn by PIB" });
    await waitFor(() => expect(screen.queryByText("Article 2")).toBeNull());
  });

  it("resolves a report", async () => {
    apiFetch.mockResolvedValue(undefined);
    render(<AffairsAdmin {...base} reports={[{ id: "r1", kind: "mapping", message: "Wrong subject", createdAt: "2026-12-14T03:00:00Z", articleId: "1", title: "Article 1" }]} />);
    await userEvent.click(screen.getByRole("tab", { name: /Reports/ }));
    expect(screen.getByText("Wrong subject")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Resolve/ }));
    expect(apiFetch).toHaveBeenCalledWith("/admin/affairs/reports/r1/resolve", { method: "POST" });
    await waitFor(() => expect(screen.getByText("No open reports")).toBeInTheDocument());
  });

  it("generates and publishes a digest", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path === "/admin/affairs/digests" ) return { digests: [{ id: "d1", title: "t", status: "draft", periodStart: "2026-12-07", periodEnd: "2026-12-13", articleCount: 4 }] };
    });
    render(<AffairsAdmin {...base} />);
    await userEvent.click(screen.getByRole("tab", { name: "Digests" }));
    await userEvent.type(screen.getByLabelText(/Week starting/), "2026-12-08");
    await userEvent.click(screen.getByRole("button", { name: "Generate draft" }));
    expect(screen.getByText("Pick a Monday.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(/Week starting/));
    await userEvent.type(screen.getByLabelText(/Week starting/), "2026-12-07");
    await userEvent.click(screen.getByRole("button", { name: "Generate draft" }));
    expect(await screen.findByText(/4 articles · Draft/)).toBeInTheDocument();
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({ weekStart: "2026-12-07" });
    await userEvent.click(screen.getByRole("button", { name: /Publish/ }));
    expect(apiFetch).toHaveBeenCalledWith("/admin/affairs/digests/d1/publish", { method: "POST" });
  });

  it("renders rejected ingest rows", async () => {
    render(<AffairsAdmin {...base} log={[{ id: "l1", receivedAt: "2026-12-14T03:00:00Z", result: "rejected", error: "bad_signature", articleId: null, idempotencyKey: "pib:42" }]} />);
    await userEvent.click(screen.getByRole("tab", { name: "Ingest log" }));
    expect(screen.getByText("rejected")).toBeInTheDocument();
    expect(screen.getByText("bad_signature")).toBeInTheDocument();
    expect(screen.getByText("pib:42")).toBeInTheDocument();
  });
});
