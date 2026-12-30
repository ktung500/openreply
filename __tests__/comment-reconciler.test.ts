import { expect, it, vi } from "vitest";

const { mockFindMany, mockGetComments, mockAdd } = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockGetComments: vi.fn(),
  mockAdd: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  prisma: {
    automation: { findMany: mockFindMany },
    dmLog: { findMany: vi.fn().mockResolvedValue([]) },
    operationalEvent: { create: vi.fn().mockResolvedValue({}) },
  },
}));
vi.mock("@/lib/queue/client", () => ({ getDMQueue: () => ({ add: mockAdd }) }));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/meta/client", () => ({
  MetaApiError: class extends Error {},
  getUserMedia: vi.fn(),
  getRecentMediaComments: mockGetComments,
}));

import { reconcileComments } from "../lib/polling/comment-reconciler";

it("sweeps comments on a campaign's trial reels as well as its main post", async () => {
  mockFindMany.mockResolvedValue([
    {
      id: "auto",
      name: "Workshop",
      postId: "main",
      extraPostIds: ["trial"],
      matchAnyPost: false,
      matchAnyWord: false,
      keywords: ["notes"],
      wholeWordMatch: true,
      publicReplyEnabled: false,
      workspaceId: "ws",
      instagramAccount: { id: "acct", instagramId: "ig", accessToken: "x" },
    },
  ]);
  mockGetComments.mockImplementation(async (_token: string, mediaId: string) => [
    {
      id: `comment-${mediaId}`,
      text: "notes",
      from: { id: "viewer", username: "viewer" },
      timestamp: "2026-12-29T00:00:00Z",
    },
  ]);

  await reconcileComments();

  expect(mockAdd.mock.calls.map(([, job]) => [job.mediaId, job.commentId])).toEqual([
    ["main", "comment-main"],
    ["trial", "comment-trial"],
  ]);
});
