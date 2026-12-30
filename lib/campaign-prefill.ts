import { replaceMessageUrls } from "@/lib/tracking/message";

export interface LoadedCampaign {
  id: string;
  name: string;
  postId: string | null;
  postUrl: string | null;
  extraPostIds: string[];
  pendingNextReel: boolean;
  matchAnyPost: boolean;
  keywords: string[];
  matchAnyWord: boolean;
  dmTriggerEnabled: boolean;
  dmMessage: string;
  openingDmEnabled: boolean;
  openingDmMessage: string | null;
  openingDmButtonLabel: string | null;
  linkButtonLabel: string | null;
  requireFollow: boolean;
  followPromptMessage: string | null;
  followPromptButtonLabel: string | null;
  followUpEnabled: boolean;
  followUpMessage: string | null;
  followUpDelayMinutes: number | null;
  publicReplyEnabled: boolean;
  publicReplyMessage: string | null;
  publicReplyMessages: string[];
  isActive: boolean;
  instagramAccountId: string;
  trackedLinks?: { destinationUrl: string; label?: string | null }[];
}

// The campaigns endpoint returns newest first. An explicit source (Duplicate)
// must never silently fall back to a different campaign.
export function campaignSource(
  campaigns: LoadedCampaign[],
  accountId: string,
  sourceId?: string
) {
  return sourceId
    ? campaigns.find((c) => c.id === sourceId)
    : campaigns.find((c) => c.instagramAccountId === accountId);
}

// postId -> name of the campaign already covering it, to flag in the post picker.
export function usedPostNames(
  campaigns: Pick<LoadedCampaign, "id" | "name" | "postId" | "extraPostIds">[],
  exceptId?: string
) {
  const map: Record<string, string> = {};
  for (const c of campaigns) {
    if (c.id === exceptId) continue;
    for (const postId of [c.postId, ...c.extraPostIds]) {
      if (postId) map[postId] = c.name;
    }
  }
  return map;
}

// Only message settings belong in a preset. Names, triggers and delivery history
// stay on the original campaign. Editing and duplicating keep the actual
// destinations; a new campaign based on a recent one starts without them.
export function campaignMessages(
  c?: LoadedCampaign,
  mode: "new" | "edit" | "duplicate" = "new"
) {
  const [primary, secondary] = c?.trackedLinks ?? [];
  const exact = mode !== "new";
  const text = (message: string | null = "", replacement = "") =>
    exact ? message ?? "" : replaceMessageUrls(message ?? "", replacement);
  const replies = c?.publicReplyMessages?.length
    ? c.publicReplyMessages
    : [c?.publicReplyMessage ?? ""];
  let dmMessage = text(c?.dmMessage, "{link}");
  if (!exact && primary && !/\{link\}/i.test(dmMessage)) {
    dmMessage = `${dmMessage.trim()} {link}`;
  }

  return {
    publicReplyEnabled: c?.publicReplyEnabled ?? false,
    publicReplyMessages: replies.map((reply) => text(reply)),
    openingDmEnabled: c?.openingDmEnabled ?? false,
    openingDmMessage: text(c?.openingDmMessage),
    openingDmButtonLabel: c?.openingDmButtonLabel ?? "",
    requireFollow: c?.requireFollow ?? false,
    followPromptMessage: text(c?.followPromptMessage),
    followPromptButtonLabel: c?.followPromptButtonLabel ?? "i'm following",
    dmMessage,
    linkOpen: Boolean(primary),
    trackedDestinationUrl: exact ? primary?.destinationUrl ?? "" : "",
    linkButtonLabel: c?.linkButtonLabel ?? "Open link",
    secondLinkOpen: Boolean(secondary),
    secondaryDestinationUrl: exact ? secondary?.destinationUrl ?? "" : "",
    secondaryButtonLabel: secondary?.label ?? "Open link",
    followUpEnabled: c?.followUpEnabled ?? false,
    followUpMessage: text(c?.followUpMessage),
    followUpDelayMinutes: c?.followUpDelayMinutes ?? 0,
  };
}
