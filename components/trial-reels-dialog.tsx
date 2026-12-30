"use client";

/**
 * Trial Reels Dialog
 *
 * Adds or removes the extra reels a campaign covers. They share the campaign's
 * keywords, messages, links and stats.
 */

import { useEffect, useRef, useState } from "react";
import PostPicker from "@/components/post-picker";
import { usedPostNames, type LoadedCampaign } from "@/lib/campaign-prefill";

type DialogCampaign = Pick<
  LoadedCampaign,
  "id" | "name" | "postId" | "extraPostIds" | "instagramAccountId" | "isActive"
>;

interface TrialReelsDialogProps {
  campaign: DialogCampaign;
  /** Every loaded campaign, to flag reels another one already covers. */
  campaigns: DialogCampaign[];
  onClose: () => void;
  onSaved: (extraPostIds: string[]) => void;
}

export default function TrialReelsDialog({
  campaign,
  campaigns,
  onClose,
  onSaved,
}: TrialReelsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(campaign.extraPostIds);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const activeElsewhere = usedPostNames(
    campaigns.filter((c) => c.isActive),
    campaign.id
  );
  const overlap = selected.find((id) => activeElsewhere[id]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/automations?id=${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extraPostIds: selected }),
      });
      const data = await res.json();
      if (data.success) return onSaved(data.data.extraPostIds);
      setError(data.error ?? "Failed to save trial reels");
    } catch {
      setError("Failed to save trial reels");
    }
    setSaving(false);
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
      aria-labelledby="trial-reels-title"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-border bg-background text-foreground backdrop:bg-black/60"
    >
      <div className="space-y-4 p-4">
        <div>
          <h2 id="trial-reels-title" className="text-sm font-semibold">
            Trial reels
          </h2>
          <p className="truncate text-sm text-muted">{campaign.name}</p>
        </div>
        <div className="min-h-[21rem]">
          <PostPicker
            selectedPostIds={selected}
            instagramAccountId={campaign.instagramAccountId}
            usedPostIds={usedPostNames(campaigns, campaign.id)}
            hiddenPostId={campaign.postId}
            trialsFirst
            onSelect={(id) =>
              setSelected((prev) =>
                prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
              )
            }
          />
        </div>
        <p
          role="status"
          className={`min-h-8 text-xs ${error ? "text-error" : "text-warning"}`}
        >
          {error ??
            (overlap &&
              `Pause "${activeElsewhere[overlap]}", or commenters may get two public replies.`)}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
