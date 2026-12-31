"""Daily word-of-the-day logic for single-player Wordle, and the once-per-day
play gate every daily solo game shares (Wordle, Contexto).

The words (`candidate_words`) are the well-known players in data_static/wordle_names.json,
for the daily word and for `get_wordle` in views.py, which deals online rounds a random
one. The rest of this module is only for the single-player "one play per day" puzzles.

The day boundary is Europe/Paris (CET/CEST) civil midnight, not a fixed UTC
offset, so the flip stays at real local midnight across the DST change.
"""
import datetime
import json
import os
import random
from functools import lru_cache
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Q

from trivia.models import WordleDailyWord, WordlePlay

CET = ZoneInfo("Europe/Paris")

# A word can come back once it was last used more than this many days ago.
NO_REPEAT_DAYS = 90

# Every word was used inside NO_REPEAT_DAYS (a short list): pick among this many of the
# words used longest ago, so a repeat is never a recent one.
OLDEST_POOL = 10

# The answers: `word`, the player it stands for (`name`, `person_id`) and `clue`, their main team
# and years there. Several players share a surname; name and clue are about this one.
NAMES_PATH = os.path.join(settings.BASE_DIR, "trivia", "data_static", "wordle_names.json")

# Lengths dealt. The board draws as many boxes as the word has letters.
WORD_LENGTHS = (5, 6)

# The clue is given after this many wrong guesses; the player's name only once the game is over.
CLUE_AFTER_MISSES = 3
MAX_GUESSES = 5  # src/utils/gameScoring.ts WORDLE_MAX_GUESSES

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


@lru_cache(maxsize=1)
def _names() -> dict[str, dict]:
    with open(NAMES_PATH, encoding="utf-8") as f:
        return {row["word"]: row for row in json.load(f)}


def candidate_words() -> list[str]:
    """Every word the daily and the online game can deal, upper case."""
    return sorted(w for w in _names() if len(w) in WORD_LENGTHS)


def clue_for(word: str, guesses: list[str]) -> dict:
    """What a player who made `guesses` at `word` may know about it: {} at first, `clue` after
    CLUE_AFTER_MISSES wrong ones, `name` and `person_id` (his photo) once solved or out of guesses."""
    row = _names().get(word)
    if row is None:  # a word stored before this list existed
        return {}
    known = {}
    if sum(g != word for g in guesses) >= CLUE_AFTER_MISSES:
        known["clue"] = row["clue"]
    if word in guesses or len(guesses) >= MAX_GUESSES:
        known["name"] = row["name"]
        known["person_id"] = row["person_id"]
    return known


def _pick_word() -> str:
    pool = candidate_words()
    if not pool:
        raise ValueError("no wordle words available")
    last_used = {
        word.upper(): date
        for date, word in WordleDailyWord.objects.order_by("date").values_list("date", "word")
    }
    cutoff = cet_today() - datetime.timedelta(days=NO_REPEAT_DAYS)
    allowed = [w for w in pool if w not in last_used or last_used[w] < cutoff]
    if not allowed:
        allowed = sorted(pool, key=last_used.get)[:OLDEST_POOL]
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
