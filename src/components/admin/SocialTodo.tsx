/** Social tab, Posts: what waits for the owner, one row per platform with what to do about it right there. */
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import copy from "copy-to-clipboard";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { hasUnsaved, wordsOf, wordsPatch, type SocialDraft } from "../../hooks/useSocialDrafts";
import { useSocialSends } from "../../hooks/useSocialSends";
import { fadeIn, reducedFade } from "../../motion/variants";
import { ErrorLine, OpenBuffer, PlatformIcon } from "./SocialBits";
import { PLATFORM_LABEL, messageOf, updateVariant, type Account, type Platform, type SocialPost, type Variant } from "./socialApi";
import { composeText, fmtBoth, isBeingPosted, needsOf, parseTags, resultOf, type Need } from "./socialCore";

/** More rows than this start folded, so the list of posts stays near. */
const FOLD = 4;

/** What to do, and why, in a few words. */
function wordsFor({ kind, variant, at, online }: Need, now: number): { what: string; why: string } {
  const name = PLATFORM_LABEL[variant.platform];
  const when = at ? fmtBoth(at, now) : "";
  const others = online.length ? `Online on ${online.map((p) => PLATFORM_LABEL[p]).join(", ")}.`
    : at && Date.parse(at) <= now + 60_000 ? "The others are being posted." : `The others go online ${when}.`;
  switch (kind) {
    case "failed": return { what: `Failed on ${name}`, why: variant.error || "Open it to try again." };
    case "reconnect": return { what: `Connect ${name} again`, why: `Buffer lost this account. ${isBeingPosted(variant, now) ? "The post was due" : "The post is due"} ${when}.` };
    case "late": return { what: `Post on ${name}`, why: `Planned for ${when}.` };
    case "buffer": return { what: `Schedule on ${name}`, why: "Draft in Buffer, not scheduled yet." };
    case "unplanned": return { what: `Schedule on ${name}`, why: others };
    case "now":
    case "soon": return { what: `Post on ${name}`, why: others };
  }
}

function Row({ need, lost, done, now, draft, onDone, onSettled, onPost, onOpen, onPublish }: {
  need: Need;
  /** Buffer can't post to this account now. */
  lost: boolean;
  /** Marked as posted here a moment ago. */
  done: boolean;
  now: number;
  draft?: SocialDraft;
  onDone: () => void;
  onSettled: (id: number, sent: SocialDraft) => void;
  onPost: (p: SocialPost) => void;
  onOpen: () => void;
  onPublish: () => void;
}) {
  const reduce = useReducedMotionSafe();
  const { kind, post, variant: v } = need;
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { what, why } = wordsFor(need, now);
  const sent = useSocialSends()[v.id];
  const { running, text: sendingText } = resultOf(v, sent, post.kind, now);
  // Text that was typed and not saved counts, as in the opened post.
  const words = wordsOf(v, draft);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copyText = () => {
    setError(null);
    if (copy(composeText(v.platform, words.text, parseTags(words.tags)))) setCopied(true);
    else setError("The text could not be copied. Open the post and copy it by hand.");
  };
  const markPosted = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await updateVariant(v.id, { ...(hasUnsaved(v, draft) ? wordsPatch(words) : {}), status: "posted" });
      onDone();
      onPost(next);
      onSettled(v.id, words);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  let actions;
  if (done) actions = <button type="button" className="so-quiet" onClick={onOpen}>Add the link</button>;
  else if (running) actions = <span className="so-need-busy" role="status"><SwapText>{sendingText}</SwapText></span>;
  else if (kind === "reconnect" || (kind === "buffer" && lost)) actions = <OpenBuffer className="so-quiet is-strong" />;
  else if (kind === "buffer" || kind === "unplanned") actions = <button type="button" className="so-quiet is-strong" onClick={onPublish}>Post or schedule</button>;
  else if (kind === "failed") actions = <button type="button" className="so-quiet is-strong" onClick={onOpen}>Open post</button>;
  else {
    actions = (
      <>
        <button type="button" className="so-quiet" onClick={copyText}>
          <SwapText reserveWidth={["Copy text", "Copied"]}>{copied ? "Copied" : "Copy text"}</SwapText>
        </button>
        {post.kind !== "text" && post.media_url && (
          <a className="so-quiet" href={post.media_url} target="_blank" rel="noopener noreferrer">Open {post.kind}</a>
        )}
        <button type="button" className="so-quiet is-strong" onClick={() => void markPosted()} disabled={busy}>
          <SwapText reserveWidth={["Mark as posted", "Saving…"]}>{busy ? "Saving…" : "Mark as posted"}</SwapText>
        </button>
      </>
    );
  }

  return (
    <div className="so-need">
      <PlatformIcon platform={v.platform} size={20} />
      <button type="button" className="so-need-open" onClick={onOpen}>
        <span className="so-need-what"><SwapText>{done ? `Posted on ${PLATFORM_LABEL[v.platform]}` : what}</SwapText></span>
        <span className="so-need-name">{post.title}</span>
      </button>
      <p className="so-help so-need-why" role="status"><SwapText swapKey={done ? "done" : kind}>{done ? "Marked as posted now." : why}</SwapText></p>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={done ? "done" : running ? "running" : kind} className="so-need-acts" variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
          {actions}
        </motion.div>
      </AnimatePresence>
      <ErrorLine text={error ?? (sent?.step === "refused" && kind !== "failed" ? sent.error : null)} />
    </div>
  );
}

export default function SocialTodo({ posts, connected, now, drafts, onSettled, onPost, onOpen, onPublish }: {
  posts: SocialPost[];
  connected: Account[];
  now: number;
  drafts: Record<number, SocialDraft>;
  onSettled: (id: number, sent: SocialDraft) => void;
  onPost: (p: SocialPost) => void;
  onOpen: (postId: number, platform: Platform) => void;
  onPublish: (postId: number) => void;
}) {
  const reduce = useReducedMotionSafe();
  const [all, setAll] = useState(false);
  /** What was marked as posted here, as it was before: its row stays with the answer until this list is left. */
  const [before, setBefore] = useState<Record<number, Variant>>({});
  const isDone = (v: Variant) => v.status === "posted" && !!before[v.id];
  const done = new Set(posts.flatMap((p) => p.variants.filter(isDone).map((v) => v.id)));
  const needs = needsOf(posts.map((p) => ({ ...p, variants: p.variants.map((v) => (isDone(v) ? before[v.id] : v)) })), connected, now);
  const left = needs.filter((n) => !done.has(n.variant.id)).length;
  const folded = !all && needs.length > FOLD + 1;
  const shown = folded ? needs.slice(0, FOLD) : needs;

  return (
    <AutoHeight>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={needs.length ? "needs" : "nothing"} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
          {needs.length === 0 ? (
            <p className="so-help">Nothing needs you now.</p>
          ) : (
            <section className="surface so-todo" aria-labelledby="so-todo-title">
              <div className="so-todo-head">
                <h2 id="so-todo-title" className="font-display so-title"><SwapText swapKey={left ? "needs" : "nothing"}>{left ? "Needs you" : "Nothing needs you now"}</SwapText></h2>
                {left > 0 && <span className="admin-muted tnum"><SwapText>{left}</SwapText></span>}
              </div>
              <ul>
                <AnimatePresence initial={false}>
                  {shown.map((n) => (
                    <motion.li key={n.variant.id} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
                      <Row
                        need={n}
                        lost={!connected.some((c) => c.platform === n.variant.platform && c.ok)}
                        done={done.has(n.variant.id)}
                        now={now}
                        draft={drafts[n.variant.id]}
                        onDone={() => setBefore((b) => ({ ...b, [n.variant.id]: n.variant }))}
                        onSettled={onSettled}
                        onPost={onPost}
                        onOpen={() => onOpen(n.post.id, n.variant.platform)}
                        onPublish={() => onPublish(n.post.id)}
                      />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              {folded && <button type="button" className="so-quiet so-todo-all" onClick={() => setAll(true)}>Show all {needs.length}</button>}
            </section>
          )}
        </motion.div>
      </AnimatePresence>
    </AutoHeight>
  );
}
