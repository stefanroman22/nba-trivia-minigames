"""Fan Favorites helpers: seed loading + the automatic seed -> live transition.

The bundled seed (fan_favorites_seed.json) carries editorial answer counts.
Once a question has enough real correct guesses, its board is re-ranked from
those live counts automatically — no manual step. The live counts are the
anonymous roll-ups (CorrectAnswerStats, kept forever) plus the raw GuessLog
rows above the roll-up watermark, so the 30-day GuessLog clean-up (which
deletes only rows at or below the watermark) never shrinks a board. Only
answers on the question's board count; stored rows are left as they are.

A published board shows at most MAX_SHOWN answers, like Family Feud (owner,
2026-12-31): a question keeps its full list of right answers, and top_answers()
picks the ones on the board every time it is served or published. The right
answers left off travel along as ``also``: naming one costs the player nothing.
"""

import json
import os

from django.conf import settings

LIVE_STANDINGS_MIN_GUESSES = 500
MAX_SHOWN = 8  # hard limit of answers on a published board (owner, 2026-12-31)
AIM_SHOWN = 6  # a longer list is cut to this many...
KEEP_COUNT = 8  # ...but its 7th and 8th answer stay when at least this many of the 100 fans said them
# One-word answers players really typed (guess log, 2026-12-31) that no name rule covers. Each counts for
# its answer, unless another answer of the same question goes by that word.
TYPED_SHORT = {
    "Oklahoma City Thunder": ["oklahoma"], "Victor Wembanyama": ["victor"], "Cooper Flagg": ["cooper"],
    "Rudy Gobert": ["rudy"], "Hakeem Olajuwon": ["hakeem"], "Kobe Bryant": ["kobe"],
}
SEED_PATH = os.path.join(settings.BASE_DIR, "trivia", "data_static", "fan_favorites_seed.json")


def load_seed():
    """Return the bundled questions normalized to the serving shape
    ({qid, prompt, survey_date, answers}). Empty list if the file is missing."""
    if not os.path.exists(SEED_PATH):
        return []
    with open(SEED_PATH, encoding="utf-8") as f:
        data = json.load(f)
    raw = data.get("questions", data) if isinstance(data, dict) else data
    return [
        {
            "qid": q.get("qid") or q.get("id"),
            "prompt": q.get("prompt", ""),
            "survey_date": q.get("survey_date", ""),
            "category": q.get("category", "player"),
            # Self-healing: the board contract is rank 1 = most popular, so the
            # seed is always served in descending-count order regardless of how
            # it was authored.
            "answers": sorted(
                q.get("answers", []), key=lambda a: a.get("count", 0), reverse=True
            ),
        }
        for q in raw
        if (q.get("qid") or q.get("id")) and q.get("prompt")
    ]


def _with_typed_short(answers):
    taken = {w for a in answers for w in (a.get("aliases") or [])}
    out = []
    for a in answers:
        new = [w for w in TYPED_SHORT.get(a.get("answer"), []) if w not in taken]
        # Another answer with the same first or last word ("Kobe Brown") makes the word ambiguous.
        new = [w for w in new if not any(w in b["answer"].lower().split() for b in answers if b is not a)]
        out.append({**a, "aliases": [*(a.get("aliases") or []), *new]} if new else a)
    return out


def top_answers(answers, guesses=None):
    """(shown, also): the answers on the board and the right answers left off it.

    Up to MAX_SHOWN answers: the whole list is the board. A longer list keeps its AIM_SHOWN
    most popular answers, plus a 7th and 8th that at least KEEP_COUNT fans said. Popularity is
    the answer's count of 100 plus one for each real player who named it (``guesses``,
    {answer: n}). Counts are never changed: what is left off is what the other fans said."""
    answers = _with_typed_short(answers)
    if len(answers) <= MAX_SHOWN:
        return answers, []
    guesses = guesses or {}
    order = sorted(range(len(answers)), key=lambda i: (
        -(answers[i].get("count", 0) + guesses.get(answers[i].get("answer"), 0)), i))
    n = AIM_SHOWN
    while n < MAX_SHOWN and answers[order[n]].get("count", 0) >= KEEP_COUNT:
        n += 1
    keep = set(order[:n])
    return ([a for i, a in enumerate(answers) if i in keep],
            [{"answer": a["answer"], "aliases": list(a.get("aliases") or [])}
             for i, a in enumerate(answers) if i not in keep])


def published_board(row, guesses=None):
    """A board row as players get it: at most MAX_SHOWN answers, and ``also`` when some were left off."""
    shown, also = top_answers(row["answers"], guesses)
    out = {**row, "answers": shown}
    if also:
        out["also"] = also
    return out


def player_guesses():
    """{qid: {answer: n}} of the correct guesses of real players (admin accounts left out)."""
    from django.db.models import Count, Sum

    from trivia.models import CorrectAnswerStats, GuessLog, RollupWatermark
    from users.counted import COUNTED_ROWS

    last = RollupWatermark.objects.filter(name="guess_log").values_list("last_id", flat=True).first() or 0
    raw = GuessLog.objects.filter(COUNTED_ROWS, game="fan-favorites", correct=True, id__gt=last)
    folded = CorrectAnswerStats.objects.filter(game="fan-favorites")
    out = {}
    for rows in (raw.values_list("question_id", "answer").annotate(n=Count("id")).order_by(),
                 folded.values_list("question_id", "answer").annotate(n=Sum("count")).order_by()):
        for qid, answer, n in rows:
            board = out.setdefault(qid, {})
            board[answer] = board.get(answer, 0) + n
    return out


def live_standings(q):
    """The question's answers re-ranked from real correct guesses, or None when
    it has fewer than LIVE_STANDINGS_MIN_GUESSES samples. Only guesses that exactly
    match an answer on the question's board count (stored rows are left as they are).
    Read-only: returns new answer dicts and never touches ``q`` or the database."""
    on_board = {a.get("answer") for a in q.answers}
    counts = {k: n for k, n in _correct_counts(q.qid).items() if k in on_board}
    total = sum(counts.values())
    if total < LIVE_STANDINGS_MIN_GUESSES:
        return None
    # Correct guesses are logged with the canonical answer string, so a
    # straight value-count re-ranks the board; counts rescale to /100.
    # Any answer that was actually guessed keeps at least 1 (a revealed
    # slot must never read "0 fans said it").
    answers = sorted(
        (dict(a) for a in q.answers),
        key=lambda a: counts.get(a.get("answer"), 0), reverse=True,
    )
    for a in answers:
        n = counts.get(a.get("answer"), 0)
        a["count"] = max(1, round(100 * n / total)) if n else 0
    return answers


def _correct_counts(qid, tries=3):
    """{answer: n} of correct guesses for one question: the counts already folded into
    CorrectAnswerStats plus the raw GuessLog rows above the roll-up watermark (the pattern
    of trivia.games.who_would_win.tally). A roll-up batch commits its counts and the
    watermark together, but they are read here in separate queries, so the watermark is
    read again afterwards and the reads redone if a batch landed in between. If it keeps
    moving, a last read holds the watermark row lock (the one each roll-up batch takes),
    so no batch can commit during it."""
    from django.db import transaction
    from django.db.models import Count

    from trivia.models import CorrectAnswerStats, GuessLog, RollupWatermark

    marks = RollupWatermark.objects.filter(name="guess_log")

    def mark(qs):
        return qs.values_list("last_id", flat=True).first() or 0

    def read(last_id):
        counts = {}
        for answer, n in CorrectAnswerStats.objects.filter(
            game="fan-favorites", question_id=qid
        ).values_list("answer", "count"):
            counts[answer] = counts.get(answer, 0) + n
        raw = (
            GuessLog.objects.filter(game="fan-favorites", question_id=qid, correct=True, id__gt=last_id)
            .values("answer")
            .annotate(n=Count("id"))
        )
        for row in raw:
            counts[row["answer"]] = counts.get(row["answer"], 0) + row["n"]
        return counts

    for _ in range(tries):
        last_id = mark(marks)
        counts = read(last_id)
        if mark(marks) == last_id:
            return counts
    with transaction.atomic():
        return read(mark(marks.select_for_update()))


def refresh_live_standings():
    """Re-rank each question's answers from real correct guesses once it has
    >= LIVE_STANDINGS_MIN_GUESSES samples. Returns how many questions updated."""
    from trivia.models import FanFavoritesQuestion

    updated = 0
    for q in FanFavoritesQuestion.objects.filter(live=True):
        answers = live_standings(q)
        if answers is None:
            continue
        q.answers = answers
        q.save(update_fields=["answers"])
        updated += 1
    return updated
