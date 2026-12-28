"""Daily word-of-the-day logic for single-player Wordle, and the once-per-day
play gate every daily solo game shares (Wordle, Contexto).

Multiplayer keeps using `get_wordle` in views.py unchanged — a fresh random
word per round, same as every other game's round. This module is only for the
single-player "one play per day" puzzles.

The day boundary is Europe/Paris (CET/CEST) civil midnight, not a fixed UTC
offset, so the flip stays at real local midnight across the DST change.
"""
import datetime
import random
from zoneinfo import ZoneInfo

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.db.models.functions import Length

from trivia.data_pipeline.live_pool import load_dataset
from trivia.models import Player, WordleDailyWord, WordlePlay
from trivia.questions import fame
from trivia.utils.text_utils import wordle_word

CET = ZoneInfo("Europe/Paris")

# A repick is skipped once a word has been used within this many days.
NO_REPEAT_DAYS = 180

# Only surnames of players a fan can know are words (owner, 2026-12-22): fame band 3 or better.
WORD_FAME_BAND = fame.DEEP

# With every word used inside NO_REPEAT_DAYS (about 128 words pass the fame gate), pick
# among this many of the words used longest ago, so a repeat is always months apart.
OLDEST_POOL = 15

# The solo games played once per Paris day (one WordlePlay row per identity, game and day).
DAILY_GAMES = ("wordle", "contexto")


def cet_today() -> datetime.date:
    return datetime.datetime.now(tz=CET).date()


def next_reset_utc(day: datetime.date) -> datetime.datetime:
    """The instant the *next* day's word becomes active, as a UTC datetime."""
    midnight_cet = datetime.datetime.combine(
        day + datetime.timedelta(days=1), datetime.time.min, tzinfo=CET
    )
    return midnight_cet.astimezone(datetime.timezone.utc)


def candidate_words() -> list[str]:
    """Every distinct clean 5-letter surname of a player at WORD_FAME_BAND or better.

    Fame comes from the curated dataset, matched by person_id. When the dataset is
    unreadable every surname stays a candidate: an obscure word beats no game.
    """
    known = {r["person_id"] for r in load_dataset() if fame.at_least(r, WORD_FAME_BAND)}
    words = {}
    for person_id, last_name in (
        Player.objects.annotate(ln=Length("last_name")).filter(ln=5)
        .order_by("person_id").values_list("person_id", "last_name")
    ):
        w = wordle_word(last_name)
        if w and (not known or person_id in known):
            words.setdefault(w.upper(), w)
    return sorted(words.values())


def _pick_word() -> str:
    pool = candidate_words()
    if not pool:
        raise ValueError("no wordle words available")
    last_used = {}
    for date, word in WordleDailyWord.objects.order_by("date").values_list("date", "word"):
        last_used[word.upper()] = date
    cutoff = cet_today() - datetime.timedelta(days=NO_REPEAT_DAYS)
    allowed = [w for w in pool if w.upper() not in last_used or last_used[w.upper()] < cutoff]
    if not allowed:
        allowed = sorted(pool, key=lambda w: last_used[w.upper()])[:OLDEST_POOL]
    return random.choice(allowed)


def get_or_create_daily_word(day: datetime.date) -> WordleDailyWord:
    """The word for `day`, picking and storing it on first request for that day.

    Idempotent per day (WordleDailyWord.date is unique) — whichever request
    (the cron job or the first player of the day) gets there first wins, and
    every later call just returns that same row.
    """
    try:
        return WordleDailyWord.objects.get(date=day)
    except WordleDailyWord.DoesNotExist:
        pass
    try:
        with transaction.atomic():
            return WordleDailyWord.objects.create(date=day, word=_pick_word())
    except IntegrityError:
        # Lost a race to another concurrent request — their row is the word of record.
        return WordleDailyWord.objects.get(date=day)


def resolve_device_id(request) -> str:
    raw = request.data.get("device_id") if request.method == "POST" else request.query_params.get("device_id")
    return str(raw or "")[:64]


def has_played_today(user, device_id: str, day: datetime.date, game: str = "wordle") -> bool:
    if user is not None and user.is_authenticated:
        identity = Q(user=user)
        if device_id:
            identity |= Q(device_id=device_id)
    elif device_id:
        identity = Q(device_id=device_id)
    else:
        # No account and no device id offered — nothing to gate on; treat as unplayed.
        return False
    return WordlePlay.objects.filter(identity, game=game, play_date=day).exists()


def record_play(user, device_id: str, day: datetime.date, game: str = "wordle") -> None:
    try:
        with transaction.atomic():
            WordlePlay.objects.create(
                user=user if (user is not None and user.is_authenticated) else None,
                device_id=device_id or None,
                game=game,
                play_date=day,
            )
    except IntegrityError:
        # Two near-simultaneous requests from the same identity — the other
        # one recorded it first, which is exactly the outcome we want.
        pass


def prune_stale_plays(current_day: datetime.date) -> int:
    """Delete every play row (every daily game) that isn't today's — keeps the
    table bounded to the current day's player count instead of accumulating forever."""
    deleted, _ = WordlePlay.objects.exclude(play_date=current_day).delete()
    return deleted
