/** Social tab: the window that posts now or schedules, for one platform or several at once. Choose, check, see what became of it. */
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { hasUnsaved, wordsOf, wordsPatch, type SocialDraft } from "../../hooks/useSocialDrafts";
import { useSocialSends } from "../../hooks/useSocialSends";
import { fadeIn, reducedFade } from "../../motion/variants";
import { Dialog, ErrorLine, MarkIcon, PlatformIcon, Reveal, WhenFields } from "./SocialBits";
import type { UploadState } from "./SocialTab";
import { MARK_LABEL, PLATFORM_LABEL, forgetSend, messageOf, sendVariant, updateVariant, type Platform, type SocialData, type SocialPost, type Variant } from "./socialApi";
import {
  andList, composeText, fmtBoth, isWritable, markOf, offersOf, preselect, readMoment, resultOf, sameWords, toWall, type Wall, type Wording,
} from "./socialCore";

export type PublishAsk = {
  postId: number;
  /** Opened for this platform: only this one is ticked. */
  only?: Platform;
  /** Opened with "Post now". */
  atOnce?: boolean;
};
type Mode = "now" | "later";
const MODES = [{ key: "now", label: "Now" }, { key: "later", label: "At a time" }] as const;
/** What was checked on screen, so exactly that goes out. */
type Item = { id: number; platform: Platform; wording: Wording };
type Order = { at: string | null; items: Item[] };

const names = (items: { platform: Platform }[]) => andList(items.map((i) => PLATFORM_LABEL[i.platform]));
const itemOf = (v: Variant): Item => ({ id: v.id, platform: v.platform, wording: { text: v.text, title: v.title, hashtags: v.hashtags } });
/** A press this soon after the check appeared was meant for the button before it. */
const TOO_SOON_MS = 700;

type Common = {
  data: SocialData;
  now: number;
  drafts: Record<number, SocialDraft>;
  onSettled: (id: number, sent: SocialDraft) => void;
  onPost: (p: SocialPost) => void;
  onClose: () => void;
};

function stands(v: Variant, now: number): string {
  if (v.planned_at && (v.status === "scheduled" || markOf(v, now) === "planned")) return `${MARK_LABEL[v.status]} for ${fmtBoth(v.planned_at, now)}`;
  return v.status === "draft" && !v.in_buffer ? "" : MARK_LABEL[markOf(v, now)];
}

function Steps({ ask, post, upload, data, now, drafts, onSettled, onPost, onClose }: Common & { ask: PublishAsk; post: SocialPost; upload?: UploadState }) {
  const reduce = useReducedMotionSafe();
  const sends = useSocialSends();
  const onItsWay = (v: Variant) => ["sending", "preparing", "posting"].includes(sends[v.id]?.step);
  const { offers, byHand } = offersOf(post, data.connected, now, {
    unsaved: (v) => hasUnsaved(v, drafts[v.id]), busy: onItsWay, uploading: upload?.busy,
  });

  const [picked, setPicked] = useState<Platform[]>(() => preselect(offers, ask.only));
  const [mode, setMode] = useState<Mode>(ask.atOnce ? "now" : "later");
  const [when, setWhen] = useState<Wall>(() => {
    const v = offers.find((o) => o.variant.platform === ask.only)?.variant;
    const known = v?.planned_at && Date.parse(v.planned_at) > now ? toWall(v.planned_at) : { day: "", time: "" };
    const typed = v && drafts[v.id];
    return { day: typed?.day ?? known.day, time: typed?.time ?? known.time };
  });
  const [order, setOrder] = useState<Order | null>(null);
  /** Everything pressed in this window. Opened again while all of it still runs: that. */
  const [sent, setSent] = useState<Item[]>(() => (offers.some((o) => !o.why) ? [] : post.variants.filter(onItsWay).map(itemOf)));
  const [step, setStep] = useState<"choose" | "check" | "result">(sent.length ? "result" : "choose");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each step starts at its first line: the keyboard is never left on a button that posts.
  const head = useRef<HTMLParagraphElement>(null);
  const seen = useRef(step);
  const shownAt = useRef(0);
  const arrive = (el: HTMLParagraphElement | null) => {
    head.current = el;
    if (!el || seen.current === step) return;
    seen.current = step;
    shownAt.current = Date.now();
    el.closest(".modal-body")?.scrollTo(0, 0);
    el.focus({ preventScroll: true });
  };

  const chosen = offers.filter((o) => !o.why && picked.includes(o.variant.platform)).map((o) => o.variant);
  const toggle = (p: Platform) => { setError(null); setPicked((all) => (all.includes(p) ? all.filter((x) => x !== p) : [...all, p])); };

  const check = async () => {
    if (saving) return;
    setError(null);
    if (!chosen.length) return setError("Choose at least one platform.");
    let at: string | null = null;
    if (mode === "later") {
      const moment = readMoment(when, Date.now());
      if (moment.problem !== null) return setError(moment.problem);
      at = moment.at;
    }
    // Typed text is saved first: then the server has checked what is shown next.
    const ready: Variant[] = [];
    let saves = "";
    setSaving(true);
    try {
      for (const v of chosen) {
        saves = PLATFORM_LABEL[v.platform];
        if (!hasUnsaved(v, drafts[v.id])) { ready.push(v); continue; }
        const words = wordsOf(v, drafts[v.id]);
        const saved = await updateVariant(v.id, wordsPatch(words));
        onPost(saved);
        onSettled(v.id, words);
        ready.push(saved.variants.find((x) => x.id === v.id) ?? v);
      }
    } catch (e) {
      return setError(`${saves}: ${messageOf(e)}`);
    } finally {
      setSaving(false);
    }
    const wrong = ready.filter((v) => isWritable(v) && v.errors.length > 0);
    if (wrong.length) return setError(`Fix the text for ${names(wrong)} first, or continue without it.`);
    setOrder({ at, items: ready.map(itemOf) });
    setStep("check");
  };

  const start = (items: Item[], at: string | null) => {
    for (const item of items) {
      const v = post.variants.find((x) => x.id === item.id);
      if (!v) continue;
      const typed = drafts[v.id];
      void sendVariant(post, v, { at, wording: item.wording, onTaken: () => onSettled(v.id, { day: typed?.day, time: typed?.time }) });
    }
  };
  /** What was sent already: its button is dead, also while it fades out. */
  const pressed = useRef<Order | null>(null);
  const go = () => {
    if (!order || pressed.current === order || Date.now() - shownAt.current < TOO_SOON_MS) return;
    const late = order.at && readMoment(toWall(order.at), Date.now()).problem;
    if (late) {
      setError(late);
      return setStep("choose");
    }
    pressed.current = order;
    setSent((all) => [...all.filter((i) => !order.items.some((x) => x.id === i.id)), ...order.items]);
    setStep("result");
    start(order.items, order.at);
  };
  const tryAgain = (item: Item) => {
    const v = post.variants.find((x) => x.id === item.id);
    if (!v) return;
    forgetSend(v.id);
    if (!order) return setStep("choose");
    if (sameWords(v, item.wording)) {
      head.current?.focus({ preventScroll: true }); // the button goes away
      return start([item], order.at);
    }
    // Its text is another one by now: that was never checked.
    setOrder({ at: order.at, items: [itemOf(v)] });
    setStep("check");
  };

  const rows = sent.flatMap((item) => {
    const v = post.variants.find((x) => x.id === item.id);
    return v ? [{ item, v, ...resultOf(v, sends[v.id], post.kind, now) }] : [];
  });
  const running = rows.some((r) => r.running);
  const keepOpen = rows.some((r) => ["sending", "preparing"].includes(sends[r.v.id]?.step));
  const failed = rows.filter((r) => r.failed).length;
  const outcome = running ? "Working on it" : failed ? (failed === rows.length ? "Nothing went out" : "Not everything went out")
    : rows.every((r) => r.v.status === "posted") ? "Online" : rows.some((r) => r.mark === "posting") ? "Being posted" : "Scheduled";

  let content;
  if (step === "choose") {
    content = (
      <>
        <p ref={arrive} tabIndex={-1} className="so-pub-post">{post.title}</p>
        {offers.length > 0 ? (
          <ul className="so-pub-rows" aria-label="Platforms">
            {offers.map(({ variant: v, why }) => {
              const note = why ?? stands(v, now);
              return (
                <li key={v.id}>
                  <label className={`so-pub-pick${why ? " is-off" : ""}`}>
                    <input type="checkbox" name="platforms" value={v.platform} checked={!why && picked.includes(v.platform)} disabled={!!why || saving} onChange={() => toggle(v.platform)} />
                    <PlatformIcon platform={v.platform} size={20} />
                    <span className="so-pub-text">
                      <span className="so-pub-name">{PLATFORM_LABEL[v.platform]}</span>
                      {note && <span className="so-help"><SwapText>{note}</SwapText></span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : <p>Buffer has nothing left to post here.</p>}
        {byHand.length > 0 && <p className="so-help">By hand: {byHand.map((p) => PLATFORM_LABEL[p]).join(", ")}</p>}
        {offers.length > 0 && (
          <>
            <div inert={saving}>
              <SegmentedTabs kind="radio" options={MODES} value={mode} onChange={(m) => { setError(null); setMode(m); }} className="so-views so-pub-modes" itemClassName="so-view" thumbRadius={8} aria-label="When" />
              <Reveal show={mode === "later"}>
                <WhenFields
                  value={when}
                  onChange={(part) => { setError(null); setWhen((w) => ({ ...w, ...part })); }}
                  times={(chosen.length ? chosen : offers.map((o) => o.variant)).flatMap((v) => data.rules[v.platform].times)}
                  now={now}
                />
              </Reveal>
            </div>
            <div className="so-pub-foot">
              <ErrorLine text={error} />
              <Button block onClick={() => void check()} softDisabled={saving}>
                <SwapText reserveWidth={["Continue", "Saving the text…"]}>{saving ? "Saving the text…" : "Continue"}</SwapText>
              </Button>
            </div>
          </>
        )}
      </>
    );
  } else if (step === "check" && order) {
    const { at, items } = order;
    const where = items.length > 2 ? `${items.length} platforms` : names(items);
    content = (
      <>
        <div>
          <p ref={arrive} tabIndex={-1} className="so-pub-head tnum">{at ? fmtBoth(at, now) : "Now"}</p>
          {!at && <p className="so-pub-warn">This goes online right away, for everyone to see. You can&apos;t undo it.</p>}
        </div>
        <ul className="so-pub-rows">
          {items.map(({ id, platform, wording }) => (
            <li key={id} className="so-pub-words">
              <PlatformIcon platform={platform} size={20} />
              <span className="so-pub-text">
                <span className="so-pub-name">{PLATFORM_LABEL[platform]}{platform === "shorts" && ", title"}</span>
                <span className="so-pub-exact">{platform === "shorts" ? wording.text : composeText(platform, wording.text, wording.hashtags)}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="so-pub-foot">
          <Button block onClick={go}>{at ? "Schedule on" : "Post now on"} {where}</Button>
          <button type="button" className="so-quiet so-pub-back" onClick={() => setStep("choose")}>Back</button>
        </div>
      </>
    );
  } else {
    content = (
      <>
        <p ref={arrive} tabIndex={-1} className="so-pub-head"><SwapText>{outcome}</SwapText></p>
        <ul className="so-pub-rows">
          {rows.map(({ item, v, mark, text, failed: bad }) => (
            <li key={v.id} className="so-pub-result">
              <PlatformIcon platform={v.platform} size={20} />
              <span className="so-pub-text">
                <span className="so-pub-name">{PLATFORM_LABEL[v.platform]}</span>
                <span className={`so-help so-pub-state${bad ? " is-bad" : ""}`} role="status">
                  <SwapText swapKey={text} className="so-pub-swap"><MarkIcon mark={mark} /><span>{text}</span></SwapText>
                </span>
              </span>
              <AnimatePresence mode="wait" initial={false}>
                {(bad || (v.status === "posted" && v.url)) && (
                  <motion.span key={bad ? "again" : "open"} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
                    {!bad ? <a className="so-quiet is-strong" href={v.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${PLATFORM_LABEL[v.platform]}`}>Open</a>
                      : <button type="button" className="so-quiet is-strong" aria-label={`Try again on ${PLATFORM_LABEL[v.platform]}`} onClick={() => tryAgain(item)}>Try again</button>}
                  </motion.span>
                )}
              </AnimatePresence>
            </li>
          ))}
        </ul>
        <div className="so-pub-foot">
          <Reveal show={keepOpen}><p className="so-help so-pub-keep">You can close this window, but keep the page open.</p></Reveal>
          <Button block variant="secondary" onClick={onClose}>Close</Button>
        </div>
      </>
    );
  }

  return (
    <AutoHeight>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} className="so-dialog so-publish" variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
          {content}
        </motion.div>
      </AnimatePresence>
    </AutoHeight>
  );
}

export default function SocialPublish({ ask, uploads, ...common }: Common & { ask: PublishAsk | null; uploads: Record<number, UploadState> }) {
  const post = ask ? common.data.posts.find((p) => p.id === ask.postId) : undefined;
  // What was refused the time before is read by now.
  useEffect(() => {
    post?.variants.forEach((v) => forgetSend(v.id));
    // Only when the window opens, never while it is used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  return (
    <Dialog open={!!post} title="Post or schedule" onClose={common.onClose}>
      {ask && post && <Steps ask={ask} post={post} upload={uploads[post.id]} {...common} />}
    </Dialog>
  );
}
