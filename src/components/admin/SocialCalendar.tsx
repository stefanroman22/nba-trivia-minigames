/** Social tab, Calendar: what is planned and posted, as a month (wide screens) or a list per day (phone, tablet). */
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { fadeIn, reducedFade } from "../../motion/variants";
import { Dialog, MarkIcon, PlatformIcon } from "./SocialBits";
import { MARK_LABEL, PLATFORM_LABEL, markOf, type Mark, type Platform, type SocialPost } from "./socialApi";
import { addMonths, fmtDay, fmtMonth, monthGrid, toWall } from "./socialCore";

type Item = { key: number; postId: number; platform: Platform; title: string; mark: Mark; at: number; day: string; time: string };
type Open = (postId: number, platform: Platform) => void;

/** Everything with a moment: posted items stand where they went online, the rest where they were planned. */
function itemsOf(posts: SocialPost[], now: number): Item[] {
  return posts
    .flatMap((p) => p.variants.flatMap((v) => {
      const at = v.status === "posted" ? v.posted_at : v.status === "draft" || v.status === "skipped" ? null : v.planned_at;
      return at ? [{ key: v.id, postId: p.id, platform: v.platform, title: p.title, mark: markOf(v, now), at: Date.parse(at), ...toWall(at) }] : [];
    }))
    .sort((a, b) => a.at - b.at || a.key - b.key);
}

function ItemButton({ item, onOpen, full = false }: { item: Item; onOpen: Open; full?: boolean }) {
  return (
    <button type="button" className={`so-item is-${item.mark}${full ? " is-full" : ""}`} onClick={() => onOpen(item.postId, item.platform)}>
      <span className="so-item-time tnum">{item.time}</span>
      <PlatformIcon platform={item.platform} size={full ? 18 : 14} />
      <span className="so-item-name">
        <span>{item.title}</span>
        {full ? (
          <span className="so-item-sub">{PLATFORM_LABEL[item.platform]}, {MARK_LABEL[item.mark].toLowerCase()}</span>
        ) : (
          <>
            <span className="sr-only">{`, ${PLATFORM_LABEL[item.platform]}, ${MARK_LABEL[item.mark].toLowerCase()}`}</span>
            {item.mark === "late" && <span className="so-item-sub" aria-hidden="true">{MARK_LABEL.late}</span>}
          </>
        )}
      </span>
      <MarkIcon mark={item.mark} size={full ? 18 : 14} />
    </button>
  );
}

const HEAD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Most items a day cell shows; one more line would be "+1 more", so exactly one extra is simply shown. */
const FIT = 3;

export default function SocialCalendar({ posts, now, month, onMonth, onOpen, onGoToPosts }: {
  posts: SocialPost[];
  now: number;
  month: string;
  onMonth: (m: string) => void;
  onOpen: Open;
  onGoToPosts: () => void;
}) {
  const reduce = useReducedMotionSafe();
  const [openDay, setOpenDay] = useState<string | null>(null);
  const items = itemsOf(posts, now);
  const today = toWall(now).day;
  const byDay = new Map<string, Item[]>();
  for (const it of items) byDay.set(it.day, [...(byDay.get(it.day) ?? []), it]);
  const days = monthGrid(month);
  const agenda = days.filter((d) => d.startsWith(month) && byDay.has(d));
  const nothing = items.length === 0;

  if (nothing) {
    return (
      <div className="admin-empty so-nothing">
        <p>Nothing is planned yet. Open a post, choose a day and a time, and press Plan.</p>
        <Button size="sm" onClick={onGoToPosts}>Go to posts</Button>
      </div>
    );
  }

  const step = (n: number, label: string, d: string) => (
    <button type="button" className="so-step" aria-label={label} onClick={() => onMonth(addMonths(month, n))}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </button>
  );

  return (
    <div className="so-stack">
      <div className="so-bar">
        <h2 className="font-display so-title" aria-live="polite"><SwapText>{fmtMonth(month)}</SwapText></h2>
        <div className="so-steps">
          <button type="button" className="so-step is-word" onClick={() => onMonth(today.slice(0, 7))} disabled={month === today.slice(0, 7)}>Today</button>
          {step(-1, "Previous month", "M15 6l-6 6 6 6")}
          {step(1, "Next month", "M9 6l6 6-6 6")}
        </div>
      </div>
      <AutoHeight>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={month} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
            <div className="so-month surface">
              {HEAD.map((h) => <span key={h} className="so-month-head">{h}</span>)}
              {days.map((d) => {
                const list = byDay.get(d) ?? [];
                const shown = list.length > FIT + 1 ? list.slice(0, FIT) : list;
                return (
                  <div key={d} className={`so-day${d.startsWith(month) ? "" : " is-out"}${d === today ? " is-today" : ""}`}>
                    <span className="so-day-n tnum" aria-label={`${fmtDay(d)}${d === today ? ", today" : ""}`}>{Number(d.slice(8))}</span>
                    {shown.map((it) => <ItemButton key={it.key} item={it} onOpen={onOpen} />)}
                    {list.length > shown.length && (
                      <button type="button" className="so-more" onClick={() => setOpenDay(d)}>+{list.length - shown.length} more</button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="so-agenda">
              {agenda.map((d) => (
                <section key={d}>
                  <h3 className="so-agenda-day">{fmtDay(d, today)}{d === today && <span className="so-today">Today</span>}</h3>
                  <div className="surface so-agenda-list">
                    {(byDay.get(d) ?? []).map((it) => <ItemButton key={it.key} item={it} onOpen={onOpen} full />)}
                  </div>
                </section>
              ))}
              {agenda.length === 0 && <div className="admin-empty">Nothing in {fmtMonth(month)}.</div>}
            </div>
          </motion.div>
        </AnimatePresence>
      </AutoHeight>
      <Dialog open={openDay !== null} title={openDay ? fmtDay(openDay, today) : ""} onClose={() => setOpenDay(null)}>
        <div className="so-dialog-list">
          {(openDay ? byDay.get(openDay) ?? [] : []).map((it) => (
            <ItemButton key={it.key} item={it} full onOpen={(p, pl) => { setOpenDay(null); onOpen(p, pl); }} />
          ))}
        </div>
      </Dialog>
    </div>
  );
}
