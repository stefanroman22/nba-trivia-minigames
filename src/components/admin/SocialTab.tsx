/**
 * Admin panel, Social tab: the posts we made with their text per platform, the calendar, and how they did.
 *
 * A post is scheduled with Buffer for the accounts connected there, and posted by hand for the others. Every time is a New York time. Text that is not saved is kept (useSocialDrafts).
 * Data: backend/social/api.py through socialApi.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, CourtLoader } from "../ui";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useNow } from "../../hooks/useNow";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { hasUnsaved, useSocialDrafts } from "../../hooks/useSocialDrafts";
import { useSocialSends } from "../../hooks/useSocialSends";
import { reducedFade, swap } from "../../motion/variants";
import SocialCalendar from "./SocialCalendar";
import SocialEditor from "./SocialEditor";
import { NewPostForm, PostList } from "./SocialPosts";
import SocialPublish, { type PublishAsk } from "./SocialPublish";
import SocialTodo from "./SocialTodo";
import SocialStatsView, { type StatsFilters } from "./SocialStats";
import {
  PLATFORM_LABEL, fetchSocial, followVariant, keepMedia, messageOf, readSends, syncSocial, uploadMedia, type Platform, type SocialData, type SocialPost,
} from "./socialApi";
import { andList, isBeingPosted, needsOf, toWall } from "./socialCore";
import "../../styles/AdminSocial.css";

const VIEWS = [
  { key: "posts", label: "Posts" },
  { key: "calendar", label: "Calendar" },
  { key: "stats", label: "Statistics" },
] as const;
type View = (typeof VIEWS)[number]["key"];

/** A file on its way to a post. Kept here, so it goes on when the opened post is closed. */
export type UploadState = { busy: boolean; label: string; error: string | null; note: string | null };

/** What goes online by itself and what does not, from the accounts Buffer can post to now. */
function howItPosts(data: SocialData): string {
  const names = data.connected.filter((c) => c.ok).map((c) => PLATFORM_LABEL[c.platform]);
  if (names.length === 0) return data.service_error ? "" : "You plan here and post by hand: nothing goes online by itself. ";
  return `Buffer posts for ${andList(names)}. ${names.length < data.platforms.length ? "The rest you post by hand. " : ""}`;
}

export default function SocialTab() {
  const reduce = useReducedMotionSafe();
  const minute = useNow();
  /** The last answer from the server: what it just did is never in the future of this screen. */
  const [heard, setHeard] = useState(0);
  const now = Math.max(minute, heard);
  const { drafts, change, settle } = useSocialDrafts();
  const [data, setData] = useState<SocialData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [view, setView] = useState<View>("posts");
  const [open, setOpen] = useState<{ id: number; platform: Platform } | null>(null);
  const [adding, setAdding] = useState(false);
  const [publish, setPublish] = useState<PublishAsk | null>(null);
  const [uploads, setUploads] = useState<Record<number, UploadState>>({});
  const [month, setMonth] = useState(() => toWall(Date.now()).day.slice(0, 7));
  const [filters, setFilters] = useState<StatsFilters>({ period: "30d", platform: "", metric: "views" });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchSocial(controller.signal)
      .then((d) => { setData(d); setError(null); })
      .catch((e) => { if (!controller.signal.aborted) setError(messageOf(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadKey]);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // Counts what changed here, so an answer that was read before a change never undoes it.
  const edits = useRef(0);
  /** Reads everything again without a trace on screen: the opened post, its video and the typed text stay. */
  const refresh = useCallback(async (): Promise<SocialPost[]> => {
    let seen: number, fresh: SocialData;
    do {
      seen = edits.current;
      fresh = await fetchSocial();
    } while (seen !== edits.current);
    setData((d) => ({ ...fresh, posts: fresh.posts.map((p) => keepMedia(p, d?.posts.find((o) => o.id === p.id))) }));
    return fresh.posts;
  }, []);

  // Once per visit: what did Buffer put online since the last time? A failure changes nothing here.
  const [synced, setSynced] = useState(0);
  const asked = useRef(false);
  const serviceReady = data?.service_ready ?? false;
  useEffect(() => {
    if (!serviceReady || asked.current) return;
    asked.current = true;
    syncSocial()
      .then(async (changed) => {
        if (!changed) return;
        setSynced((n) => n + 1);
        await refresh();
      })
      .catch(() => {});
  }, [serviceReady, refresh]);

  const putPost = useCallback((post: SocialPost) => {
    edits.current += 1;
    setData((d) => {
      if (!d) return d;
      const old = d.posts.find((p) => p.id === post.id);
      const next = keepMedia(post, old);
      return { ...d, posts: old ? d.posts.map((p) => (p.id === post.id ? next : p)) : [next, ...d.posts] };
    });
  }, []);

  // What became of the platforms that were sent, also from a window that is closed by now.
  useEffect(() => readSends((post, variantId) => {
    edits.current += 1;
    setHeard(Date.now());
    setData((d) => d && {
      ...d,
      posts: d.posts.map((p) => (p.id === post.id
        ? { ...p, variants: p.variants.map((v) => (v.id === variantId ? post.variants.find((x) => x.id === variantId) ?? v : v)) }
        : p)),
    });
  }), []);
  // A post whose time came is followed until it is online, once per visit.
  const followed = useRef(new Set<number>());
  useEffect(() => {
    data?.posts.forEach((p) => p.variants.forEach((v) => {
      if (!v.in_buffer || !isBeingPosted(v, now) || followed.current.has(v.id)) return;
      followed.current.add(v.id);
      void followVariant(p.id, v.id);
    }));
  }, [data, now]);

  const upload = useCallback(async (post: SocialPost, file: File) => {
    const set = (s: Partial<UploadState>) =>
      setUploads((u) => ({ ...u, [post.id]: { busy: true, label: "", error: null, note: null, ...s } }));
    set({ label: "Uploading 0%" });
    try {
      const done = await uploadMedia(post, file, (step) => set({ label: step.label }));
      putPost(done.post);
      set({ busy: false, note: done.note });
    } catch (e) {
      set({ busy: false, error: messageOf(e) });
    }
  }, [putPost]);

  const unsaved = !!data?.posts.some((p) => p.variants.some((v) => hasUnsaved(v, drafts[v.id])));
  const busyUpload = Object.values(uploads).some((u) => u.busy);
  const sends = useSocialSends();
  const sending = Object.values(sends).some((s) => s.step === "sending" || s.step === "preparing");
  useEffect(() => {
    if (!unsaved && !busyUpload && !sending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, busyUpload, sending]);

  // Opening starts at the top of the tab; closing returns to where the list or calendar was.
  const topRef = useRef<HTMLDivElement>(null);
  const cameFrom = useRef(0);
  const scrollNext = useRef<"top" | "back" | null>(null);
  const settleScroll = () => {
    const to = scrollNext.current;
    scrollNext.current = null;
    requestAnimationFrame(() => {
      if (to === "back") window.scrollTo({ top: cameFrom.current, behavior: "instant" });
      else if (to === "top" && topRef.current && topRef.current.getBoundingClientRect().top < 72)
        topRef.current.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };
  const openPost = (id: number, platform: Platform) => {
    if (!open && !adding) cameFrom.current = window.scrollY;
    scrollNext.current = "top";
    setAdding(false);
    setOpen({ id, platform });
  };
  const close = () => {
    scrollNext.current = "back";
    setOpen(null);
    setAdding(false);
  };
  useBackToClose(open !== null || adding, close);

  if (!data) {
    return error ? (
      <div className="so-failed">
        <div className="admin-error" role="alert">{error}</div>
        <Button variant="secondary" size="sm" onClick={reload} softDisabled={loading}>
          <SwapText reserveWidth={["Try again", "Trying…"]}>{loading ? "Trying…" : "Try again"}</SwapText>
        </Button>
      </div>
    ) : (
      <div className="admin-loading"><CourtLoader label="Loading posts…" scale={0.7} /></div>
    );
  }

  const shown = open ? data.posts.find((p) => p.id === open.id) : undefined;
  const firstPlatform = (p: SocialPost): Platform =>
    (needsOf([p], data.connected, now)[0]?.variant ?? p.variants.find((v) => v.status === "planned") ?? p.variants.find((v) => v.status === "draft") ?? p.variants[0]).platform;
  const problems = [
    data.storage_ready ? data.media_error : "The video storage is not set up yet, so new videos can't be added here.",
    data.service_error,
  ].filter(Boolean);
  const problem = problems.length > 0 && `${problems.join(" ")} Texts and the calendar still work.`;

  const pane = shown ? `post-${shown.id}` : adding ? "new" : view;
  let content;
  if (shown && open) {
    content = (
      <SocialEditor
        post={shown}
        platform={open.platform}
        onPlatform={(platform) => setOpen({ id: shown.id, platform })}
        data={data}
        now={now}
        drafts={drafts}
        onDraft={change}
        onSettled={settle}
        onPost={putPost}
        onRefresh={refresh}
        onDeleted={() => {
          edits.current += 1;
          setData((d) => d && { ...d, posts: d.posts.filter((p) => p.id !== shown.id) });
          close();
        }}
        onBack={close}
        onPublish={(only, atOnce) => setPublish({ postId: shown.id, only, atOnce })}
        backLabel={view === "calendar" ? "Back to the calendar" : view === "stats" ? "Back to statistics" : "All posts"}
        upload={uploads[shown.id]}
        onFile={(file) => void upload(shown, file)}
        onMediaExpired={reload}
      />
    );
  } else if (adding) {
    content = (
      <NewPostForm
        storageReady={data.storage_ready}
        onBack={close}
        onCreated={(post, file) => {
          putPost(post);
          if (file) void upload(post, file);
          openPost(post.id, data.platforms[0]);
        }}
      />
    );
  } else if (view === "posts") {
    content = (
      <div className="so-stack">
        {data.posts.length > 0 && (
          <SocialTodo posts={data.posts} connected={data.connected} now={now} drafts={drafts} onSettled={settle} onPost={putPost} onOpen={openPost} onPublish={(postId) => setPublish({ postId })} />
        )}
        <PostList
          posts={data.posts}
          connected={data.connected}
          now={now}
          drafts={drafts}
          uploads={uploads}
          onOpen={(p) => openPost(p.id, firstPlatform(p))}
          onNew={() => {
            cameFrom.current = window.scrollY;
            scrollNext.current = "top";
            setAdding(true);
          }}
        />
      </div>
    );
  } else if (view === "calendar") {
    content = <SocialCalendar posts={data.posts} now={now} month={month} onMonth={setMonth} onOpen={openPost} onGoToPosts={() => setView("posts")} />;
  } else {
    content = <SocialStatsView synced={synced} posts={data.posts} platforms={data.platforms} connected={data.connected} filters={filters} onFilters={setFilters} onPost={putPost} onOpen={openPost} now={now} />;
  }

  return (
    <div className="so-tab" ref={topRef}>
      <div className="so-top">
        <SegmentedTabs
          options={VIEWS}
          value={view}
          onChange={(v) => {
            scrollNext.current = "top";
            setOpen(null);
            setAdding(false);
            setView(v);
          }}
          className="so-views"
          itemClassName="so-view"
          thumbRadius={8}
          aria-label="Social"
        />
        <p className="so-hint">
          {howItPosts(data)}All times are New York times.
        </p>
      </div>
      {problem && <p className="so-notice" role="status">{problem}</p>}
      <AnimatePresence mode="wait" initial={false} onExitComplete={settleScroll}>
        <motion.div key={pane} variants={reduce ? reducedFade : swap} initial="hidden" animate="visible" exit="exit">
          {content}
        </motion.div>
      </AnimatePresence>
      <SocialPublish ask={publish} data={data} now={now} drafts={drafts} uploads={uploads} onSettled={settle} onPost={putPost} onClose={() => setPublish(null)} />
    </div>
  );
}
