import { useCallback, useEffect, useState } from "react";
import type { Variant, VariantPatch } from "../components/admin/socialApi";
import { isBufferDraft, parseTags } from "../components/admin/socialCore";

/** What the admin typed for one platform of a social post and did not save. `tags` is the field's raw text. */
export type SocialDraft = { title?: string; text?: string; tags?: string; day?: string; time?: string };
export type Words = { title: string; text: string; tags: string };

export const wordsOf = (v: Variant, draft?: SocialDraft): Words => ({
  title: draft?.title ?? v.title,
  text: draft?.text ?? v.text,
  tags: draft?.tags ?? v.hashtags.join(" "),
});

/** Fields with the server's name for them, so what was sent can be dropped from the draft. */
export const wordsPatch = (w: Words): VariantPatch => ({ text: w.text, title: w.title, hashtags: parseTags(w.tags) });

/** Text that is not saved yet. A picked day and time is not text: it is kept, but only "Plan" uses it. */
export function hasUnsaved(v: Variant, draft?: SocialDraft): boolean {
  if (!draft || v.status === "posted" || v.status === "scheduled" || isBufferDraft(v)) return false;
  const w = wordsOf(v, draft);
  return w.title.trim() !== v.title || w.text.trim() !== v.text || parseTags(w.tags).join(" ") !== v.hashtags.join(" ");
}

const KEY = "sq:social-drafts";

function read(): Record<number, SocialDraft> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "{}") ?? {};
  } catch {
    return {};
  }
}

/** Unsaved social texts, kept for this browser tab: switching platform, closing the post, another admin tab and
 *  a reload all keep them. */
export function useSocialDrafts() {
  const [drafts, setDrafts] = useState(read);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(drafts));
    } catch {
      /* storage blocked or full: the drafts still live as long as the tab is open */
    }
  }, [drafts]);

  const change = useCallback((id: number, patch: SocialDraft) => {
    setDrafts((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  }, []);

  /** Drops what was saved. A field typed in again while the save ran no longer equals what was sent, so it stays. */
  const settle = useCallback((id: number, sent: SocialDraft) => {
    setDrafts((all) => {
      const left = { ...all[id] };
      for (const k of Object.keys(sent) as (keyof SocialDraft)[]) if (left[k] === sent[k]) delete left[k];
      const next = { ...all };
      if (Object.keys(left).length) next[id] = left;
      else delete next[id];
      return next;
    });
  }, []);

  return { drafts, change, settle };
}
