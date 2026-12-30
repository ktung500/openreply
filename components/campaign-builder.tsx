"use client";

/**
 * Campaign Builder
 *
 * Two-pane campaign editor: a control panel on the left and a live phone
 * preview on the right. Used for both creating and editing a campaign.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AccountSelect, { type AccountOption } from "@/components/account-select";
import PostPicker from "@/components/post-picker";
import CampaignPreview, { type PreviewTab } from "@/components/campaign-preview";
import {
  campaignMessages,
  campaignSource,
  usedPostNames,
  type LoadedCampaign,
} from "@/lib/campaign-prefill";
import { readCache, writeCache } from "@/lib/client-cache";
import {
  IMPORT_QUEUE_KEY,
  IMPORT_ACCOUNT_KEY,
  type ImportRow,
} from "@/lib/import-queue";

type TriggerScope = "specific" | "any" | "next";
type MatchMode = "specific" | "any";

interface CampaignBuilderProps {
  mode: "new" | "edit";
  campaignId?: string;
  sourceId?: string;
  initialAccountId?: string;
}

function stagedImport() {
  try {
    const queue: ImportRow[] = JSON.parse(
      localStorage.getItem(IMPORT_QUEUE_KEY) ?? "[]"
    );
    const accountId = localStorage.getItem(IMPORT_ACCOUNT_KEY);
    if (accountId && Array.isArray(queue) && queue.length) {
      return { queue, accountId };
    }
  } catch {
    // Ignore malformed or unavailable browser storage.
  }
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </div>
  );
}

function Radio({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
        checked ? "border-accent bg-accent/5" : "border-border hover:border-border-hover"
      }`}
    >
      <span
        className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${
          checked ? "border-accent" : "border-zinc-500"
        }`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-accent" />}
      </span>
      <span className="flex-1 text-foreground">{children}</span>
    </button>
  );
}

function Toggle({
  on,
  onToggle,
}: {
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        on ? "bg-accent" : "bg-zinc-300"
      }`}
    >
      <span
        className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${
          on ? "left-6" : "left-1"
        }`}
      />
    </button>
  );
}

export default function CampaignBuilder({
  mode,
  campaignId,
  sourceId,
  initialAccountId,
}: CampaignBuilderProps) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);

  const [triggerScope, setTriggerScope] = useState<TriggerScope>("specific");
  const [postId, setPostId] = useState<string | null>(null);
  const [postUrl, setPostUrl] = useState<string | null>(null);
  const [postThumb, setPostThumb] = useState<string | null>(null);
  const [postCaption, setPostCaption] = useState("");

  const [campaigns, setCampaigns] = useState<LoadedCampaign[]>([]);
  const [preset, setPreset] = useState<LoadedCampaign>();
  const accountCampaigns = useMemo(
    () => campaigns.filter((c) => c.instagramAccountId === selectedAccountId),
    [campaigns, selectedAccountId]
  );
  const usedPosts = useMemo(
    () => usedPostNames(accountCampaigns, campaignId),
    [accountCampaigns, campaignId]
  );

  const [matchMode, setMatchMode] = useState<MatchMode>("specific");
  const [keywordText, setKeywordText] = useState("");
  const [dmTriggerEnabled, setDmTriggerEnabled] = useState(false);

  const [messages, setMessages] = useState(() => campaignMessages());
  const {
    publicReplyEnabled, publicReplyMessages,
    openingDmEnabled, openingDmMessage, openingDmButtonLabel,
    requireFollow, followPromptMessage, followPromptButtonLabel,
    dmMessage, linkOpen, trackedDestinationUrl, linkButtonLabel,
    secondLinkOpen, secondaryDestinationUrl, secondaryButtonLabel,
    followUpEnabled, followUpMessage, followUpDelayMinutes,
  } = messages;
  const hasLinkToken = /\{link\}/i.test(dmMessage);
  const linkInput = useRef<HTMLInputElement>(null);
  const secondLinkInput = useRef<HTMLInputElement>(null);

  function updateMessages(changes: Partial<typeof messages>) {
    setMessages((prev) => ({ ...prev, ...changes }));
  }

  function applyPreset(source?: LoadedCampaign) {
    setPreset(source);
    setMessages(campaignMessages(source));
    setError(null);
  }

  const [previewTab, setPreviewTab] = useState<PreviewTab>("dm");

  // CSV import queue. When present, each save advances to the next row instead
  // of returning to the campaigns list.
  const [importQueue, setImportQueue] = useState<ImportRow[] | null>(null);
  const [importTotal, setImportTotal] = useState(0);
  const isNewCampaign = mode === "new" && !importQueue;
  const needsLink = isNewCampaign && (
    hasLinkToken || Boolean(preset?.trackedLinks?.length) || Boolean(secondaryDestinationUrl.trim())
  );

  const keywords = useMemo(
    () =>
      keywordText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    [keywordText]
  );

  // Fetch the connected account's real avatar for the preview (cache-first so
  // it shows instantly on a return visit instead of a blank circle).
  useEffect(() => {
    if (!selectedAccountId) return;
    let cancelled = false;
    const cacheKey = `ig-avatar:${selectedAccountId}`;
    const cached = readCache<string | null>(cacheKey, 30 * 60 * 1000);
    // Hydrating state from cache is a legitimate effect use here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cached.data !== null) setAvatarUrl(cached.data);

    const params = new URLSearchParams({ instagramAccountId: selectedAccountId });
    fetch(`/api/instagram/profile?${params}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const url = d.success ? d.data.profilePictureUrl ?? null : null;
        setAvatarUrl(url);
        writeCache(cacheKey, url);
      })
      .catch(() => {
        if (!cancelled && cached.data === null) setAvatarUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAccountId]);

  // Resolve the source before exposing the form so a late response can never
  // replace typing. The same campaign list also drives the post picker.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/dashboard/stats")
        .then((r) => r.json())
        .catch(() => ({ success: false })),
      fetch("/api/automations", { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => ({ success: false })),
    ])
      .then(([stats, result]) => {
        if (cancelled) return;
        const accounts: AccountOption[] = stats.data?.instagramAccounts ?? [];
        const list: LoadedCampaign[] = result.success ? result.data : [];
        setAccounts(accounts);
        setCampaigns(list);

        if (mode === "edit") {
          const c = list.find((item) => item.id === campaignId);
          if (!c) return setNotFound(true);
          setSelectedAccountId(c.instagramAccountId);
          setName(c.name);
          setTriggerScope(
            c.matchAnyPost ? "any" : c.pendingNextReel ? "next" : "specific"
          );
          setPostId(c.postId);
          setPostUrl(c.postUrl);
          setMatchMode(c.matchAnyWord ? "any" : "specific");
          setKeywordText(c.keywords.join(", "));
          setDmTriggerEnabled(c.dmTriggerEnabled);
          setIsActive(c.isActive);
          setMessages(campaignMessages(c, "edit"));
          return;
        }

        const staged = !sourceId && !initialAccountId && stagedImport();
        if (staged && accounts.some((a) => a.id === staged.accountId)) {
          setSelectedAccountId(staged.accountId);
          setImportQueue(staged.queue);
          setImportTotal(staged.queue.length);
          prefillFromRow(staged.queue[0]);
          return;
        }
        const accountId =
          accounts.find((a) => a.id === initialAccountId)?.id ??
          stats.data?.selectedInstagramAccountId ??
          accounts[0]?.id ??
          "";
        const source = campaignSource(list, accountId, sourceId);
        if (sourceId && !source) return setNotFound(true);
        setSelectedAccountId(source?.instagramAccountId ?? accountId);
        applyPreset(source);
        if (sourceId && source) {
          // The DM trigger stays off: two campaigns sharing it would both
          // answer the same DM.
          setMatchMode(source.matchAnyWord ? "any" : "specific");
          setKeywordText(source.keywords.join(", "));
          setMessages(campaignMessages(source, "duplicate"));
        }
      })
      .catch(() => {
        if (!cancelled) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, campaignId, sourceId, initialAccountId]);

  function prefillFromRow(row: ImportRow) {
    setName(row.name ?? "");
    setTriggerScope("specific");
    setPostId(null);
    setPostUrl(null);
    setPostThumb(null);
    setPostCaption("");
    setMatchMode("specific");
    setDmTriggerEnabled(false);
    setKeywordText((row.keywords ?? []).join(", "));
    setMessages({
      ...campaignMessages(),
      dmMessage: row.dmMessage ?? "",
      publicReplyEnabled: Boolean(row.publicReply),
      publicReplyMessages: [row.publicReply || ""],
      openingDmEnabled: Boolean(row.openingDmMessage),
      openingDmMessage: row.openingDmMessage ?? "",
      openingDmButtonLabel:
        row.openingDmButtonLabel || (row.openingDmMessage ? "Send link" : ""),
      trackedDestinationUrl: row.trackedUrl ?? "",
      linkOpen: Boolean(row.trackedUrl),
    });
    setError(null);
  }

  const username =
    accounts.find((a) => a.id === selectedAccountId)?.username ?? "yourbrand";

  function handlePostSelect(
    id: string,
    url?: string,
    thumb?: string,
    caption?: string
  ) {
    setPostId(id);
    setPostUrl(url ?? null);
    setPostThumb(thumb ?? null);
    setPostCaption(caption ?? "");
  }

  function ensureLinkToken() {
    if (trackedDestinationUrl.trim() && !hasLinkToken) {
      updateMessages({ dmMessage: `${dmMessage.trim()} {link}`.trim() });
    }
  }

  async function handleSubmit(activeValue: boolean) {
    setError(null);

    if (!selectedAccountId) return setError("Connect an Instagram account first.");
    if (triggerScope === "specific" && !postId)
      return setError("Pick a post or reel to trigger the campaign.");
    if (matchMode === "specific" && keywords.length === 0)
      return setError("Add at least one keyword, or switch to any word.");
    if (!dmMessage.trim()) return setError("Add the DM with the link.");
    if (openingDmEnabled && (!openingDmMessage.trim() || !openingDmButtonLabel.trim()))
      return setError("Your opening DM needs a message and a button label.");

    if (isNewCampaign) {
      if (linkInput.current && !linkInput.current.reportValidity()) return;
      if (secondLinkInput.current && !secondLinkInput.current.reportValidity()) return;
    }

    setSaving(true);

    const payload = {
      name: name.trim() || `Campaign for @${username}`,
      instagramAccountId: selectedAccountId,
      postId: triggerScope === "specific" ? postId : null,
      postUrl: triggerScope === "specific" ? postUrl : null,
      matchAnyPost: triggerScope === "any",
      pendingNextReel: triggerScope === "next",
      matchAnyWord: matchMode === "any",
      keywords: matchMode === "any" ? [] : keywords,
      dmTriggerEnabled,
      dmMessage,
      openingDmEnabled,
      openingDmMessage: openingDmEnabled ? openingDmMessage : null,
      openingDmButtonLabel: openingDmEnabled ? openingDmButtonLabel : null,
      publicReplyEnabled,
      publicReplyMessages: publicReplyEnabled
        ? publicReplyMessages.map((m) => m.trim()).filter(Boolean)
        : [],
      trackedDestinationUrl: trackedDestinationUrl.trim() || "",
      linkButtonLabel: linkButtonLabel.trim() || "Open link",
      secondaryDestinationUrl: secondaryDestinationUrl.trim() || "",
      secondaryButtonLabel: secondaryButtonLabel.trim() || "Open link",
      requireFollow,
      followPromptMessage: requireFollow ? followPromptMessage.trim() : "",
      followPromptButtonLabel: requireFollow
        ? followPromptButtonLabel.trim() || "i'm following"
        : "",
      followUpEnabled,
      followUpMessage: followUpEnabled ? followUpMessage.trim() : "",
      followUpDelayMinutes: followUpEnabled ? followUpDelayMinutes : 0,
      isActive: activeValue,
    };

    try {
      const res =
        mode === "new"
          ? await fetch("/api/automations", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch(`/api/automations?id=${campaignId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
      const data = await res.json();
      if (data.success) {
        if (importQueue && importQueue.length > 1) {
          // Flag the newly assigned post on the next imported row.
          setCampaigns((prev) => [data.data, ...prev]);
          const remaining = importQueue.slice(1);
          try {
            window.localStorage.setItem(
              IMPORT_QUEUE_KEY,
              JSON.stringify(remaining)
            );
          } catch {
            // ignore
          }
          setImportQueue(remaining);
          prefillFromRow(remaining[0]);
          setSaving(false);
          if (typeof window !== "undefined") window.scrollTo({ top: 0 });
          return;
        }
        if (importQueue) {
          try {
            window.localStorage.removeItem(IMPORT_QUEUE_KEY);
            window.localStorage.removeItem(IMPORT_ACCOUNT_KEY);
          } catch {
            // ignore
          }
        }
        // refresh() busts the router cache so the list reflects the save
        // instead of landing on a stale (empty) campaigns page.
        router.push("/campaigns");
        router.refresh();
      } else {
        // Surface the specific field that failed validation instead of a
        // generic "Invalid input".
        const fieldErrors = data.details?.fieldErrors as
          | Record<string, string[]>
          | undefined;
        const firstField = fieldErrors && Object.keys(fieldErrors)[0];
        setError(
          firstField
            ? `${firstField}: ${fieldErrors[firstField][0]}`
            : data.error ?? "Failed to save campaign"
        );
        if (typeof window !== "undefined")
          window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch {
      setError("Failed to save campaign");
    } finally {
      setSaving(false);
    }
  }

  // Skip the current imported row without saving a campaign for it, advancing
  // to the next one (or finishing the import if it was the last).
  function skipRow() {
    if (!importQueue) return;
    setError(null);
    if (importQueue.length > 1) {
      const remaining = importQueue.slice(1);
      try {
        window.localStorage.setItem(IMPORT_QUEUE_KEY, JSON.stringify(remaining));
      } catch {
        // ignore
      }
      setImportQueue(remaining);
      prefillFromRow(remaining[0]);
      if (typeof window !== "undefined") window.scrollTo({ top: 0 });
      return;
    }
    // Last row skipped — finish the import.
    try {
      window.localStorage.removeItem(IMPORT_QUEUE_KEY);
      window.localStorage.removeItem(IMPORT_ACCOUNT_KEY);
    } catch {
      // ignore
    }
    router.push("/campaigns");
    router.refresh();
  }

  if (loading) {
    return <div className="panel h-64 rounded" />;
  }

  if (notFound) {
    return (
      <div className="panel rounded p-8 text-center">
        <p className="text-sm text-muted">Campaign not found.</p>
        <button
          onClick={() => router.push("/campaigns")}
          className="mt-4 rounded border border-border px-4 py-2 text-sm text-muted hover:text-foreground"
        >
          Back to campaigns
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {importQueue && (
        <div className="rounded border border-accent/30 bg-accent/5 px-4 py-3 text-sm">
          <span className="font-medium text-foreground">
            Importing {importTotal - importQueue.length + 1} of {importTotal}.
          </span>{" "}
          <span className="text-muted">
            Fields are prefilled from your CSV. Pick the reel, edit anything, and
            save to load the next one — or Skip if you don&rsquo;t want this one.
          </span>
        </div>
      )}

      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className={`flex min-w-0 items-center gap-3 ${isNewCampaign ? "flex-1" : ""}`}>
          {mode === "edit" ? (
            <>
              <span className="truncate text-sm font-semibold text-foreground">
                {name || "Untitled campaign"}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-xs font-semibold ${
                  isActive ? "bg-success/15 text-success" : "bg-zinc-500/15 text-muted"
                }`}
              >
                {isActive ? "LIVE" : "PAUSED"}
              </span>
            </>
          ) : isNewCampaign && !sourceId && accountCampaigns.length > 0 ? (
            <label className="flex min-w-0 max-w-[300px] flex-1 items-center gap-2 text-sm">
              <span className="shrink-0 text-muted">Based on</span>
              <select
                value={preset?.id ?? ""}
                disabled={saving}
                onChange={(event) =>
                  applyPreset(accountCampaigns.find((c) => c.id === event.target.value))
                }
                className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-2 py-2 text-sm text-foreground focus:border-accent/40"
              >
                {accountCampaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
                <option value="">Blank</option>
              </select>
            </label>
          ) : (
            <span className="truncate text-sm text-muted">
              {sourceId && preset ? `Copy of ${preset.name}` : "New campaign"}
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {importQueue && (
            <button
              type="button"
              onClick={skipRow}
              disabled={saving}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
            >
              {importQueue.length > 1 ? "Skip" : "Skip & finish"}
            </button>
          )}
          {mode === "edit" &&
            (isActive ? (
              <button
                type="button"
                onClick={() => handleSubmit(false)}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSubmit(true)}
                disabled={saving}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50"
              >
                Go Live
              </button>
            ))}
          <button
            type="button"
            onClick={() => handleSubmit(mode === "new" ? true : isActive)}
            disabled={saving}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? "Saving…" : mode === "new" ? "Go Live" : "Save changes"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr] lg:gap-8">
      {/* Left: controls */}
      <div className="space-y-8">
        {error && (
          <div className="rounded border border-error/20 bg-error/10 p-3 text-sm text-error">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <label className="text-sm font-semibold text-foreground">
            Campaign name{" "}
            <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. YC referral"
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
            maxLength={100}
          />
          {accounts.length > 1 && (
            <div className="pt-2">
              <AccountSelect
                accounts={accounts}
                value={selectedAccountId}
                onChange={(id) => {
                  setSelectedAccountId(id);
                  setPostId(null);
                  setPostUrl(null);
                  setPostThumb(null);
                  setPostCaption("");
                  if (isNewCampaign && !sourceId) {
                    setTriggerScope("specific");
                    setMatchMode("specific");
                    setKeywordText("");
                    setDmTriggerEnabled(false);
                    applyPreset(campaignSource(campaigns, id));
                  }
                }}
                includeAll={false}
                label="Instagram account"
              />
            </div>
          )}
        </div>

        <Section title="When someone comments on">
          <Radio
            checked={triggerScope === "specific"}
            onSelect={() => setTriggerScope("specific")}
          >
            a specific post or reel
          </Radio>
          {triggerScope === "specific" && (
            <div className="rounded-lg border border-border p-2">
              <PostPicker
                key={selectedAccountId}
                selectedPostIds={postId ? [postId] : []}
                instagramAccountId={selectedAccountId}
                usedPostIds={usedPosts}
                onSelect={handlePostSelect}
              />
            </div>
          )}
          <Radio
            checked={triggerScope === "any"}
            onSelect={() => setTriggerScope("any")}
          >
            any post or reel
          </Radio>
          <Radio
            checked={triggerScope === "next"}
            onSelect={() => setTriggerScope("next")}
          >
            next post or reel
          </Radio>
        </Section>

        <Section title="And this comment has">
          <Radio
            checked={matchMode === "specific"}
            onSelect={() => setMatchMode("specific")}
          >
            a specific word or words
          </Radio>
          {matchMode === "specific" && (
            <div className="space-y-1">
              <input
                value={keywordText}
                onChange={(e) => setKeywordText(e.target.value)}
                placeholder="Enter a word or multiple"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
              />
              <p className="text-xs text-muted">Use commas to separate words</p>
            </div>
          )}
          <Radio
            checked={matchMode === "any"}
            onSelect={() => setMatchMode("any")}
          >
            any word
          </Radio>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <span className="text-sm text-foreground">
              also reply when someone DMs{" "}
              {matchMode === "any" ? "anything" : "these words"}
            </span>
            <Toggle
              on={dmTriggerEnabled}
              onToggle={() => setDmTriggerEnabled(!dmTriggerEnabled)}
            />
          </div>
          {dmTriggerEnabled && (
            <p className="text-xs text-muted">
              {matchMode === "any"
                ? "Every DM to this account gets the reply below — use with care."
                : "A DM containing any of these words gets the same reply, no comment needed."}
            </p>
          )}
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
            <span className="text-sm text-foreground">
              reply to their comments under the post
            </span>
            <Toggle
              on={publicReplyEnabled}
              onToggle={() => updateMessages({ publicReplyEnabled: !publicReplyEnabled })}
            />
          </div>
          {publicReplyEnabled && (
            <div className="space-y-2">
              {publicReplyMessages.map((msg, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={msg}
                    onChange={(e) =>
                      updateMessages({
                        publicReplyMessages: publicReplyMessages.map((m, idx) =>
                          idx === i ? e.target.value : m
                        ),
                      })
                    }
                    placeholder="Sent you a DM! 📩"
                    maxLength={1000}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  />
                  {publicReplyMessages.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateMessages({
                          publicReplyMessages: publicReplyMessages.filter((_, idx) => idx !== i),
                        })
                      }
                      className="shrink-0 px-2 text-muted hover:text-error"
                      aria-label="Remove reply"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
              {publicReplyMessages.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    updateMessages({ publicReplyMessages: [...publicReplyMessages, ""] })
                  }
                  className="text-xs font-medium text-accent hover:underline"
                >
                  + Add another reply
                </button>
              )}
              <p className="text-xs text-muted">
                One is picked at random each time, so replies don&apos;t look
                identical.
              </p>
            </div>
          )}
        </Section>

        <Section title="They will get">
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">an opening DM</span>
              <Toggle
                on={openingDmEnabled}
                onToggle={() => updateMessages({ openingDmEnabled: !openingDmEnabled })}
              />
            </div>
            {openingDmEnabled && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={openingDmMessage}
                  onChange={(e) => updateMessages({ openingDmMessage: e.target.value })}
                  placeholder="Hey there! I'm so happy you're here 😊"
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <input
                  value={openingDmButtonLabel}
                  onChange={(e) => updateMessages({ openingDmButtonLabel: e.target.value })}
                  placeholder="Send me the link"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  maxLength={64}
                />
              </div>
            )}
          </div>
          <div className="mt-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">
                a follow requirement first
              </span>
              <Toggle
                on={requireFollow}
                onToggle={() => updateMessages({ requireFollow: !requireFollow })}
              />
            </div>
            {requireFollow && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={followPromptMessage}
                  onChange={(e) => updateMessages({ followPromptMessage: e.target.value })}
                  placeholder="quick favor before i send your link. i don't make any money from this, it's free. if you want to support me, just don't unfollow after, and star the repo on github if it helps you. tap the button once you're following and i'll send it over"
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <input
                  value={followPromptButtonLabel}
                  onChange={(e) => updateMessages({ followPromptButtonLabel: e.target.value })}
                  placeholder="i'm following"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                  maxLength={20}
                />
                <p className="text-xs text-muted">
                  We send the link only after they tap the button and Instagram
                  confirms the follow. If it can&apos;t be verified, we send it
                  anyway.
                </p>
              </div>
            )}
          </div>
        </Section>

        <Section title="And then, they will get">
          <div className="rounded-lg border border-border p-3 space-y-2">
            <span className="text-sm text-foreground">a DM with a link</span>
            <textarea
              value={dmMessage}
              onChange={(e) => updateMessages({ dmMessage: e.target.value })}
              placeholder="Write a message"
              rows={3}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
              maxLength={1000}
            />
            {linkOpen || needsLink ? (
              <div className="space-y-2">
                <input
                  ref={linkInput}
                  type="url"
                  required={needsLink}
                  value={trackedDestinationUrl}
                  onChange={(e) =>
                    updateMessages({ linkOpen: true, trackedDestinationUrl: e.target.value })
                  }
                  onBlur={ensureLinkToken}
                  placeholder="https://yourlink.com/offer"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                />
                <input
                  value={linkButtonLabel}
                  onChange={(e) => updateMessages({ linkButtonLabel: e.target.value })}
                  placeholder="Button label (e.g. Open link)"
                  maxLength={20}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                />
                {secondLinkOpen ? (
                  <div className="space-y-2 border-t border-border pt-2">
                    <input
                      ref={secondLinkInput}
                      type="url"
                      value={secondaryDestinationUrl}
                      onChange={(e) =>
                        updateMessages({ secondaryDestinationUrl: e.target.value })
                      }
                      placeholder="https://yourlink.com/second"
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                    />
                    <input
                      value={secondaryButtonLabel}
                      onChange={(e) => updateMessages({ secondaryButtonLabel: e.target.value })}
                      placeholder="Second button label"
                      maxLength={20}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateMessages({ secondLinkOpen: true })}
                    className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
                  >
                    + Add A Second Link
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => updateMessages({ linkOpen: true })}
                className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
              >
                + Add A Link
              </button>
            )}
            <p className="text-xs text-muted">
              {"{link}"} inserts the tracked link; {"{username}"} personalizes.
            </p>
          </div>
          <div className="mt-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-foreground">
                a follow-up thank-you message
              </span>
              <Toggle
                on={followUpEnabled}
                onToggle={() => updateMessages({ followUpEnabled: !followUpEnabled })}
              />
            </div>
            {followUpEnabled && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={followUpMessage}
                  onChange={(e) => updateMessages({ followUpMessage: e.target.value })}
                  placeholder="Btw just wanted to say thanks for following me, I appreciate the support 🙌"
                  rows={3}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none resize-none"
                  maxLength={1000}
                />
                <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                  <span className="text-xs text-muted">Send it</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={followUpDelayMinutes}
                    onChange={(e) =>
                      updateMessages({
                        followUpDelayMinutes: Math.max(
                          0, Math.min(1440, Math.floor(Number(e.target.value) || 0))
                        ),
                      })
                    }
                    className="w-20 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-foreground focus:border-accent/40 focus:outline-none"
                  />
                  <span className="text-xs text-muted">
                    minutes after the link
                  </span>
                </div>
                <p className="text-xs text-muted">
                  {followUpDelayMinutes > 0
                    ? `Sent ${followUpDelayMinutes} min after they tap through.`
                    : "Sent right after they tap through."}
                  {" {username}"} personalizes it. Max 24 hours, to stay inside
                  Instagram&apos;s messaging window.
                </p>
              </div>
            )}
          </div>
        </Section>
      </div>

      {/* Right: preview */}
      <div>
        <p className="mb-4 text-sm text-muted">Preview</p>
        <div className="flex justify-center lg:sticky lg:top-6 lg:block">
          <CampaignPreview
            tab={previewTab}
            onTabChange={setPreviewTab}
            username={username}
            avatarUrl={avatarUrl}
            postThumb={postThumb}
            caption={postCaption}
            sampleComment={keywords[0] ?? ""}
            dmTriggerEnabled={dmTriggerEnabled}
            publicReplyEnabled={publicReplyEnabled}
            publicReplyMessage={publicReplyMessages.find((m) => m.trim()) ?? ""}
            openingDmEnabled={openingDmEnabled}
            openingDmMessage={openingDmMessage}
            openingDmButtonLabel={openingDmButtonLabel}
            revealMessage={dmMessage}
            hasLink={Boolean(trackedDestinationUrl.trim())}
            linkButtonLabel={linkButtonLabel || "Open link"}
            linkUrl={trackedDestinationUrl.trim() || undefined}
            hasSecondLink={
              secondLinkOpen && Boolean(secondaryDestinationUrl.trim())
            }
            secondLinkButtonLabel={secondaryButtonLabel || "Open link"}
            requireFollow={requireFollow}
            followPromptMessage={followPromptMessage}
            followPromptButtonLabel={followPromptButtonLabel || "i'm following"}
            followUpEnabled={followUpEnabled}
            followUpMessage={followUpMessage}
            followUpDelayMinutes={followUpDelayMinutes}
          />
        </div>
      </div>
      </div>
    </div>
  );
}
