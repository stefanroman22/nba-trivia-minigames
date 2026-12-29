"""Make one week of short videos from the site's own quiz data.

    python3 scripts/marketing/social/make.py --week 2027-W01 --count 4 --out DIR --ledger FILE

Writes one MP4 (1080x1920) and one cover JPEG per video, and `videos.json` with the caption, hashtags, answer and
posting time of each. `--ledger` is a JSON list of the quiz items already used; the new ones are added to it, so an
item is never made twice. Nothing is posted. Needs Pillow, numpy and ffmpeg. No model call, no network, no player
photo and no NBA logo.
"""
import argparse
import datetime
import json
import random
import re
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))

import render  # noqa: E402
import script as script_mod  # noqa: E402
import theme  # noqa: E402

DATA = theme.REPO / "backend" / "trivia" / "data"
# The order the week is filled in: guessing a player from the teams is the most open question, so it leads.
ROTATION = ("career", "mvp", "career", "series-winner")
# US midday is evening in Europe. A starting guess, to be replaced by the accounts' own numbers.
SLOTS = (("tue", 1), ("wed", 2), ("thu", 3), ("fri", 4), ("sun", 6))
SLOT_HOUR, SLOT_TZ = 12, "America/New_York"
FIRST_SEASON = "1985-86"         # older questions are a coin flip for most viewers
BIG_ROUNDS = ("Conference Finals", "NBA Finals")
LAST_CAREER_YEAR = 2024          # a player who stopped later may still sign with a team


def _read(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def load_rows():
    """{kind: [(qid, row)]} of every item that can make a fair question."""
    career = [
        p for p in _read("players-index.json")
        if not p["is_active"] and p["fame_tier"] <= 3 and 3 <= len(p["teams"]) <= 5 and p["teams"][-1]["end_year"] <= LAST_CAREER_YEAR
    ]
    series = [
        r for r in _read("playoff.json")
        if r["season"] >= FIRST_SEASON and r["round"] in BIG_ROUNDS and r["winner"] in (r["team_a"], r["team_b"]) and r["team_a_wins"] != r["team_b_wins"]
    ]
    return {
        "career": [(str(p["person_id"]), p) for p in career],
        "mvp": [(r["season"], r) for r in _read("mvps.json") if r["season"] >= FIRST_SEASON],
        "series-winner": [(r["match_id"], r) for r in series],
    }


def pick(rows, count, used, seed):
    queues = {}
    for kind, items in rows.items():
        free = sorted((i for i in items if f"{kind}:{i[0]}" not in used), key=lambda i: i[0])
        random.Random(f"{seed}:{kind}").shuffle(free)
        queues[kind] = free
    picked, answers = [], set()
    for n in range(count):
        kind = ROTATION[n % len(ROTATION)]
        while queues[kind]:
            qid, row = queues[kind].pop(0)
            answer = row.get("full_name") or row.get("mvp") or qid
            if answer not in answers:  # a player is the answer at most once a week
                answers.add(answer)
                picked.append({"kind": kind, "source_game": kind, "source_qid": qid, "row": row})
                break
        else:
            raise SystemExit(f"no unused {kind} item left")
    return picked


def slot(week, n):
    year, number = re.fullmatch(r"(\d{4})-W(\d{2})", week).groups()
    day = datetime.date.fromisocalendar(int(year), int(number), SLOTS[n][1] + 1)
    return datetime.datetime(day.year, day.month, day.day, SLOT_HOUR, tzinfo=ZoneInfo(SLOT_TZ))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", required=True, help="ISO week the videos are for, e.g. 2027-W01")
    ap.add_argument("--count", type=int, default=4, choices=range(1, len(SLOTS) + 1))
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--ledger", required=True, type=Path)
    args = ap.parse_args()

    ledger = json.loads(args.ledger.read_text()) if args.ledger.exists() else []
    rows = load_rows()
    items = pick(rows, args.count, {e["item"] for e in ledger}, args.week)
    args.out.mkdir(parents=True, exist_ok=True)
    videos = []
    for n, item in enumerate(items):
        script = script_mod.build_script(item, [r for _, r in rows[item["kind"]]], args.week)
        name = f"{n + 1}-{item['kind']}"
        path = args.out / f"{name}.mp4"
        render.render_video(script, path)
        info = render.probe(path)
        assert (info["width"], info["height"], info["vcodec"], info["has_audio"]) == (1080, 1920, "h264", True), info
        render.render_frame(script, 0).save(args.out / f"{name}-cover.jpg", quality=92)
        answer = script["reveal_line"] if item["kind"] == "career" else script["options"][script["answer_index"]]["label"]
        videos.append({
            "file": path.name, "kind": item["kind"], "item": f"{item['kind']}:{item['source_qid']}",
            "question": script["question"], "options": [o["label"] for o in script["options"]], "answer": answer,
            "caption": script_mod.build_caption(script, args.week), "hashtags": script_mod.build_hashtags(item["kind"]),
            "post_at": slot(args.week, n).isoformat(), "seconds": info["duration"],
        })
        print(f"{path.name}: {script['question']} -> {answer} ({info['duration']} s, {path.stat().st_size // 1024} KB)")
    (args.out / "videos.json").write_text(json.dumps(videos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    ledger += [{"item": v["item"], "week": args.week} for v in videos]
    args.ledger.write_text(json.dumps(ledger, indent=2) + "\n")


if __name__ == "__main__":
    main()
