from collections import Counter

from trivia.data_pipeline.live_pool import load_dataset
from trivia.data_pipeline.starting_five import listed_positions, position_problems
from trivia.utils.fan_favorites import MAX_SHOWN


def validate_pool(key, data):
    """Return a list of human-readable problems for a pool. Empty list means valid."""
    if not isinstance(data, list):
        return [f"{key}: expected a list, got {type(data).__name__}"]
    problems = []
    if len(data) == 0:
        problems.append(f"{key}: empty pool")
    if key == "starting-five":
        for i, g in enumerate(data):
            if not isinstance(g, dict) or "game_id" not in g or "starting_5" not in g:
                problems.append(f"{key}[{i}]: missing game_id/starting_5")
                break
        else:
            wrong = position_problems(data, listed_positions(load_dataset()))
            if wrong:
                problems.append(f"{key}: {len(wrong)} lineups with wrong positions, first: {'; '.join(wrong[:3])}")
    if key == "playoff":
        for i, s in enumerate(data):
            if not isinstance(s, dict) or "season" not in s or "winner" not in s:
                problems.append(f"{key}[{i}]: missing season/winner")
                break
        # Nobody loses two series in one postseason: such rows are the 1953-54 round robin.
        lost = [(s.get("season"), s.get("team_b") if s.get("winner") == s.get("team_a") else s.get("team_a"))
                if isinstance(s, dict) and s.get("team_a") else None for s in data]
        losses = Counter(k for k in lost if k)
        rows = [s.get("match_id") for s, k in zip(data, lost) if k and losses[k] > 1]
        if rows:
            problems.append(f"{key}: {len(rows)} round-robin rows are not series: {', '.join(map(str, rows))}")
    if key == "fan-favorites":
        for i, q in enumerate(data):
            if not isinstance(q, dict) or not q.get("qid") or not q.get("prompt"):
                problems.append(f"{key}[{i}]: missing qid/prompt")
                break
            if not isinstance(q.get("answers"), list) or len(q["answers"]) < 6:
                problems.append(f"{key}[{i}]: needs >= 6 answers")
                break
            if len(q["answers"]) > MAX_SHOWN:
                problems.append(f"{key}[{i}]: {len(q['answers'])} answers, a board shows at most {MAX_SHOWN}")
                break
            counts = [a.get("count", 0) for a in q["answers"]]
            if counts != sorted(counts, reverse=True):
                problems.append(f"{key}[{i}]: answers not in descending count order")
                break
    # Per-game validators from the modular games package (lazy import so this
    # module stays usable outside a fully-wired Django app).
    try:
        from trivia.games import VALIDATORS
    except Exception:
        VALIDATORS = {}
    extra = VALIDATORS.get(key)
    if extra:
        problems.extend(extra(data))
    return problems
