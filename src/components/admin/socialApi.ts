/**
 * Types + fetchers for the admin Social tab. Mirrors backend/social/api.py.
 * A file goes from the browser straight to storage; only its key goes to our own server.
 */
import { apiFetch, getAccessToken } from "../../utils/Api";
import { BACKEND_URL } from "../../configurations/backend";
import { isBeingPosted, isWritable, sameWords, type Wording } from "./socialCore";

export type Platform = "tiktok" | "instagram" | "shorts" | "facebook" | "x" | "linkedin" | "reddit";
export type SocialKind = "video" | "image" | "text";
export type SocialStatus = "draft" | "planned" | "scheduled" | "posted" | "failed" | "skipped";
export type Metric = "views" | "likes" | "comments" | "shares" | "saves";
export type Numbers = Record<Metric, number>;
/** Null: the platform does not give this count. Never shown as 0. */
export type Counts = Record<Metric, number | null>;

export const METRICS: Metric[] = ["views", "likes", "comments", "shares", "saves"];
export const METRIC_LABEL: Record<Metric, string> = {
  views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves",
};
export const PLATFORM_LABEL: Record<Platform, string> = {
  tiktok: "TikTok", instagram: "Instagram", shorts: "YouTube Shorts", facebook: "Facebook", x: "X", linkedin: "LinkedIn", reddit: "Reddit",
};
/** Where a draft or an account in Buffer is changed. */
export const BUFFER_URL = "https://publish.buffer.com";
export const KIND_LABEL: Record<SocialKind, string> = { video: "Video", image: "Image", text: "Text" };

/** Which side of the running test a post is on. Empty: not part of it. */
export type Version = "" | "A" | "B";
/** Percentages only the platform's own app shows, by name (HAND in socialCore.ts), and the day they were typed. */
export type ByHand = { day?: string } & { [name: string]: number | string | undefined };

export type Variant = {
  id: number;
  platform: Platform;
  title: string;
  text: string;
  hashtags: string[];
  status: SocialStatus;
  planned_at: string | null;
  posted_at: string | null;
  url: string;
  error: string;
  errors: string[];
  notes: string[];
  /** Buffer has this post: it posts it or posted it, or holds a draft that only Buffer can change. */
  in_buffer: boolean;
  /** `watch_s`: the average time watched, in seconds. */
  metrics: ({ day: string; reach?: number | null; watch_s?: number | null } & Counts) | null;
  by_hand: ByHand;
};

export type SocialPost = {
  id: number;
  title: string;
  kind: SocialKind;
  version: Version;
  duration_s: number | null;
  created_at: string;
  has_media: boolean;
  media_url: string | null;
  poster_url: string | null;
  variants: Variant[];
};

export type PlatformRule = {
  aim: [number, number];
  /** LinkedIn without a video or image is aimed longer. */
  aim_alone?: [number, number];
  limit: number;
  hashtags: [number, number];
  times: { days: number[]; time: string }[];
  title_aim?: [number, number];
  title_limit?: number;
};

/** An account connected in Buffer. `ok` is false when Buffer can no longer post to it. */
export type Account = { platform: Platform; name: string; ok: boolean };

export type SocialData = {
  posts: SocialPost[];
  platforms: Platform[];
  rules: Record<Platform, PlatformRule>;
  storage_ready: boolean;
  media_error: string | null;
  connected: Account[];
  service_ready: boolean;
  service_error: string | null;
};

export type StatsPeriod = "7d" | "30d" | "90d" | "all";
export type StatsRow = Counts & {
  post_id: number;
  variant_id: number;
  title: string;
  platform: Platform;
  posted_at: string;
  url: string;
  measured: boolean;
  in_buffer: boolean;
};
/** A post against our own normal: views at day 2 and 7, and the middle of our posts before it on that platform. */
export type CompareRow = {
  variant_id: number;
  version: Version;
  early: number | null;
  week: number | null;
  normal: number | null;
  times: number | null;
  by_hand: ByHand;
};
type TestSide = { posts: number; views: number | null };
export type TestRow = { platform: Platform; A: TestSide; B: TestSide; state: "running" | "same" | "leaning" | "probably"; better: "A" | "B" | null };
export type SocialStats = {
  posts: number;
  totals: Numbers;
  days: ({ day: string } & Numbers)[];
  platforms: ({ platform: Platform; posts: number } & Numbers)[];
  rows: StatsRow[];
  updated_at: string | null;
  /** About every post that is online, whatever the period. */
  compare: { rows: CompareRow[]; test: TestRow[]; per_side: number; enough: number };
};

/** A status as the panel shows it (markOf in socialCore.ts). */
export type Mark = SocialStatus | "late" | "buffer" | "posting";
export const MARK_LABEL: Record<Mark, string> = {
  draft: "Not planned", planned: "Planned", scheduled: "Scheduled", posted: "Posted", failed: "Failed", skipped: "Skipped", late: "Not posted yet",
  buffer: "Draft in Buffer", posting: "Being posted",
};

const BASE = `${BACKEND_URL}/admin/social`;
/** The server said no and why. Any other failure leaves open whether it was done. */
class Refusal extends Error {}
const NO_CONNECTION = "No connection. Check your internet and try again.";

async function call<T>(path: string, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch(`${BASE}/${path}`, options);
  } catch (e) {
    if (options.signal?.aborted) throw e;
    // A TypeError is fetch's own "Failed to fetch"; any other error already says what happened.
    throw e instanceof TypeError ? new Error(NO_CONNECTION) : e;
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const text = data.error || data.detail || "The server did not answer as expected. Try again.";
    throw res.status === 400 ? new Refusal(text) : new Error(text);
  }
  return data as T;
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const post = (path: string, options: RequestInit) => call<{ post: SocialPost }>(path, options).then((d) => d.post);

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export const fetchSocial = (signal?: AbortSignal) => call<SocialData>("posts/", signal ? { signal } : {});
export const createPost = (body: { title: string; kind: SocialKind; variants?: unknown }) => post("posts/", send("POST", body));
export const updatePost = (id: number, body: { title?: string; version?: Version; media_key?: string; poster_key?: string; duration_s?: number }) =>
  post(`posts/${id}/`, send("PATCH", body));
export const deletePost = (id: number) => call<void>(`posts/${id}/`, { method: "DELETE" });

export type VariantPatch = {
  text?: string;
  title?: string;
  hashtags?: string[];
  planned_at?: string | null;
  posted_at?: string;
  status?: SocialStatus;
  url?: string;
  by_hand?: Record<string, number | null>;
};
export const updateVariant = (id: number, body: VariantPatch) => post(`variants/${id}/`, send("PATCH", body));

/* ------------------------------------------------------------------ */
/*  Handing a post to Buffer, the service that puts it online          */
/* ------------------------------------------------------------------ */
/** How far one platform is. sending and preparing: Buffer does not have it yet. posting: Buffer is putting it online.
 *  slow: still doing that after two minutes, and no longer asked. refused: it was not sent, `error` says why. */
export type Send = { step: "sending" | "preparing" | "posting" | "slow" | "done" | "refused"; error: string | null };
export type SendOrder = {
  /** When it goes online. Null: at once. */
  at: string | null;
  /** The words that were on screen when it was pressed: exactly these go out, or nothing does. */
  wording: Wording;
  onSaved?: () => void;
  /** Buffer has it. */
  onTaken?: () => void;
};

const ASK_MS = 5000;
const PREPARE_LONGEST_MS = 3 * 60_000;
const POSTING_LONGEST_MS = 2 * 60_000;
const wait = () => new Promise((resolve) => window.setTimeout(resolve, ASK_MS));

/* These live outside React: what was sent goes on when its window, the post or the tab is closed. */
let sends: Record<number, Send> = {};
const watchers = new Set<() => void>();
const readers = new Set<(post: SocialPost, variantId: number) => void>();
const handing = new Map<number, Promise<Send>>();

export const sendsNow = () => sends;
export function watchSends(onChange: () => void) {
  watchers.add(onChange);
  return () => { watchers.delete(onChange); };
}
/** Hears what became of each platform. Only that one of `post` is news: several run at once, and an older answer
 *  must not undo what another one just reported. */
export function readSends(reader: (post: SocialPost, variantId: number) => void) {
  readers.add(reader);
  return () => { readers.delete(reader); };
}
function setSend(id: number, step: Send["step"], error: string | null = null): Send {
  sends = { ...sends, [id]: { step, error } };
  watchers.forEach((w) => w());
  return sends[id];
}
/** Forgets a refusal that was read, before something else is tried. */
export function forgetSend(id: number) {
  if (handing.has(id) || !sends[id]) return;
  sends = { ...sends };
  delete sends[id];
  watchers.forEach((w) => w());
}

function report(p: SocialPost | undefined, id: number): Variant | undefined {
  const v = p?.variants.find((x) => x.id === id);
  if (p && v) readers.forEach((r) => r(p, id));
  return v;
}

/** One call at a time per platform: a second press, or the window opened again, gets the answer of the first. */
function once(id: number, start: () => Promise<Send>): Promise<Send> {
  const running = handing.get(id);
  if (running) return running;
  const started = start().finally(() => handing.delete(id));
  handing.set(id, started);
  return started;
}

/** Asks until Buffer put it online. `lost`: why we are not sure that Buffer took it, if so. */
async function follow(postId: number, id: number, lost: string | null): Promise<Send> {
  setSend(id, "posting");
  for (const stopAt = Date.now() + POSTING_LONGEST_MS; Date.now() < stopAt;) {
    await wait();
    const v = report(await post(`posts/${postId}/check/`, send("POST", {})).catch(() => undefined), id);
    if (!v || isBeingPosted(v, Date.now())) continue;
    if (v.status !== "draft" && v.status !== "planned") return setSend(id, "done");
    return setSend(id, "refused", lost ?? "Buffer did not post this. Look at it again.");
  }
  return setSend(id, "slow");
}

async function handOver(p: SocialPost, variant: Variant, { at, wording, onSaved, onTaken }: SendOrder): Promise<Send> {
  const id = variant.id;
  const look = async () => report((await fetchSocial()).posts.find((x) => x.id === p.id), id);
  setSend(id, "sending");
  try {
    if (isWritable(variant)) {
      report(await updateVariant(id, wording), id);
      onSaved?.();
    } else {
      const fresh = await look();
      if (!fresh || !sameWords(fresh, wording)) throw new Refusal("This text was changed in the meantime. Look at it again.");
    }
    for (const stopAt = Date.now() + PREPARE_LONGEST_MS; ;) {
      const answer = await call<{ post: SocialPost; preparing: boolean }>(`variants/${id}/schedule/`, send("POST", at ? { planned_at: at } : { now: true }));
      report(answer.post, id);
      if (!answer.preparing) break;
      if (Date.now() + ASK_MS > stopAt) throw new Refusal(`Buffer is still reading the ${p.kind}, so this was not sent. Wait a minute and try again.`);
      setSend(id, "preparing");
      await wait();
    }
    onTaken?.();
    return at ? setSend(id, "done") : await follow(p.id, id, null);
  } catch (e) {
    // It can have gone through all the same: the answer got lost, or it was sent from another window.
    const v = await look().catch(() => undefined);
    if (v?.status === "posted") return setSend(id, "done");
    if (!at && v && isBeingPosted(v, Date.now())) return follow(p.id, id, messageOf(e));
    if (at && !(e instanceof Refusal) && v?.status === "scheduled" && v.planned_at && Math.abs(Date.parse(v.planned_at) - Date.parse(at)) < 1000) {
      onTaken?.();
      return setSend(id, "done");
    }
    return setSend(id, "refused", messageOf(e));
  }
}

/** Hands one platform's post to Buffer and follows it until it is scheduled or online. Never rejects. */
export const sendVariant = (p: SocialPost, v: Variant, order: SendOrder) => once(v.id, () => handOver(p, v, order));
/** Its time came while nobody followed it. */
export const followVariant = (postId: number, id: number) => once(id, () => follow(postId, id, null));

export const takeBackVariant = (id: number) => post(`variants/${id}/take-back/`, send("POST", {}));
/** Reads from Buffer what went online and how it does. True when something changed. */
export const syncSocial = () => call<{ changed: boolean }>("sync/", send("POST", {})).then((d) => d.changed);

export const saveNumbers = (id: number, body: { day: string } & Numbers) => post(`variants/${id}/metrics/`, send("PUT", body));
export const fetchSocialStats = (period: StatsPeriod, platform: string, signal?: AbortSignal) =>
  call<SocialStats>(`stats/?${new URLSearchParams({ period, platform })}`, signal ? { signal } : {})
    // During a release the page can be live a moment before the server that sends `compare`.
    .then((r) => ({ ...r, compare: r.compare ?? { rows: [], test: [], per_side: 10, enough: 5 } }));

/* ------------------------------------------------------------------ */
/*  Files                                                              */
/* ------------------------------------------------------------------ */
export const MAX_BYTES = 50 * 1024 * 1024;
export const ACCEPT: Record<SocialKind, string> = { video: "video/mp4", image: "image/jpeg,image/png,image/webp", text: "" };

/** Why this file can't be used for this kind of post, or null. */
export function fileProblem(kind: SocialKind, file: File): string | null {
  if (!ACCEPT[kind].split(",").includes(file.type)) return kind === "video" ? "Choose an MP4 video." : "Choose a JPG, PNG or WebP image.";
  if (file.size > MAX_BYTES) return "This file is larger than 50 MB. Choose a smaller one.";
  return file.size ? null : "This file is empty.";
}

/** One file to storage, with its progress (0 to 1). Resolves with the key to save on the post. */
async function sendFile(postId: number, file: Blob, onProgress: (part: number) => void): Promise<string> {
  const target = await call<{ key: string; url: string; method: string; local: boolean }>(
    `posts/${postId}/upload/`, send("POST", { content_type: file.type, size: file.size }));
  // XMLHttpRequest, not fetch: only it reports how far an upload is.
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.local ? `${BACKEND_URL}${target.url}` : target.url);
    xhr.setRequestHeader("Content-Type", file.type);
    // Our own login goes to our own server only, never to the storage.
    if (target.local) xhr.setRequestHeader("Authorization", `Bearer ${getAccessToken()}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`The storage refused the file (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error(NO_CONNECTION));
    xhr.send(file);
  });
  return target.key;
}

/** The length of a video and a picture of it at 1.5 s. Either is null when this browser can't read the video. */
async function readVideo(file: File): Promise<{ seconds: number | null; poster: Blob | null }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const event = (name: string) => new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), 10_000);
    video.addEventListener(name, () => { window.clearTimeout(timer); resolve(); }, { once: true });
    video.addEventListener("error", () => { window.clearTimeout(timer); reject(new Error("unreadable")); }, { once: true });
  });
  let seconds: number | null = null;
  try {
    const loaded = event("loadeddata");
    video.src = url;
    await loaded;
    if (Number.isFinite(video.duration) && video.duration > 0) seconds = Math.round(video.duration * 100) / 100;
    const seeked = event("seeked");
    video.currentTime = Math.min(1.5, (seconds ?? 3) / 2);
    await seeked;
    const scale = Math.min(1, 720 / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return { seconds, poster: await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85)) };
  } catch {
    return { seconds, poster: null };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export type UploadStep = { key: "file" | "poster" | "save"; label: string };

/** Puts the file (and for a video its picture and length) on a post. Safe to run again after a failure.
 *  `note` says what is missing when the post itself is fine. */
export async function uploadMedia(p: SocialPost, file: File, onStep: (s: UploadStep) => void): Promise<{ post: SocialPost; note: string | null }> {
  onStep({ key: "file", label: "Uploading 0%" });
  const media_key = await sendFile(p.id, file, (part) => onStep({ key: "file", label: `Uploading ${Math.floor(part * 100)}%` }));
  const extra: { poster_key?: string; duration_s?: number } = {};
  let note: string | null = null;
  if (p.kind === "video") {
    onStep({ key: "poster", label: "Making the picture" });
    const { seconds, poster } = await readVideo(file);
    if (seconds) extra.duration_s = seconds;
    try {
      if (!poster) throw new Error("no picture");
      extra.poster_key = await sendFile(p.id, poster, () => {});
    } catch {
      extra.poster_key = ""; // never the picture of the video before it
      note = "The video is saved, but this browser could not make a picture of it.";
    }
  }
  onStep({ key: "save", label: "Saving" });
  return { post: await updatePost(p.id, { media_key, ...extra }), note };
}

/** Storage signs a new address in every answer. Keeping the old address of the same file stops a video from
 *  starting over after each save, and keeps it when the answer has none because the storage was down. */
export function keepMedia(next: SocialPost, old?: SocialPost): SocialPost {
  const keep = (fresh: string | null, known?: string | null) =>
    known && next.has_media && (!fresh || fresh.split("?")[0] === known.split("?")[0]) ? known : fresh;
  return old ? { ...next, media_url: keep(next.media_url, old.media_url), poster_url: keep(next.poster_url, old.poster_url) } : next;
}
