"""How each post does against our own normal, and how the running test stands.

Posts are compared at the same age, on the same platform, with the middle value of our own posts before it: with few
posts an average follows one lucky video. The limits below come from a simulation with views that differ ten times
from post to post (docs/marketing/social/POSTING_GUIDE.md, How we learn).
"""
from statistics import median
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/New_York")
EARLY, WEEK = (2, 4), (7, 10)  # days after posting; the first numbers inside count
BEFORE, ENOUGH = 10, 5  # posts a normal is made of, and the fewest that make one
PER_SIDE = 10  # posts of A and of B before the test says anything
CLEAR, LEANING = 2, 1.5


def _views_at(variant, ages):
    """Views at the first look within these days after posting, or None."""
    start = variant.posted_at.astimezone(TZ).date()
    for m in variant.metrics.all():  # in order of day
        if ages[0] <= (m.day - start).days <= ages[1] and "views" not in m.missing:
            return m.views
    return None


def _verdict(a, b):
    """What the test may say, once both sides have enough posts. `better` is None when no difference is seen."""
    if min(len(a), len(b)) < PER_SIDE:
        return {"state": "running", "better": None}
    low, high = sorted((median(a), median(b)))
    times = high / low if low else (CLEAR if high else 1)
    state = "probably" if times >= CLEAR else "leaning" if times >= LEANING else "same"
    return {"state": state, "better": None if state == "same" else "A" if median(a) > median(b) else "B"}


def compare(variants):
    """{"rows": one per post that is online, newest first, "test": one per platform with a post in the test}."""
    rows, sides, earlier = [], {}, {}
    for v in sorted(variants, key=lambda v: (v.posted_at, v.pk)):
        early, week = _views_at(v, EARLY), _views_at(v, WEEK)
        before = earlier.setdefault(v.platform, [])
        normal = median(before[-BEFORE:]) if len(before) >= ENOUGH else None
        rows.append({"variant_id": v.pk, "version": v.post.version, "early": early, "week": week, "normal": normal,
                     "times": round(week / normal, 1) if week is not None and normal else None, "by_hand": v.by_hand})
        if week is not None:
            before.append(week)
        if v.post.version:
            side = sides.setdefault(v.platform, {"A": [], "B": []})[v.post.version]
            if week is not None:
                side.append(week)
    test = [{"platform": p, **{s: {"posts": len(got[s]), "views": median(got[s]) if got[s] else None} for s in "AB"},
             **_verdict(got["A"], got["B"])} for p, got in sides.items()]
    return {"rows": rows[::-1], "test": test, "per_side": PER_SIDE, "enough": ENOUGH}
