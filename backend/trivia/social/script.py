"""The script, caption, hashtags and link of one draft: fixed code templates, no model call.

Every on-screen string is a field of a data row or a fixed template sentence, so a fact cannot be
invented. Options are other rows of the same data. The caption never contains the answer. No logo
URL appears anywhere (sources.py drops those fields), only `link_url` is a URL.
"""
import random

from . import theme

SHARE_ORIGIN = "https://swishquest.com"
# Quiz kind -> the game's route under SHARE_ORIGIN (`urlPath` in src/utils/GameUtils.tsx).
GAME_ROUTES = {"mvp": "guess-mvps", "series-winner": "series-winner"}
TITLES = {"mvp": "Guess the MVP", "series-winner": "Guess the Series Winner"}
CTA = "Play at swishquest.com"
CAPTION_LIMIT = 2200  # Instagram's caption cap

# Scene timeline in seconds (14 s in all; the card allows up to 30). It opens on the question: frame 0 is the likely cover.
SCENES = [
    {"name": "question", "start": 0.0, "end": 3.0},
    {"name": "countdown", "start": 3.0, "end": 8.0},
    {"name": "reveal", "start": 8.0, "end": 11.0},
    {"name": "cta", "start": 11.0, "end": 14.0},
]

HASHTAGS = {
    "mvp": ["#NBA", "#basketball", "#NBATrivia", "#NBAQuiz", "#hoops", "#MVP", "#basketballquiz", "#SwishQuest"],
    "series-winner": ["#NBA", "#basketball", "#NBATrivia", "#NBAPlayoffs", "#hoops", "#NBAHistory", "#basketballquiz", "#SwishQuest"],
}

# Three hooks per kind; {season} and {round} are row fields, never the answer.
HOOKS = {
    "mvp": [
        "Can you name the {season} NBA MVP? Four names, five seconds.",
        "{season}: who took home the MVP? Pick before the countdown ends.",
        "NBA history check: the {season} MVP. Do you know who it was?",
    ],
    "series-winner": [
        "{season} {round}: two teams, one advanced. Do you know who?",
        "NBA playoff history: who won this {season} {round} series? Pick before the countdown ends.",
        "Think you know your playoff history? {season} {round}, who moved on?",
    ],
}


def link_for(kind):
    return f"{SHARE_ORIGIN}/{GAME_ROUTES[kind]}?s=ig"


def build_hashtags(kind):
    return list(HASHTAGS[kind])


def _mvp_script(row, all_rows, rng):
    ordered = sorted(all_rows, key=lambda r: r["season"])
    idx = next(i for i, r in enumerate(ordered) if r["season"] == row["season"])
    # Nearest seasons first (earlier season first on a tie) with a different MVP from the answer and each other.
    by_distance = sorted(range(len(ordered)), key=lambda i: (abs(i - idx), i))
    names = {row["mvp"]}
    distractors = []
    for i in by_distance:
        name = ordered[i]["mvp"]
        if name in names:
            continue
        names.add(name)
        distractors.append(name)
        if len(distractors) == 3:
            break
    if len(distractors) < 3:
        raise ValueError(f"not enough distinct MVPs to build options for {row['season']}")
    labels = [row["mvp"], *distractors]
    rng.shuffle(labels)
    return {
        "question": f"Who was the {row['season']} MVP?",
        "options": [{"label": name, "abbr": None} for name in labels],
        "answer_index": labels.index(row["mvp"]),
        "reveal_line": row["team"],  # the green card already names the player: show only the added fact
    }


def _series_script(row, rng):
    winner = row["winner"]
    sides = [
        {"label": row["team_a"], "abbr": theme.abbr_for(row["team_a"], row.get("team_a_abbreviation")), "wins": row["team_a_wins"]},
        {"label": row["team_b"], "abbr": theme.abbr_for(row["team_b"], row.get("team_b_abbreviation")), "wins": row["team_b_wins"]},
    ]
    rng.shuffle(sides)
    answer_index = next(i for i, s in enumerate(sides) if s["label"] == winner)
    won, lost = sides[answer_index]["wins"], sides[1 - answer_index]["wins"]
    return {
        "question": f"{row['season']} {row['round']}: who won the series?",
        "options": [{"label": s["label"], "abbr": s["abbr"]} for s in sides],
        "answer_index": answer_index,
        "reveal_line": f"Won {won}-{lost}",  # the green card already names the team: show only the added fact
    }


def build_script(item, all_rows, seed):
    """The renderer's spec for one picked item (see sources.pick_items); `all_rows` are the rows of its kind."""
    kind, row = item["kind"], item["row"]
    rng = random.Random(f"{seed}:{item['source_qid']}")
    body = _mvp_script(row, all_rows, rng) if kind == "mvp" else _series_script(row, rng)
    return {
        "kind": kind,
        "title": TITLES[kind],
        **body,
        "cta": CTA,
        "scenes": [dict(s) for s in SCENES],
        "source": {"game": item["source_game"], "qid": item["source_qid"]},
        # Not drawn: the season also tells the badges which club a shared code is; both feed the caption.
        "context": {"season": row["season"], "round": row.get("round", "")},
    }


def build_caption(script, seed):
    """Hook, a line that the answer comes at the end, the tagged link. Never the answer."""
    rng = random.Random(f"{seed}:{script['source']['qid']}:caption")
    hook = rng.choice(HOOKS[script["kind"]]).format(**script["context"])
    caption = f"{hook}\n\nThe answer comes at the end of the video.\n\nPlay it on Swish Quest: {link_for(script['kind'])}"
    return caption[:CAPTION_LIMIT]
