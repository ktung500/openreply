import { describe, expect, it } from "vitest";
import {
  campaignMessages,
  campaignSource,
  usedPostNames,
  type LoadedCampaign,
} from "../lib/campaign-prefill";

const source: LoadedCampaign = {
  id: "latest",
  instagramAccountId: "personal",
  name: "Workshop",
  postId: "old-post",
  postUrl: "https://example.org/old-post",
  extraPostIds: ["trial-reel"],
  pendingNextReel: false,
  matchAnyPost: false,
  keywords: ["workshop"],
  matchAnyWord: false,
  dmTriggerEnabled: true,
  isActive: true,
  publicReplyEnabled: true,
  publicReplyMessages: ["Sent", "Check your inbox"],
  publicReplyMessage: "Sent",
  openingDmEnabled: true,
  openingDmMessage: "Want the notes?",
  openingDmButtonLabel: "Yes",
  requireFollow: true,
  followPromptMessage: "Please follow first",
  followPromptButtonLabel: "Following",
  dmMessage: "Your notes, {username}. {link}",
  linkButtonLabel: "Notes",
  trackedLinks: [
    { destinationUrl: "https://example.org/notes" },
    { destinationUrl: "https://example.org/slides", label: "Slides" },
  ],
  followUpEnabled: true,
  followUpMessage: "Thanks for reading",
  followUpDelayMinutes: 45,
};

describe("campaign prefill", () => {
  const other = { ...source, id: "other", instagramAccountId: "studio" };
  const older = { ...source, id: "older" };
  const campaigns = [other, source, older];

  it("uses the newest campaign on the selected account only", () => {
    expect(campaignSource(campaigns, "personal")).toBe(source);
    expect(campaignSource(campaigns, "empty")).toBeUndefined();
  });

  it("uses the exact duplicate source even when a different account is the default", () => {
    expect(campaignSource(campaigns, "studio", "older")).toBe(older);
    expect(campaignSource(campaigns, "studio", "deleted")).toBeUndefined();
  });

  it("reuses only message settings and leaves both link fields open and empty", () => {
    expect(campaignMessages(source)).toEqual({
      publicReplyEnabled: true,
      publicReplyMessages: ["Sent", "Check your inbox"],
      openingDmEnabled: true,
      openingDmMessage: "Want the notes?",
      openingDmButtonLabel: "Yes",
      requireFollow: true,
      followPromptMessage: "Please follow first",
      followPromptButtonLabel: "Following",
      dmMessage: "Your notes, {username}. {link}",
      linkButtonLabel: "Notes",
      linkOpen: true,
      trackedDestinationUrl: "",
      secondLinkOpen: true,
      secondaryDestinationUrl: "",
      secondaryButtonLabel: "Slides",
      followUpEnabled: true,
      followUpMessage: "Thanks for reading",
      followUpDelayMinutes: 45,
    });
  });

  it("keeps links and messages exactly as they are when duplicating", () => {
    const old = { ...source, followUpMessage: "Thanks. https://example.org/last" };
    expect(campaignMessages(old, "duplicate")).toMatchObject({
      dmMessage: old.dmMessage,
      trackedDestinationUrl: "https://example.org/notes",
      secondaryDestinationUrl: "https://example.org/slides",
      followUpMessage: old.followUpMessage,
    });
  });

  it("flags the main post and trial reels of other campaigns as used", () => {
    expect(usedPostNames([source])).toEqual({
      "old-post": "Workshop",
      "trial-reel": "Workshop",
    });
    expect(usedPostNames([source], source.id)).toEqual({});
  });

  it("supports single legacy replies and links pasted into the message", () => {
    const old = {
      ...source,
      publicReplyMessages: [],
      dmMessage: "Notes (https://example.org/old?item=7).",
      trackedLinks: [],
    };
    expect(campaignMessages(old)).toMatchObject({
      publicReplyMessages: ["Sent"],
      dmMessage: "Notes ({link}).",
    });
    expect(campaignMessages(old, "edit").dmMessage).toBe(old.dmMessage);
  });

  it("keeps a link required for a copied button even without an inline token", () => {
    const linked = campaignMessages({ ...source, dmMessage: "Notes" });
    const plain = campaignMessages({ ...source, trackedLinks: [], dmMessage: "Thanks" });
    expect(linked.dmMessage).toBe("Notes {link}");
    expect(plain.dmMessage).toBe("Thanks");
  });

  it("removes pasted URLs from other replies only when reusing them", () => {
    const old = {
      ...source,
      publicReplyMessages: ["Sent", "https://example.org/old"],
      followUpMessage: "Thanks. https://example.org/last",
    };
    expect(campaignMessages(old).publicReplyMessages).toEqual(["Sent", ""]);
    expect(campaignMessages(old).followUpMessage).not.toContain("example.org");
    expect(campaignMessages(old, "edit").followUpMessage).toBe(old.followUpMessage);
  });

  it("preserves destinations in edit mode and starts clean on Blank", () => {
    expect(campaignMessages(source, "edit")).toMatchObject({
      trackedDestinationUrl: "https://example.org/notes",
      secondaryDestinationUrl: "https://example.org/slides",
    });
    expect(campaignMessages()).toMatchObject({
      dmMessage: "",
      publicReplyMessages: [""],
      openingDmEnabled: false,
      requireFollow: false,
      linkOpen: false,
      secondLinkOpen: false,
      followUpEnabled: false,
      followUpDelayMinutes: 0,
    });
  });
});
