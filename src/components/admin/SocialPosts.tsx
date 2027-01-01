/** Social tab, Posts: the list of posts, and the form for a new one. */
import { useId, useRef, useState, type FormEvent } from "react";
import { Button, Field } from "../ui";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { hasUnsaved, type SocialDraft } from "../../hooks/useSocialDrafts";
import type { UploadState } from "./SocialTab";
import { ErrorLine, MarkIcon, Reveal, VersionMark } from "./SocialBits";
import {
  ACCEPT, KIND_LABEL, PLATFORM_LABEL, createPost, fileProblem, messageOf, type Account, type SocialKind, type SocialPost,
} from "./socialApi";
import { stateLines } from "./socialCore";

export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="so-back" onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 6l-6 6 6 6" />
      </svg>
      {label}
    </button>
  );
}

const fmtLength = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
/** "Video, 0:42" */
export function KindLine({ post }: { post: SocialPost }) {
  return <>{KIND_LABEL[post.kind]}{post.duration_s ? `, ${fmtLength(post.duration_s)}` : ""}</>;
}

/* ------------------------------------------------------------------ */
/*  The list                                                           */
/* ------------------------------------------------------------------ */
export function PostList({ posts, connected, now, drafts, uploads, onOpen, onNew }: {
  posts: SocialPost[];
  connected: Account[];
  now: number;
  drafts: Record<number, SocialDraft>;
  uploads: Record<number, UploadState>;
  onOpen: (p: SocialPost) => void;
  onNew: () => void;
}) {
  return (
    <div className="so-stack">
      <div className="so-bar">
        <span className="admin-muted">{posts.length === 1 ? "1 post" : `${posts.length} posts`}</span>
        <Button size="sm" onClick={onNew}>New post</Button>
      </div>
      {posts.length === 0 ? (
        <div className="admin-empty">No posts yet. Press New post to add a video, an image or a text.</div>
      ) : (
        <ul className="so-list">
          {posts.map((p) => {
            const picture = p.poster_url ?? (p.kind === "image" ? p.media_url : null);
            const up = uploads[p.id];
            const missing = p.kind !== "text" && !p.has_media;
            return (
              <li key={p.id}>
                <button type="button" className="surface so-card" onClick={() => onOpen(p)}>
                  <span className="so-thumb">
                    {picture ? <img src={picture} alt="" /> : <KindGlyph kind={p.kind} />}
                  </span>
                  <span className="so-card-text">
                    <span className="so-card-name">{p.title}<VersionMark version={p.version} /></span>
                    <span className="so-card-meta"><KindLine post={p} /></span>
                    {stateLines(p, connected, now).map((l) => (
                      <span key={l.text} className={`so-card-line is-${l.mark}`}>
                        <MarkIcon mark={l.mark} size={15} />
                        <span>{l.text}{l.platforms.length > 0 && `: ${l.platforms.map((x) => PLATFORM_LABEL[x]).join(", ")}`}</span>
                      </span>
                    ))}
                    {(up?.busy || missing) && (
                      <span className="so-card-flag">{up?.busy ? up.label : p.kind === "video" ? "The video is missing" : "The image is missing"}</span>
                    )}
                    {p.variants.some((v) => hasUnsaved(v, drafts[v.id])) && <span className="so-card-flag">Text not saved</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function KindGlyph({ kind }: { kind: SocialKind }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "text" ? <path d="M5 7h14M5 12h14M5 17h8" />
        : kind === "image" ? <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M4 16l5-4.5 4 3.5 3-2.5 4 3.5M15.5 9v.01" /></>
        : <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M10.3 9l4.6 3-4.6 3z" /></>}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Files                                                              */
/* ------------------------------------------------------------------ */
/** A button that opens the file picker. The native input stays the control: it keeps its name and the keyboard. */
export function FilePick({ label, accept, name, disabled = false, quiet = false, onFile }: {
  label: string;
  accept: string;
  name: string;
  disabled?: boolean;
  quiet?: boolean;
  onFile: (f: File) => void;
}) {
  return (
    <label className={`${quiet ? "so-quiet" : "btn btn-secondary btn-sm"} so-pick${disabled ? " is-off" : ""}`}>
      <SwapText>{label}</SwapText>
      <input
        type="file"
        name={name}
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // the same file can be chosen again after a failure
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

const KINDS = (["video", "image", "text"] as const).map((key) => ({ key, label: KIND_LABEL[key] }));

/* ------------------------------------------------------------------ */
/*  New post                                                           */
/* ------------------------------------------------------------------ */
export function NewPostForm({ storageReady, onBack, onCreated }: {
  storageReady: boolean;
  onBack: () => void;
  onCreated: (post: SocialPost, file: File | null) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<SocialKind>("video");
  const [file, setFile] = useState<File | null>(null);
  const [texts, setTexts] = useState<{ name: string; value: unknown } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [textsError, setTextsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const readTexts = async (f: File) => {
    setTextsError(null);
    try {
      const value: unknown = JSON.parse(await f.text());
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("shape");
      setTexts({ name: f.name, value });
    } catch {
      setTexts(null);
      setTextsError("This file can't be read. Choose the texts.json that belongs to the post.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError("Give the post a name.");
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onCreated(await createPost({ title: title.trim(), kind, variants: texts?.value ?? {} }), kind === "text" ? null : file);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <div className="so-stack">
      <BackButton label="All posts" onClick={onBack} />
      <form className="surface so-form" onSubmit={submit} noValidate>
        <h2 className="font-display so-title">New post</h2>
        <div className="so-field">
          <label className="so-label" htmlFor={`${id}-name`}>Name</label>
          <Field ref={nameRef} id={`${id}-name`} name="title" maxLength={120} autoComplete="off" value={title} onChange={(e) => { setTitle(e.target.value); setError(null); }} />
          <span className="so-help">Only you see this name.</span>
        </div>
        <div className="so-field">
          <span className="so-label">Kind</span>
          <SegmentedTabs
            kind="radio"
            options={KINDS}
            value={kind}
            onChange={(k) => { setKind(k); setFile(null); setFileError(null); }}
            className="so-views so-kinds"
            itemClassName="so-view"
            thumbRadius={8}
            aria-label="Kind of post"
          />
        </div>
        <Reveal show={kind !== "text"}>
          <div className="so-field">
            <span className="so-label"><SwapText>{kind === "image" ? "Image" : "Video"}</SwapText></span>
            <div className="so-file">
              <FilePick
                label={file ? "Choose another file" : "Choose a file"}
                accept={ACCEPT[kind]}
                name="media"
                disabled={!storageReady || busy}
                onFile={(f) => {
                  const problem = fileProblem(kind, f);
                  setFileError(problem);
                  setFile(problem ? null : f);
                }}
              />
              <span className="so-help so-file-name">
                {file ? file.name : storageReady ? (kind === "image" ? "JPG, PNG or WebP, up to 50 MB" : "MP4, up to 50 MB") : "You can add the file later."}
              </span>
            </div>
            <ErrorLine text={fileError} />
          </div>
        </Reveal>
        <div className="so-field">
          <span className="so-label">Texts (optional)</span>
          <div className="so-file">
            <FilePick label={texts ? "Choose another file" : "Choose texts.json"} accept="application/json,.json" name="texts" disabled={busy} onFile={(f) => void readTexts(f)} />
            <span className="so-help so-file-name">{texts ? texts.name : "Or type the texts after this step."}</span>
          </div>
          <ErrorLine text={textsError} />
        </div>
        <div>
          <Button type="submit" softDisabled={busy}>
            <SwapText reserveWidth={["Add post", "Adding…"]}>{busy ? "Adding…" : "Add post"}</SwapText>
          </Button>
          <ErrorLine text={error} />
        </div>
      </form>
    </div>
  );
}
