/** Social tab: one opened post. The video beside the text of one platform, its time, and what to do with it. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import copy from "copy-to-clipboard";
import { Button, Field } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { hasUnsaved, wordsOf, type SocialDraft, type Words } from "../../hooks/useSocialDrafts";
import { fadeIn, reducedFade } from "../../motion/variants";
import { Dialog, ErrorLine, MarkIcon, PlatformIcon, Reveal } from "./SocialBits";
import { BackButton, FilePick, KindGlyph, KindLine } from "./SocialPosts";
import type { UploadState } from "./SocialTab";
import {
  ACCEPT, MARK_LABEL, METRICS, PLATFORM_LABEL, deletePost, fileProblem, markOf, messageOf, updatePost, updateVariant,
  type Platform, type PlatformRule, type SocialData, type SocialPost, type Variant, type VariantPatch,
} from "./socialApi";
import { composeText, countChars, fmtDay, fmtMoment, fromWall, parseTags, suggestTimes, toWall, type Wall } from "./socialCore";

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const fmt = (n: number) => n.toLocaleString("en-US");

/* ------------------------------------------------------------------ */
/*  The video or image                                                 */
/* ------------------------------------------------------------------ */
function Media({ post, upload, canUpload, onFile, onExpired }: {
  post: SocialPost;
  upload?: UploadState;
  canUpload: boolean;
  onFile: (f: File) => void;
  onExpired: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  // A signed address stops working after two hours: ask once for a new one, then say so.
  const [broken, setBroken] = useState<string | null>(null);
  const asked = useRef(false);
  const failed = () => {
    if (asked.current) setBroken(post.media_url);
    else {
      asked.current = true;
      onExpired();
      // The same address again means it was not the age: nothing will reload by itself.
      setBroken(post.media_url);
    }
  };
  const what = post.kind === "image" ? "image" : "video";
  const pick = (f: File) => {
    const p = fileProblem(post.kind, f);
    setProblem(p);
    if (!p) onFile(f);
  };
  const usable = post.media_url && broken !== post.media_url;

  return (
    <div className="so-media">
      {usable ? (
        post.kind === "image" ? (
          <img className="so-player" src={post.media_url as string} alt={post.title} onError={failed} />
        ) : (
          <video
            key={post.media_url}
            className="so-player"
            src={post.media_url as string}
            poster={post.poster_url ?? undefined}
            controls
            playsInline
            preload="metadata"
            aria-label={post.title}
            onError={failed}
          />
        )
      ) : (
        <div className="so-player so-player-empty">
          {post.poster_url && <img src={post.poster_url} alt="" />}
          <span className="so-player-note">
            {!post.poster_url && <KindGlyph kind={post.kind} />}
            {!post.has_media ? `No ${what} yet` : `This browser can't show the ${what} right now`}
          </span>
        </div>
      )}
      <FilePick
        quiet={post.has_media}
        label={upload?.busy ? upload.label : post.has_media ? `Replace ${what}` : `Add the ${what}`}
        accept={ACCEPT[post.kind]}
        name="media"
        disabled={!canUpload || !!upload?.busy}
        onFile={pick}
      />
      <ErrorLine text={problem ?? (upload?.error ? `The ${what} was not added. ${upload.error}` : null)} />
      <Reveal show={!!upload?.note}><p className="so-help">{upload?.note}</p></Reveal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Name                                                               */
/* ------------------------------------------------------------------ */
function Title({ post, onPost }: { post: SocialPost; onPost: (p: SocialPost) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(post.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (value.trim() === post.title) return setEditing(false);
    setBusy(true);
    setError(null);
    try {
      onPost(await updatePost(post.id, { title: value.trim() }));
      setEditing(false);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {editing ? (
        <form className="so-rename" onSubmit={save}>
          <Field autoFocus aria-label="Name of the post" name="title" maxLength={120} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
          <button type="submit" className="so-quiet is-strong" disabled={busy}>
            <SwapText reserveWidth={["Save name", "Saving…"]}>{busy ? "Saving…" : "Save name"}</SwapText>
          </button>
          <button type="button" className="so-quiet" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
        </form>
      ) : (
        <div className="so-name">
          <h2 className="font-display so-title">{post.title}</h2>
          <span className="admin-muted"><KindLine post={post} /></span>
          <button type="button" className="so-quiet" onClick={() => { setValue(post.title); setEditing(true); }}>Rename</button>
        </div>
      )}
      <ErrorLine text={error} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Pieces of one platform                                             */
/* ------------------------------------------------------------------ */
function Count({ text, aim, limit }: { text: string; aim?: [number, number]; limit?: number }) {
  const n = countChars(text);
  const over = limit !== undefined && n > limit;
  return (
    <span className={`so-count${over ? " is-over" : ""}`}>
      <span>{over ? `${n - limit} too many` : aim ? `Aim for ${aim[0]} to ${aim[1]}` : ""}</span>
      <span className="tnum">{n}{limit !== undefined && ` / ${limit}`}</span>
    </span>
  );
}

/** How the post reads: exactly the text that "Copy text" copies. */
function Preview({ platform, words }: { platform: Platform; words: Words }) {
  const tags = parseTags(words.tags);
  const body = words.text.trim();
  const whole = composeText(platform, body, tags);
  return (
    <section className="so-preview" aria-label="Preview">
      <div className="so-preview-head">
        <img src="/logo-512.png" alt="" width="28" height="28" />
        <span>Swish Quest</span>
        <PlatformIcon platform={platform} size={16} />
      </div>
      {platform === "reddit" && words.title.trim() && <p className="so-preview-title">{words.title.trim()}</p>}
      {whole ? (
        <p className="so-preview-text">{body}<span className="so-preview-tags">{whole.slice(body.length)}</span></p>
      ) : (
        platform !== "reddit" && <p className="so-preview-text admin-muted">No text yet</p>
      )}
    </section>
  );
}

function stateLine(v: Variant, now: number): string {
  if (v.status === "posted" && v.posted_at) return `Posted ${fmtMoment(v.posted_at, now)}`;
  if (v.status === "failed") return v.error ? `Failed. ${sentence(v.error)}` : "Failed";
  if (!v.planned_at || v.status === "draft" || v.status === "skipped") return MARK_LABEL[v.status];
  const when = fmtMoment(v.planned_at, now);
  if (v.status === "scheduled") return `Scheduled for ${when}`;
  return markOf(v, now) === "late" ? `Not posted yet. It was planned for ${when}` : `Planned for ${when}`;
}

type Action = "save" | "plan" | "unplan" | "skip" | "unskip" | "posted" | "unpost" | "link";
/** Fields with the server's name for them, so what was sent can be dropped from the draft. */
const wordsPatch = (w: Words): VariantPatch => ({ text: w.text, title: w.title, hashtags: parseTags(w.tags) });

/* ------------------------------------------------------------------ */
/*  One platform                                                       */
/* ------------------------------------------------------------------ */
function PlatformPane({ post, v, rule, now, draft, onDraft, onSettled, onPost }: {
  post: SocialPost;
  v: Variant;
  rule: PlatformRule;
  now: number;
  draft?: SocialDraft;
  onDraft: (id: number, patch: SocialDraft) => void;
  onSettled: (id: number, sent: SocialDraft) => void;
  onPost: (p: SocialPost) => void;
}) {
  const id = useId();
  const reduce = useReducedMotionSafe();
  const [busy, setBusy] = useState<Action | null>(null);
  const [done, setDone] = useState<Action | "copy" | "copyTitle" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [link, setLink] = useState(v.url);
  const [postedWhen, setPostedWhen] = useState<Wall>({ day: "", time: "" });

  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(null), 1800);
    return () => window.clearTimeout(t);
  }, [done]);

  const words = wordsOf(v, draft);
  const dirty = hasUnsaved(v, draft);
  const editable = v.status === "draft" || v.status === "planned" || v.status === "failed";
  const saved: Wall = v.planned_at && (v.status === "planned" || Date.parse(v.planned_at) > now) ? toWall(v.planned_at) : { day: "", time: "" };
  const when: Wall = { day: draft?.day ?? saved.day, time: draft?.time ?? saved.time };
  const moved = v.status === "planned" && (when.day !== saved.day || when.time !== saved.time);
  const today = toWall(now).day;
  const name = PLATFORM_LABEL[v.platform];
  const aim = post.kind === "text" ? (rule.aim_alone ?? rule.aim) : rule.aim;

  const run = async (action: Action, patch: VariantPatch, sent: SocialDraft = {}) => {
    if (busy) return;
    setBusy(action);
    setError(null);
    try {
      const next = await updateVariant(v.id, patch);
      onPost(next);
      onSettled(v.id, sent);
      setAsking(false);
      setDone(action);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  const moment = (): string | null => {
    if (!when.day || !when.time) {
      setError("Choose a day and a time first.");
      return null;
    }
    const iso = fromWall(when);
    if (!iso) setError("This time does not exist on that day, because the clock goes forward. Choose another time.");
    return iso;
  };
  const save = () => {
    const patch = dirty ? wordsPatch(words) : {};
    if (!moved) return run("save", patch, words);
    const planned_at = moment();
    if (planned_at) return run("save", { ...patch, planned_at }, { ...words, ...when });
  };
  const plan = () => {
    const planned_at = moment();
    if (planned_at) return run("plan", { ...(dirty ? wordsPatch(words) : {}), planned_at, status: "planned" }, { ...words, ...when });
  };
  const markPosted = (e: FormEvent) => {
    e.preventDefault();
    const posted_at = postedWhen.day && postedWhen.time ? fromWall(postedWhen) : null;
    if (!posted_at) return setError("Choose the day and time it went online.");
    void run("posted", { ...(dirty ? wordsPatch(words) : {}), status: "posted", url: link.trim(), posted_at }, { ...words, ...when });
  };
  const copyIt = (what: "copy" | "copyTitle") => {
    if (copy(what === "copyTitle" ? words.title.trim() : composeText(v.platform, words.text, parseTags(words.tags)))) setDone(what);
    else setError("The text could not be copied. Select it and copy it by hand.");
  };

  const copyButton = (
    <Button variant="secondary" onClick={() => copyIt("copy")} disabled={!words.text.trim()}>
      <SwapText reserveWidth={["Copy text", "Copied"]}>{done === "copy" ? "Copied" : "Copy text"}</SwapText>
    </Button>
  );
  const saveLabel = busy === "save" ? "Saving…" : done === "save" ? "Saved" : "Save";
  const saveButton = (
    <Button variant="secondary" onClick={() => void save()} softDisabled={!!busy || (!dirty && !moved)}>
      <SwapText reserveWidth={["Save", "Saving…", "Saved"]}>{saveLabel}</SwapText>
    </Button>
  );
  const quiet = (action: Action, label: string, press: () => void) => (
    <button type="button" className="so-quiet" onClick={press} disabled={!!busy}>
      <SwapText>{busy === action ? "Saving…" : label}</SwapText>
    </button>
  );
  // A plan whose time has passed was most likely posted at that time.
  const askPosted = () => {
    setError(null);
    setLink(v.url);
    setPostedWhen(toWall(markOf(v, now) === "late" && v.planned_at ? v.planned_at : now));
    setAsking(true);
  };

  let actions: ReactNode;
  if (asking) {
    actions = (
      <form className="so-ask" noValidate onSubmit={markPosted}>
        <div className="so-when-fields">
          <div className="so-field">
            <label className="so-label" htmlFor={`${id}-pday`}>Day it went online</label>
            <Field id={`${id}-pday`} name="posted_day" type="date" max={today} value={postedWhen.day} onChange={(e) => setPostedWhen((w) => ({ ...w, day: e.target.value }))} />
          </div>
          <div className="so-field">
            <label className="so-label" htmlFor={`${id}-ptime`}>Time</label>
            <Field id={`${id}-ptime`} name="posted_time" type="time" value={postedWhen.time} onChange={(e) => setPostedWhen((w) => ({ ...w, time: e.target.value }))} />
          </div>
        </div>
        <div className="so-field">
          <label className="so-label" htmlFor={`${id}-url`}>Link to the post on {name} (optional)</label>
          <Field id={`${id}-url`} name="url" type="url" inputMode="url" autoComplete="off" autoCapitalize="none" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
          <span className="so-help">You can add it later too.</span>
        </div>
        <div className="so-actions">
          <Button type="submit" softDisabled={!!busy}>
            <SwapText reserveWidth={["Mark as posted", "Saving…"]}>{busy === "posted" ? "Saving…" : "Mark as posted"}</SwapText>
          </Button>
          <Button type="button" variant="ghost" onClick={() => { setAsking(false); setError(null); }}>Cancel</Button>
        </div>
      </form>
    );
  } else if (v.status === "planned") {
    actions = (
      <>
        <div className="so-actions">
          <Button onClick={askPosted} softDisabled={!!busy}>Mark as posted</Button>
          {saveButton}
          {copyButton}
        </div>
        <div className="so-quiets">
          {quiet("unplan", "Remove from calendar", () => void run("unplan", { status: "draft" }, when))}
          {quiet("skip", "Skip this platform", () => void run("skip", { status: "skipped" }))}
        </div>
      </>
    );
  } else if (editable) {
    actions = (
      <>
        <div className="so-actions">
          <Button onClick={() => void plan()} softDisabled={!!busy}>
            <SwapText reserveWidth={["Plan", "Planning…"]}>{busy === "plan" ? "Planning…" : "Plan"}</SwapText>
          </Button>
          {saveButton}
          {copyButton}
        </div>
        <div className="so-quiets">
          {quiet("posted", "Mark as posted", askPosted)}
          {quiet("skip", "Skip this platform", () => void run("skip", { status: "skipped" }))}
        </div>
      </>
    );
  } else if (v.status === "posted") {
    const changed = link.trim() !== v.url;
    actions = (
      <form className="so-ask" noValidate onSubmit={(e) => { e.preventDefault(); if (changed) void run("link", { url: link.trim() }); }}>
        <div className="so-field">
          <label className="so-label" htmlFor={`${id}-url`}>Link to the post</label>
          <Field id={`${id}-url`} name="url" type="url" inputMode="url" autoComplete="off" autoCapitalize="none" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
        </div>
        <div className="so-actions">
          <Button type="submit" softDisabled={!!busy || !changed}>
            <SwapText reserveWidth={["Save link", "Saving…", "Saved"]}>{busy === "link" ? "Saving…" : done === "link" ? "Saved" : "Save link"}</SwapText>
          </Button>
          {copyButton}
          {v.url && <a className="btn btn-ghost btn-md so-open" href={v.url} target="_blank" rel="noopener noreferrer">Open on {name}</a>}
        </div>
        <div className="so-quiets">{quiet("unpost", "Not posted after all", () => void run("unpost", { status: "draft" }))}</div>
      </form>
    );
  } else if (v.status === "skipped") {
    actions = (
      <div className="so-actions">
        <Button onClick={() => void run("unskip", { status: "draft" })} softDisabled={!!busy}>
          <SwapText reserveWidth={["Use this platform", "Saving…"]}>{busy === "unskip" ? "Saving…" : "Use this platform"}</SwapText>
        </Button>
      </div>
    );
  } else {
    actions = <div className="so-actions">{copyButton}</div>;
  }

  const whenBlock = (
        <div className="so-when">
          <div className="so-when-fields">
            <div className="so-field">
              <label className="so-label" htmlFor={`${id}-day`}>Day</label>
              <Field id={`${id}-day`} name="day" type="date" min={today} value={when.day} onChange={(e) => onDraft(v.id, { day: e.target.value })} />
            </div>
            <div className="so-field">
              <label className="so-label" htmlFor={`${id}-time`}>Time</label>
              <Field id={`${id}-time`} name="time" type="time" value={when.time} onChange={(e) => onDraft(v.id, { time: e.target.value })} />
            </div>
          </div>
          <div className="so-field">
            <span className="so-label" id={`${id}-good`}>Good moments</span>
            <div className="so-chips" role="group" aria-labelledby={`${id}-good`}>
              {suggestTimes(rule.times, now).map((t) => {
                const on = t.day === when.day && t.time === when.time;
                return (
                  <button key={`${t.day}${t.time}`} type="button" className={`so-chip tnum${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => onDraft(v.id, t)}>
                    {fmtDay(t.day, today)}, {t.time}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
  );

  return (
    <div className="so-pane">
      <h3 className="so-state">
        <PlatformIcon platform={v.platform} size={20} />
        <span className="so-state-name">{name}</span>
        <span className="so-state-line">
          <SwapText swapKey={`${v.status}-${v.planned_at}-${markOf(v, now)}`} className="so-state-swap">
            <MarkIcon mark={markOf(v, now)} />
            <span>{stateLine(v, now)}</span>
          </SwapText>
        </span>
      </h3>

      <div className={`so-write${editable ? "" : " is-read"}`}>
        {editable && (
          <div className="so-fields">
            {v.platform === "reddit" && (
              <div className="so-field">
                <span className="so-label-row">
                  <label className="so-label" htmlFor={`${id}-title`}>Title</label>
                  <button type="button" className="so-quiet" onClick={() => copyIt("copyTitle")} disabled={!words.title.trim()}>
                    <SwapText reserveWidth={["Copy title", "Copied"]}>{done === "copyTitle" ? "Copied" : "Copy title"}</SwapText>
                  </button>
                </span>
                <Field id={`${id}-title`} name="title" autoComplete="off" value={words.title} onChange={(e) => onDraft(v.id, { title: e.target.value })} />
                <Count text={words.title} aim={rule.title_aim} limit={rule.title_limit} />
              </div>
            )}
            <div className="so-field">
              <label className="so-label" htmlFor={`${id}-text`}>{v.platform === "shorts" ? "Title of the Short" : "Text"}</label>
              <textarea
                id={`${id}-text`}
                name="text"
                className="field so-text"
                rows={rule.limit > 300 ? 9 : 3}
                value={words.text}
                onChange={(e) => onDraft(v.id, { text: e.target.value })}
              />
              <Count text={words.text} aim={aim} limit={rule.limit} />
            </div>
            {rule.hashtags[1] > 0 && (
              <div className="so-field">
                <label className="so-label" htmlFor={`${id}-tags`}>Hashtags</label>
                <Field id={`${id}-tags`} name="hashtags" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={words.tags} onChange={(e) => onDraft(v.id, { tags: e.target.value })} />
                <span className="so-count">
                  <span>Use {rule.hashtags[0]} to {rule.hashtags[1]}</span>
                  <span className="tnum">{parseTags(words.tags).length}</span>
                </span>
              </div>
            )}
            <AutoHeight>
              <AnimatePresence mode="wait" initial={false}>
                {(dirty || v.errors.length > 0 || v.notes.length > 0) && (
                  <motion.ul
                    key={dirty ? "dirty" : [...v.errors, ...v.notes].join("|")}
                    className="so-checks"
                    variants={reduce ? reducedFade : fadeIn}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                  >
                    {dirty ? (
                      <li>
                        Not saved. The text is checked when you save.{" "}
                        <button type="button" className="so-quiet so-undo" onClick={() => onSettled(v.id, draft ?? {})}>Undo changes</button>
                      </li>
                    ) : (
                      <>
                        {v.errors.map((e) => <li key={e} className="is-error"><MarkIcon mark="failed" />Fix: {e}</li>)}
                        {v.notes.map((n) => <li key={n}><MarkIcon mark="late" />Tip: {n}</li>)}
                      </>
                    )}
                  </motion.ul>
                )}
              </AnimatePresence>
            </AutoHeight>
          </div>
        )}
        <div className="so-side">
          <span className="so-label">Preview</span>
          <Preview platform={v.platform} words={editable ? words : wordsOf(v)} />
          {v.status === "posted" && (
            <p className="so-help">
              {v.metrics
                ? `${METRICS.map((m) => `${fmt(v.metrics?.[m] ?? 0)} ${m}`).join(", ")} (${fmtDay(v.metrics.day, today)})`
                : "No numbers yet. Add them under Statistics."}
            </p>
          )}
        </div>
      </div>

      <div>
        <AutoHeight>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={asking ? "ask" : v.status}
              className="so-act"
              variants={reduce ? reducedFade : fadeIn}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {editable && !asking && whenBlock}
              {actions}
            </motion.div>
          </AnimatePresence>
        </AutoHeight>
        <ErrorLine text={error} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  The opened post                                                    */
/* ------------------------------------------------------------------ */
export default function SocialEditor({
  post, platform, onPlatform, data, now, drafts, onDraft, onSettled, onPost, onDeleted, onBack, backLabel, upload, onFile, onMediaExpired,
}: {
  post: SocialPost;
  platform: Platform;
  onPlatform: (p: Platform) => void;
  data: SocialData;
  now: number;
  drafts: Record<number, SocialDraft>;
  onDraft: (id: number, patch: SocialDraft) => void;
  onSettled: (id: number, sent: SocialDraft) => void;
  onPost: (p: SocialPost) => void;
  onDeleted: () => void;
  onBack: () => void;
  backLabel: string;
  upload?: UploadState;
  onFile: (f: File) => void;
  onMediaExpired: () => void;
}) {
  const reduce = useReducedMotionSafe();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const v = post.variants.find((x) => x.platform === platform) ?? post.variants[0];
  // The server keeps a post that is partly online, so its numbers stay.
  const canDelete = !post.variants.some((x) => x.status === "posted" || x.status === "scheduled");

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePost(post.id);
      post.variants.forEach((x) => onSettled(x.id, drafts[x.id] ?? {}));
      setAsking(false);
      onDeleted();
    } catch (e) {
      setDeleteError(messageOf(e));
      setDeleting(false);
    }
  };

  return (
    <div className="so-stack">
      <BackButton label={backLabel} onClick={onBack} />
      <article className={`surface so-post${post.kind === "text" ? " is-text" : ""}`}>
        {post.kind !== "text" && <Media post={post} upload={upload} canUpload={data.storage_ready} onFile={onFile} onExpired={onMediaExpired} />}
        <div className="so-main">
          <Title post={post} onPost={onPost} />
          <SegmentedTabs
            options={post.variants.map((x) => ({
              key: x.platform,
              label: (
                <span className={`so-plat is-${markOf(x, now)}`}>
                  <PlatformIcon platform={x.platform} />
                  <span className="so-plat-name">{PLATFORM_LABEL[x.platform]}</span>
                  <MarkIcon mark={markOf(x, now)} size={14} />
                  <span className="sr-only">{`, ${MARK_LABEL[markOf(x, now)]}`}</span>
                  {hasUnsaved(x, drafts[x.id]) && <span className="so-plat-dot"><span className="sr-only">, not saved</span></span>}
                </span>
              ),
            }))}
            value={v.platform}
            onChange={onPlatform}
            className="so-plats"
            itemClassName="so-plat-btn"
            thumbRadius={8}
            aria-label="Platform"
          />
          <AutoHeight>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={v.id} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
                <PlatformPane
                  post={post}
                  v={v}
                  rule={data.rules[v.platform]}
                  now={now}
                  draft={drafts[v.id]}
                  onDraft={onDraft}
                  onSettled={onSettled}
                  onPost={onPost}
                />
              </motion.div>
            </AnimatePresence>
          </AutoHeight>
          {canDelete && (
            <div className="so-foot">
              <button type="button" className="so-quiet is-bad" onClick={() => { setDeleteError(null); setAsking(true); }}>Delete post</button>
            </div>
          )}
        </div>
      </article>
      <Dialog open={asking} title="Delete post" onClose={() => !deleting && setAsking(false)}>
        <div className="so-dialog">
          <p>&ldquo;{post.title}&rdquo; is deleted with its texts and times for every platform. You can&apos;t undo this.</p>
          <ErrorLine text={deleteError} />
          <div className="so-dialog-actions">
            <Button block variant="secondary" onClick={() => setAsking(false)} disabled={deleting} data-autofocus>Keep it</Button>
            <Button block variant="danger" onClick={() => void remove()} softDisabled={deleting}>
              <SwapText reserveWidth={["Delete post", "Deleting…"]}>{deleting ? "Deleting…" : "Delete post"}</SwapText>
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
