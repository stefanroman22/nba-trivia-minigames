/**
 * Types + fetchers for the admin Social tab. Mirrors backend/social/api.py.
 * A file goes from the browser straight to storage; only its key goes to our own server.
 */
import { apiFetch, getAccessToken } from "../../utils/Api";
import { BACKEND_URL } from "../../configurations/backend";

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
};

export type SocialPost = {
  id: number;
  title: string;
  kind: SocialKind;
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
export type SocialStats = {
  posts: number;
  totals: Numbers;
  days: ({ day: string } & Numbers)[];
  platforms: ({ platform: Platform; posts: number } & Numbers)[];
  rows: StatsRow[];
  updated_at: string | null;
};

/** A status as the panel shows it (markOf in socialCore.ts). */
export type Mark = SocialStatus | "late" | "buffer";
export const MARK_LABEL: Record<Mark, string> = {
  draft: "Not planned", planned: "Planned", scheduled: "Scheduled", posted: "Posted", failed: "Failed", skipped: "Skipped", late: "Not posted yet",
  buffer: "Draft in Buffer",
};

const BASE = `${BACKEND_URL}/admin/social`;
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
  if (!res.ok) throw new Error(data.error || data.detail || "The server did not answer as expected. Try again.");
  return data as T;
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const post = (path: string, options: RequestInit) => call<{ post: SocialPost }>(path, options).then((d) => d.post);

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export const fetchSocial = (signal?: AbortSignal) => call<SocialData>("posts/", signal ? { signal } : {});
export const createPost = (body: { title: string; kind: SocialKind; variants?: unknown }) => post("posts/", send("POST", body));
export const updatePost = (id: number, body: { title?: string; media_key?: string; poster_key?: string; duration_s?: number }) =>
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
};
export const updateVariant = (id: number, body: VariantPatch) => post(`variants/${id}/`, send("PATCH", body));

/* Buffer, the service that puts a post online at its time. */
type Handed = { post: SocialPost; preparing: boolean };
const handing = new Map<number, Promise<Handed>>();
/** The call that is handing this post to Buffer right now, if any: it goes on when its screen is closed. */
export const handingOver = (id: number) => handing.get(id);
/** Hands a planned post to Buffer. `preparing`: Buffer still reads the file and nothing is scheduled, so ask again.
 *  One call at a time per post: a second one gets the answer of the first. */
export function scheduleVariant(id: number): Promise<Handed> {
  const running = handing.get(id);
  if (running) return running;
  const started = call<Handed>(`variants/${id}/schedule/`, send("POST", {})).finally(() => handing.delete(id));
  handing.set(id, started);
  return started;
}
export const takeBackVariant = (id: number) => post(`variants/${id}/take-back/`, send("POST", {}));
/** Reads from Buffer what went online and how it does. True when something changed. */
export const syncSocial = () => call<{ changed: boolean }>("sync/", send("POST", {})).then((d) => d.changed);

export const saveNumbers = (id: number, body: { day: string } & Numbers) => post(`variants/${id}/metrics/`, send("PUT", body));
export const fetchSocialStats = (period: StatsPeriod, platform: string, signal?: AbortSignal) =>
  call<SocialStats>(`stats/?${new URLSearchParams({ period, platform })}`, signal ? { signal } : {});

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
