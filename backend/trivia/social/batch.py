"""The weekly batch of Instagram Reel drafts (`manage.py social_drafts`).

Per draft, in order: pick a quiz item -> script, caption, hashtags, time -> render -> probe (the file must
be 1080x1920, h264, yuv420p, at most 30 s and `MAX_VIDEO_BYTES`) -> upload -> GET the public URL (must be 200
with `content-type: video/mp4`) -> create the row. A `SocialPost` row exists only for a video that passed
every check. The upload is one `upload_plan` (the MP4s, then `batch.json` last); before it, a budget guard
sums what the bucket already holds and refuses to go past `STORAGE_BUDGET_BYTES` (under `social/`) or
`BUCKET_LIMIT_BYTES` (the whole bucket).

`--dry-run` renders and probes into `out_dir` but makes no storage call and writes no row. Storage comes from
`trivia.questions.storage` (`StorageConfig`, `s3_client`, `public_url`); the upload from
`trivia.data_pipeline.publish.upload_plan`. Never called from a request (rule BE-15).
"""
import datetime
import os
import re
import sys
import time

import requests
from django.core.exceptions import ImproperlyConfigured
from django.core.management.base import CommandError
from django.db import Error as DbError, IntegrityError

from trivia.data_pipeline.manifest import sha256_file
from trivia.data_pipeline.publish import MANIFEST_CACHE, POOL_CACHE, upload_plan
from trivia.questions.storage import StorageConfig, public_url, s3_client

from . import render, schedule, script as script_mod, sources
from .theme import HEIGHT, WIDTH

MIN_DRAFTS, MAX_DRAFTS, DEFAULT_DRAFTS = 3, 5, 4
MAX_VIDEO_BYTES = 8 * 1024 * 1024
STORAGE_BUDGET_BYTES = 300 * 1024 * 1024  # this feature's share of the bucket (docs/marketing/social.md, Storage budget)
BUCKET_LIMIT_BYTES = 800 * 1024 * 1024    # everything in the bucket: the live site's files share it
MAX_DURATION_S = 30
KEY_PREFIX = "social/"
HTTP_ATTEMPTS = 3     # a fresh object can take a moment to appear on the public CDN
HTTP_RETRY_WAIT = 2   # seconds between attempts
TABLE_MISSING = "SocialPost table missing: deploy the backend so migration 0023 runs"


def _emit(stdout, line):
    (stdout or sys.stdout).write(line + "\n")


def _slug(text):
    return re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-") or "x"


def _http_check(url):
    """(status, content-type) of a public URL, from a streamed GET (headers only, the body is not read)."""
    try:
        res = requests.get(url, stream=True, timeout=30)
    except requests.RequestException as e:
        return 0, f"error: {e.__class__.__name__}"
    try:
        return res.status_code, res.headers.get("content-type", "")
    finally:
        res.close()


def _is_video(status, content_type):
    return status == 200 and content_type.split(";")[0].strip().lower() == "video/mp4"


def _public_check(url):
    status, content_type = 0, ""
    for attempt in range(HTTP_ATTEMPTS):
        status, content_type = _http_check(url)
        if _is_video(status, content_type):
            return status, content_type, True
        if attempt < HTTP_ATTEMPTS - 1:
            time.sleep(HTTP_RETRY_WAIT)
    return status, content_type, False


def _problems(info, size):
    """What is wrong with a rendered file, as short phrases (empty = it passes)."""
    bad = []
    if (info["width"], info["height"]) != (WIDTH, HEIGHT):
        bad.append(f"size {info['width']}x{info['height']}")
    if info["vcodec"] != "h264" or info["pix_fmt"] != "yuv420p":
        bad.append(f"codec {info['vcodec']}/{info['pix_fmt']}")
    if info["duration"] > MAX_DURATION_S:
        bad.append(f"duration {info['duration']}s")
    if size > MAX_VIDEO_BYTES:
        bad.append(f"{size} bytes over {MAX_VIDEO_BYTES}")
    return bad


def _storage_used(client, bucket):
    """(bytes under `social/`, bytes in the whole bucket), from one paged listing."""
    social, total, token = 0, 0, None
    while True:
        kwargs = {"Bucket": bucket}
        if token:
            kwargs["ContinuationToken"] = token
        res = client.list_objects_v2(**kwargs)
        for o in res.get("Contents", []):
            total += o.get("Size", 0)
            if o["Key"].startswith(KEY_PREFIX):
                social += o.get("Size", 0)
        if not res.get("IsTruncated"):
            return social, total
        token = res.get("NextContinuationToken")


def _mb(n):
    return f"{n / (1024 * 1024):.1f}"


def _table_missing(e):
    """True when a database error says the table does not exist (sqlite text; Postgres code or text)."""
    if getattr(e.__cause__, "pgcode", None) == "42P01":
        return True
    return re.search(r'no such table|relation "[^"]*" does not exist', str(e)) is not None


def _existing(dry_run):
    """Every row already proposed for the platform. A missing table is an error, except in a dry run where
    it means "nothing used yet". Any other database error is named by its class only: its text can hold the
    host and user, and the job's log is public."""
    from trivia.models import SocialPost

    try:
        rows = list(SocialPost.objects.filter(platform=SocialPost.PLATFORM_INSTAGRAM)
                    .values("source_game", "source_qid", "batch", "status", "storage_key", "suggested_time"))
    except DbError as e:
        if not _table_missing(e):
            raise CommandError(f"database error while reading SocialPost: {e.__class__.__name__}") from None
        if dry_run:
            return []
        raise CommandError(f"{TABLE_MISSING} ({e})")
    return rows


def run_batch(count, week, out_dir, dry_run, now=None, stdout=None):
    """Top the week up to `count` drafts (clamped to 3..5). Returns
    {"week", "existing", "created": [ids], "rendered": [keys], "skipped": [reasons], "failed": [reasons]}.

    Raises CommandError for a missing table, missing storage settings, or the storage budget; the caller
    decides the exit code from the counts."""
    from trivia.models import SocialPost

    count = max(MIN_DRAFTS, min(MAX_DRAFTS, int(count)))
    week = week or schedule.target_week(now)
    schedule.parse_week(week)  # ValueError for a malformed week
    result = {"week": week, "existing": 0, "created": [], "rendered": [], "skipped": [], "failed": []}

    all_rows = _existing(dry_run)
    week_rows = [r for r in all_rows if r["batch"] == week]
    # a rejected or failed draft leaves its place (and its slot) free, but its quiz item stays used
    active = [r for r in week_rows if r["status"] not in (SocialPost.STATUS_REJECTED, SocialPost.STATUS_FAILED)]
    existing = len(active)
    result["existing"] = existing
    need = count - existing
    if need <= 0:
        result["skipped"].append(f"{week} already has {existing} drafts (target {count})")
        return result

    cfg = client = None
    if not dry_run:
        try:
            cfg = StorageConfig.from_env()
        except ImproperlyConfigured as e:
            raise CommandError(str(e))
        client = s3_client(cfg)

    used = {(r["source_game"], r["source_qid"]) for r in all_rows}
    rows_by_kind = {k: sources.load_rows(k) for k in sources.KINDS}
    week_mvps = {r["source_qid"] for r in week_rows if r["source_game"] == sources.SOURCE_GAME["mvp"]}
    week_players = {r["mvp"] for r in rows_by_kind["mvp"] if sources.qid_of("mvp", r) in week_mvps}
    items = sources.pick_items(need, used, week, rows_by_kind, week_players)
    if len(items) < need:
        result["skipped"].append(f"only {len(items)} unused quiz items for {need} drafts")
    # the first slots of the week that no active draft holds yet
    taken = {r["suggested_time"] for r in active}
    times = [t for t in schedule.suggest_times(week, len(schedule.POSTING_SLOTS)) if t not in taken]
    if len(times) < len(items):
        result["skipped"].append(f"only {len(times)} free posting slots for {len(items)} drafts")

    os.makedirs(out_dir, exist_ok=True)
    ready = []  # drafts that rendered and passed the probe
    for item, when in zip(items, times):
        label = f"{item['kind']} {item['source_qid']}"
        tmp = os.path.join(out_dir, f"draft-{_slug(item['kind'])}-{_slug(item['source_qid'])}.tmp.mp4")
        try:
            spec = script_mod.build_script(item, rows_by_kind[item["kind"]], week)
            render.render_video(spec, tmp)
            info = render.probe(tmp)
            size = os.path.getsize(tmp)
        except (render.RenderError, ValueError, KeyError) as e:
            if os.path.exists(tmp):
                os.remove(tmp)
            result["failed"].append(f"{label}: render failed: {e}")
            continue
        bad = _problems(info, size)
        if bad:
            os.remove(tmp)
            result["failed"].append(f"{label}: " + ", ".join(bad))
            continue
        sha = sha256_file(tmp)
        name = f"{item['kind']}-{_slug(item['source_qid'])}-{sha[:8]}.mp4"
        path = os.path.join(out_dir, name)
        os.replace(tmp, path)
        ready.append({
            "item": item, "script": spec, "when": when, "info": info, "size": size, "sha": sha,
            "path": path, "key": f"{KEY_PREFIX}reels/{week}/{name}",
        })

    if dry_run:
        for d in ready:
            result["rendered"].append(d["key"])
            _emit(stdout, f"DRAFT id=- kind={d['item']['kind']} {d['info']['width']}x{d['info']['height']} "
                          f"{d['info']['duration']:.1f}s video/mp4 dry-run key={d['key']}")
        return result
    if not ready:
        return result

    used_bytes, bucket_bytes = _storage_used(client, cfg.bucket)
    new_bytes = sum(d["size"] for d in ready)
    if used_bytes + new_bytes > STORAGE_BUDGET_BYTES:
        raise CommandError(
            f"storage budget reached: {_mb(used_bytes)} MB of {STORAGE_BUDGET_BYTES // (1024 * 1024)} MB "
            f"under {KEY_PREFIX}; ask the owner")
    if bucket_bytes + new_bytes > BUCKET_LIMIT_BYTES:
        raise CommandError(
            f"storage budget reached: {_mb(bucket_bytes)} MB of {BUCKET_LIMIT_BYTES // (1024 * 1024)} MB "
            f"in the whole bucket; ask the owner")

    generated = (now or datetime.datetime.now(datetime.timezone.utc))
    keys = [r["storage_key"] for r in week_rows if r["storage_key"]] + [d["key"] for d in ready]
    plan = {
        "objects": [{"key": d["key"], "local_path": d["path"], "content_type": "video/mp4",
                     "cache_control": POOL_CACHE} for d in ready],
        "manifest_key": f"{KEY_PREFIX}reels/{week}/batch.json",
        "manifest": {"week": week, "generated_at": generated.isoformat(), "keys": keys},
        "manifest_cache": MANIFEST_CACHE,
    }
    upload_plan(plan, client, cfg.bucket)

    for d in ready:
        item, spec, info = d["item"], d["script"], d["info"]
        url = public_url(cfg, d["key"])
        status, content_type, ok = _public_check(url)
        if not ok:
            result["failed"].append(
                f"{item['kind']} {item['source_qid']}: public URL answered {status} {content_type!r}; "
                f"orphan object left at {d['key']} (check the bucket is public and accepts video/mp4)")
            continue
        try:
            post = SocialPost.objects.create(
                platform=SocialPost.PLATFORM_INSTAGRAM, status=SocialPost.STATUS_DRAFT,
                kind=item["kind"], source_game=item["source_game"], source_qid=item["source_qid"], batch=week,
                script=spec, caption=script_mod.build_caption(spec, week),
                hashtags=script_mod.build_hashtags(item["kind"]), link_url=script_mod.link_for(item["kind"]),
                video_url=url, storage_key=d["key"], video_sha256=d["sha"],
                duration_ms=int(round(info["duration"] * 1000)), suggested_time=d["when"],
            )
        except DbError as e:
            reason = str(e) if isinstance(e, IntegrityError) else e.__class__.__name__
            result["failed"].append(f"{item['kind']} {item['source_qid']}: row not created: {reason}")
            continue
        result["created"].append(post.id)
        _emit(stdout, f"DRAFT id={post.id} kind={item['kind']} {info['width']}x{info['height']} "
                      f"{info['duration']:.1f}s video/mp4 {status} key={d['key']}")
    return result
