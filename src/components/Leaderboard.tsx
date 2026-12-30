"use client";
import { ONLINE_PATH } from "../utils/challenge";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useSelector } from "react-redux";
import { AnimatePresence, cancelFrame, frame, motion, useInView } from "framer-motion";
import type { RootState } from "../store";
import AnimatedNumber from "./motion/AnimatedNumber";
import AutoHeight, { AutoSize } from "./motion/AutoHeight";
import SegmentedTabs from "./motion/SegmentedTabs";
import SwapText from "./motion/SwapText";
import { Avatar, Button, CourtLoader } from "./ui";
import { useModal } from "../context/ModalContext";
import { useAuthStatus } from "../hooks/useAuthStatus";
import { friendPhotoUrl } from "../hooks/useFriends";
import { useLeaderboard, type LeaderboardScope } from "../hooks/useLeaderboard";
import { useNavigate } from "../hooks/useNavigate";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { avatarBg, avatarFg, avatarSeed, initials, LEADERBOARD_SCOPES, SELF_AVATAR_BG, type LeaderRow, type SelfRow } from "../constants/leaderboard";
import { durations, easing, springs } from "../motion/tokens";
import { fadeIn, reducedFade, swap } from "../motion/variants";
import { glideTo } from "../utils/ScrolllToSection";
import "../styles/Leaderboard.css";

/** How many places show before "View all": the podium and the rows under it. */
const TOP = 10;
/** On the home page: the podium and two rows, about as tall as the card beside it. */
const HOME_TOP = 5;
/** How far below the screen the home page's board already loads. */
const NEAR = "300px 0px";
const PODIUM = 3;

/** The line under the title: what this board counts. */
const SUBTITLE: Record<LeaderboardScope, string> = {
  global: "Global Top 100",
  weekly: "Points since Monday",
  friends: "You and your friends",
};

/** A player who stays on the board glides to the new place, on the same beat as the box around it (AutoHeight). */
const GLIDE = { duration: durations.slow, ease: easing.out };
/** How far each podium place rises when it appears: the height of its block (Leaderboard.css). */
const RISE: Record<number, number> = { 1: 92, 2: 66, 3: 46 };

const pts = (n: number) => n.toLocaleString("en-US");
const keyOf = (u: LeaderRow) => u.id ?? `${u.rank}-${u.name}`;

/** Friendly "x ago" label for the last refresh time. */
function timeAgo(ts: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min${min === 1 ? "" : "s"} ago`;
  const hr = Math.floor(min / 60);
  return `${hr} hr${hr === 1 ? "" : "s"} ago`;
}

function PlayerAvatar({ u, size }: { u: LeaderRow; size: number }) {
  const seed = avatarSeed(u);
  return <Avatar initials={initials(u.name)} size={size} bg={avatarBg(seed)} color={avatarFg(seed)} src={u.id ? friendPhotoUrl(u.id, u.photoVersion ?? 0) : null} />;
}

/** The board's fixed points a pressed player is compared with. */
interface Marks {
  first?: LeaderRow;
  second?: LeaderRow;
  /** The signed-in player on this board, if they have a place. */
  me: { id: string | null; points: number } | null;
}

/** What a press on a place opens: how far from the top, how far from you, the rank. `named`: under the podium, where
 *  names are cut short and the rank already stands (except your own, which says "You"). */
function Detail({ u, marks, named }: { u: LeaderRow; marks: Marks; named?: boolean }) {
  const facts: [string, string][] = [];
  if (named) facts.push([u.id ? `#${u.id}` : "Player", u.name]);
  if (u.rank === 1) {
    if (marks.second) facts.push(["Ahead of 2nd", `${pts(u.points - marks.second.points)} pts`]);
  } else if (marks.first) {
    facts.push(["Behind 1st", `${pts(marks.first.points - u.points)} pts`]);
  }
  if (marks.me && marks.me.id !== u.id) {
    const gap = u.points - marks.me.points;
    facts.push(gap === 0 ? ["Compared to you", "Same points"] : [gap > 0 ? "Ahead of you" : "Behind you", `${pts(Math.abs(gap))} pts`]);
  }
  if (u.rankName && (!named || marks.me?.id === u.id)) facts.push(["Rank", u.rankName]);
  return (
    <span className="lb-facts tnum">
      {facts.map(([label, value]) => (
        <span key={label} className="lb-fact"><span className="lb-fact-lbl">{label}</span> {value}</span>
      ))}
    </span>
  );
}

interface PlaceProps {
  u: LeaderRow;
  marks: Marks;
  isSelf: boolean;
  open: boolean;
  onToggle: (key: string) => void;
}

const placeAttrs = ({ u, isSelf, open }: PlaceProps, base: string) => ({
  className: `${base}${isSelf ? " is-self" : ""}${open ? " is-open" : ""}`,
  "data-player-id": u.id ?? undefined,
  "data-place": u.rank,
});

/** One of the three podium places. Its block grows from the bottom and carries the player up with it. */
function PodiumPlace({ layoutKey, ...p }: PlaceProps & { layoutKey: string }) {
  const { u, isSelf, open, onToggle } = p;
  const rise = { initial: { y: RISE[u.rank] }, animate: { y: 0 }, transition: springs.gentle };
  return (
    <motion.li {...placeAttrs(p, "lb-pod")} layout="position" layoutDependency={layoutKey} transition={{ layout: GLIDE }} variants={fadeIn} initial="hidden" animate="visible" exit="exit">
      <button type="button" className="lb-pod-btn" aria-expanded={open} aria-controls="lb-podium-detail" onClick={() => onToggle(keyOf(u))}>
        <motion.span className="lb-pod-who" {...rise}>
          <motion.span className="lb-pod-av" layoutId={`lb-av-${keyOf(u)}`} layoutDependency={layoutKey} transition={{ layout: GLIDE }}><PlayerAvatar u={u} size={u.rank === 1 ? 64 : 52} /></motion.span>
          <span className="lb-name" title={u.name}>{u.name}</span>
          <span className="lb-sub">{isSelf ? "You" : u.rankName}</span>
          <span className="lb-pts tnum"><AnimatedNumber value={u.points} from={u.points} duration={durations.slow} /></span>
        </motion.span>
        <span className="lb-pod-clip">
          <motion.span className="lb-pod-block" {...rise}>
            <span className="lb-place font-display"><SwapText>{u.rank}</SwapText></span>
          </motion.span>
        </span>
      </button>
    </motion.li>
  );
}

/** What a row shows, the same for a gliding top-10 row and a plain one further down. */
function RowButton({ u, marks, isSelf, open, onToggle, avatar, glides }: PlaceProps & { avatar: ReactNode; glides?: boolean }) {
  const lead = marks.first?.points ?? 0;
  return (
    <button type="button" className="lb-row-btn" aria-expanded={open} onClick={() => onToggle(keyOf(u))}>
      <span className="lb-place tnum">{glides ? <SwapText>{u.rank}</SwapText> : u.rank}</span>
      {avatar}
      <span className="lb-who">
        <span className="lb-name" title={u.name}>{u.name}</span>
        <span className="lb-sub tnum">{[isSelf && "You", u.id && `#${u.id}`, u.rankName].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="lb-pts tnum">{glides ? <AnimatedNumber value={u.points} from={u.points} duration={durations.slow} /> : pts(u.points)}</span>
      {/* Points next to the leader's. */}
      <span className="lb-bar" aria-hidden="true"><span className="lb-bar-fill" style={{ transform: `scaleX(${lead > 0 ? u.points / lead : 0})` }} /></span>
    </button>
  );
}

/** Places 4 to 10: keyed by player, so a new board moves the rows it shares with the last one. `ref` is AnimatePresence's:
 *  popLayout needs it to take a leaving row out of the list at once. */
function GlidingRow({ layoutKey, ref, ...p }: PlaceProps & { layoutKey: string; ref?: Ref<HTMLLIElement> }) {
  const { u, marks, open } = p;
  return (
    <motion.li ref={ref} {...placeAttrs(p, "lb-row")} layout="position" layoutDependency={layoutKey} transition={{ layout: GLIDE }} variants={fadeIn} initial="hidden" animate="visible" exit="exit">
      <RowButton {...p} glides avatar={<motion.span className="lb-av" layoutId={`lb-av-${keyOf(u)}`} layoutDependency={layoutKey} transition={{ layout: GLIDE }}><PlayerAvatar u={u} size={34} /></motion.span>} />
      <AnimatePresence initial={false} mode="popLayout">
        {open && <motion.div key="detail" className="lb-detail" variants={fadeIn} initial="hidden" animate="visible" exit="exit"><Detail u={u} marks={marks} /></motion.div>}
      </AnimatePresence>
    </motion.li>
  );
}

/** Places 11 to 100: no layout animation (90 measured rows stutter on a phone), so the line opens on a CSS grid row. */
const PlainRow = memo(function PlainRow(p: PlaceProps) {
  const { u, marks, open } = p;
  return (
    <li {...placeAttrs(p, "lb-row")}>
      <RowButton {...p} avatar={<span className="lb-av"><PlayerAvatar u={u} size={34} /></span>} />
      <div className="lb-fold" inert={!open}><div><div className="lb-detail"><Detail u={u} marks={marks} /></div></div></div>
    </li>
  );
});

interface Board {
  scope: LeaderboardScope;
  leaders: LeaderRow[];
  self: SelfRow | null;
  lastUpdated: number | null;
}

/** The board of everyone, this week and your friends: the podium, the top 10 and, on request, all 100 (/leaderboard).
 *  `home`: a card for the home page, with the top 5 and a link to the whole board, loaded when it is near. */
export default function Leaderboard({ home = false }: { home?: boolean }) {
  const navigate = useNavigate();
  const { open: openModal } = useModal();
  const auth = useAuthStatus();
  const user = useSelector((s: RootState) => s.user.user);
  const reduce = useReducedMotionSafe();
  const blockVariants = reduce ? reducedFade : swap;

  const [scope, setScope] = useState<LeaderboardScope>("global");
  const [expanded, setExpanded] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Set by the "You" bar: open the full list at once and go to this player's row.
  const [jumpTo, setJumpTo] = useState<string | null>(null);

  // The friends board exists for a signed-in player only: anyone else keeps the global one loaded behind the message.
  const needsLogin = scope === "friends" && auth === "guest";
  const restoring = scope === "friends" && !user;
  const boardRef = useRef<HTMLElement>(null);
  const near = useInView(boardRef, { once: true, margin: NEAR });
  const live = useLeaderboard(restoring ? "global" : scope, !home || near);
  const ready = !live.loading && !restoring;

  // The last board stays on screen, dimmed, until the next one is here. One player's friends are never shown to another.
  const [held, setHeld] = useState<(Board & { userId: string | null }) | null>(null);
  const userId = user?.id ?? null;
  if (ready && (held?.scope !== scope || held.lastUpdated !== live.lastUpdated || held.userId !== userId || held.self?.points !== live.self?.points)) {
    setHeld({ scope, leaders: live.leaders, self: live.self, lastUpdated: live.lastUpdated, userId });
  }
  const board: Board | null = ready
    ? { scope, leaders: live.leaders, self: live.self, lastUpdated: live.lastUpdated }
    : held && held.leaders.length > 0 && (held.scope !== "friends" || held.userId === userId) ? { ...held, self: held.userId === userId ? held.self : null } : null;
  const pending = !ready && !needsLogin && board !== null;

  const leaders = board?.leaders ?? [];
  const self = board?.self ?? null;
  const isSelf = (u: LeaderRow) => self !== null && (self.id ? u.id === self.id : u.rank === self.rank && u.name === self.name);
  const myRow = self ? leaders.find(isSelf) ?? null : null;
  const alone = board?.scope === "friends" && leaders.every(isSelf);

  const view = needsLogin ? "login"
    : !board ? "loading"
    : ready && live.error && leaders.length === 0 ? "error"
    : alone ? "alone"
    : leaders.length === 0 ? "empty"
    : "board";
  const hasBoard = view === "board";

  // Rank 0 = no place yet (nothing played this week).
  const mePoints = myRow?.points ?? (self && self.rank > 0 ? self.points : null);
  const meId = self?.id ?? null;
  const [first, second] = leaders;
  // One object while its numbers stay the same, so the memoised rows are left alone.
  const marks = useMemo<Marks>(
    () => ({ first, second, me: mePoints === null ? null : { id: meId, points: mePoints } }),
    [first, second, meId, mePoints],
  );

  const top = home ? HOME_TOP : TOP;
  const podium = leaders.slice(0, PODIUM);
  const rows = leaders.slice(PODIUM, top);
  const rest = leaders.slice(top);
  const showRest = hasBoard && expanded && rest.length > 0;
  const selfVisible = myRow !== null && (showRest || myRow.rank <= top);
  const showSelfBar = hasBoard && self !== null && self.rank > 0 && !selfVisible;
  const openPod = podium.find((u) => keyOf(u) === openKey);
  const layoutKey = `${board?.scope}-${board?.lastUpdated}-${openKey}`;

  const toggle = useCallback((key: string) => setOpenKey((k) => (k === key ? null : key)), []);
  const changeScope = (next: LeaderboardScope) => {
    setScope(next);
    setExpanded(false);
    setOpenKey(null);
    setJumpTo(null);
  };

  // Closing the full list: the button stays where it was pressed while the 90 rows above it fold away, so the
  // player ends at the top 10 and not somewhere in the footer. After the frame's own writes, so nothing trails.
  const viewAllRef = useRef<HTMLButtonElement>(null);
  const unpin = useRef<() => void>(() => {});
  useEffect(() => () => unpin.current(), []);
  const pinButton = () => {
    unpin.current();
    const el = viewAllRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const hold = () => {
      const off = el.getBoundingClientRect().top - top;
      if (Math.abs(off) > 0.5) window.scrollBy({ top: off, behavior: "instant" });
    };
    frame.postRender(hold, true);
    const stop = () => {
      cancelFrame(hold);
      window.clearTimeout(timer);
      for (const e of ["wheel", "touchstart", "keydown"]) window.removeEventListener(e, stop);
    };
    const timer = window.setTimeout(stop, durations.slow * 1000 + 200);
    for (const e of ["wheel", "touchstart", "keydown"]) window.addEventListener(e, stop, { passive: true });
    unpin.current = stop;
  };
  const toggleAll = () => {
    if (expanded) {
      pinButton();
      if (rest.some((u) => keyOf(u) === openKey)) setOpenKey(null);
    }
    setJumpTo(null);
    setExpanded(!expanded);
  };

  useLayoutEffect(() => {
    if (!jumpTo) return;
    const row = [...(boardRef.current?.querySelectorAll<HTMLElement>(".lb-row") ?? [])].find((r) => r.dataset.playerId === jumpTo);
    if (!row) return;
    row.querySelector("button")?.focus({ preventScroll: true });
    glideTo(() => Math.max(0, window.scrollY + row.getBoundingClientRect().top - (window.innerHeight - row.offsetHeight) / 2));
  }, [jumpTo]);

  const place = (u: LeaderRow) => ({ u, marks, isSelf: isSelf(u), open: openKey === keyOf(u), onToggle: toggle });
  const viewAllText = expanded ? `Show top ${TOP}` : `View all ${leaders.length}`;
  const selfBar = self && (
    <>
      <span className="lb-place tnum">{pts(self.rank)}</span>
      <Avatar initials={initials(self.name)} size={34} bg={SELF_AVATAR_BG} src={user?.profile_photo ?? null} />
      <span className="lb-who">
        <span className="lb-name">{self.name}</span>
        <span className="lb-sub tnum">You · of {pts(self.total)} players</span>
      </span>
      <span className="lb-pts tnum">{pts(self.points)}</span>
    </>
  );

  const Title = home ? "h2" : "h1";
  const card = (
    <>
      <header className="lb-head">
        <div>
          <Title className="font-display lb-title">Leaderboard</Title>
          <p className="lb-subtitle"><SwapText>{SUBTITLE[scope]}</SwapText></p>
        </div>
        {/* Its place is kept until it is known who is looking. The home page has both buttons of its own. */}
        {!home && (
          <div className="lb-cta">
            {auth === "guest" && <Button size="sm" onClick={() => openModal("login")}>Log in</Button>}
            {auth === "player" && <Button size="sm" href={ONLINE_PATH}>Play 1v1</Button>}
          </div>
        )}
        <SegmentedTabs className="lb-scope" itemClassName="lb-scope-btn" thumbRadius={10} aria-label="Leaderboard" options={LEADERBOARD_SCOPES} value={scope} onChange={changeScope} />
      </header>

      <section ref={boardRef} className={`lb-board${pending ? " is-pending" : ""}`} aria-label={LEADERBOARD_SCOPES.find((s) => s.key === scope)?.label} aria-busy={view === "loading" || pending}>
        <AutoHeight>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={view} className="lb-view" variants={blockVariants} initial="hidden" animate="visible" exit="exit">
              {view === "loading" && <div className="lb-loading"><CourtLoader label="Loading the leaderboard…" scale={0.8} /></div>}
              {view === "error" && (
                <div className="lb-empty">
                  <p role="alert">Couldn't load the leaderboard. Check your connection.</p>
                  <Button variant="secondary" size="md" disabled={live.refreshing} aria-busy={live.refreshing || undefined} onClick={live.refresh}>
                    <SwapText reserveWidth={["Try again", "Trying…"]}>{live.refreshing ? "Trying…" : "Try again"}</SwapText>
                  </Button>
                </div>
              )}
              {view === "login" && (
                <div className="lb-empty">
                  <p>Log in to see how you rank against your friends.</p>
                  <Button size="md" onClick={() => openModal("login")}>Log in</Button>
                </div>
              )}
              {view === "alone" && (
                <div className="lb-empty">
                  <p>No friends here yet. Add them in the Friends tab of your profile card{home ? "." : ", on the home page."}</p>
                  {!home && <Button variant="secondary" size="md" onClick={() => navigate("/#account-card")}>Go to my profile card</Button>}
                </div>
              )}
              {view === "empty" && <div className="lb-empty"><p>{board?.scope === "weekly" ? "No games this week yet. Play one and take first place." : "No players yet."}</p></div>}
              {hasBoard && (
                <>
                  <ol className="lb-podium" aria-label="Top 3">
                    <AnimatePresence>
                      {podium.map((u) => <PodiumPlace key={keyOf(u)} layoutKey={layoutKey} {...place(u)} />)}
                    </AnimatePresence>
                  </ol>
                  <div id="lb-podium-detail" className="lb-podium-detail">
                    <AnimatePresence initial={false} mode="popLayout">
                      {openPod && <motion.div key={keyOf(openPod)} className="lb-detail" variants={fadeIn} initial="hidden" animate="visible" exit="exit"><Detail u={openPod} marks={marks} named /></motion.div>}
                    </AnimatePresence>
                  </div>
                  {rows.length > 0 && (
                    <ol className="lb-list" start={PODIUM + 1}>
                      <AnimatePresence mode="popLayout">
                        {rows.map((u) => <GlidingRow key={keyOf(u)} layoutKey={layoutKey} {...place(u)} />)}
                      </AnimatePresence>
                    </ol>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </AutoHeight>

        {/* Outside AutoHeight: this list is its own opening box, and a row in it that opens must not be chased by a second one. */}
        <AnimatePresence>
          {showRest && (
            <motion.div
              key={`rest-${board?.scope}`}
              className="lb-rest"
              initial={jumpTo ? false : { height: 0 }}
              animate={{ height: "auto" }}
              exit={{ height: 0 }}
              transition={reduce ? { duration: 0 } : { duration: durations.slow, ease: easing.inOut }}
            >
              <ol className="lb-list" start={TOP + 1}>
                {rest.map((u) => <PlainRow key={keyOf(u)} {...place(u)} />)}
              </ol>
            </motion.div>
          )}
        </AnimatePresence>

        <AutoHeight>
          <AnimatePresence initial={false} mode="popLayout">
            {showSelfBar && self && (
              <motion.div key="self" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                {myRow && !home
                  ? <button type="button" className="lb-self" aria-label={`You are number ${pts(self.rank)} with ${pts(self.points)} points. Go to your row`} onClick={() => { setJumpTo(myRow.id); setExpanded(true); }}>{selfBar}</button>
                  : <div className="lb-self">{selfBar}</div>}
              </motion.div>
            )}
            {!home && hasBoard && rest.length > 0 && (
              <motion.div key="all" className="lb-more" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                <Button ref={viewAllRef} variant="secondary" size="lg" block className="lb-viewall" aria-expanded={expanded} onClick={toggleAll}><SwapText>{viewAllText}</SwapText></Button>
              </motion.div>
            )}
          </AnimatePresence>
        </AutoHeight>
      </section>
    </>
  );

  if (home) {
    return (
      <div className={`lb-home${user && view === "loading" ? " keeps-self" : ""}`}>
        {card}
        <div className="lb-more"><Button variant="secondary" size="lg" block href="/leaderboard">See full leaderboard</Button></div>
      </div>
    );
  }

  return (
    <>
      {card}

      <AutoHeight>
        <AnimatePresence initial={false} mode="popLayout">
          {!needsLogin && view !== "error" && (
            <motion.div key="foot" className="lb-foot" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <button type="button" className="lb-refresh" onClick={live.refresh} disabled={live.refreshing || !ready}>
                <svg className={live.refreshing ? "lb-refresh-spin" : ""} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
                <AutoSize axis="width"><SwapText>{live.refreshing ? "Refreshing…" : "Refresh"}</SwapText></AutoSize>
              </button>
              {/* Blank while a board loads for the first time, so the line below the button never comes and goes. */}
              <span className="lb-foot-note" role={live.error ? "alert" : undefined}>
                <SwapText>{!ready || !live.lastUpdated ? " " : live.error ? "Couldn't refresh. Try again in a moment." : `Refreshed ${timeAgo(live.lastUpdated, live.now)}`}</SwapText>
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </>
  );
}
