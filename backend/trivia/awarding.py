"""Everything between a finished game's score and the points that land on the account.

`award()` is the ONLY writer of points, rank, active days and the streak (AUTH-6). Per-game ceilings,
the first-game-of-the-day bonus and the streak live here so `log_session` (solo,
the signed-in browser) and `multiplayer_result` (online, the relay) can't drift apart. Day boundaries
are Europe/Paris, like the daily Wordle. Design: docs/superpowers/specs/2026-10-16-progression-design.md.
"""
import datetime

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from trivia.models import GameSession
from trivia.wordle_daily import CET, DAILY_GAMES, cet_today
from users import leaderboard, ranks

# The highest honest score of each game (src/utils/GameUtils.tsx maxPoints): a forged submission is
# clamped to it. Hidden games keep their renderer's maximum. The numbers of the visible games are written here by
# `npm run points:sync` from src/utils/gameScoring.ts.
GAME_MAX_POINTS = {
    "series-winner": 200, "name-logo": 50, "guess-mvps": 100, "starting-five": 300,
    "wordle": 500, "fan-favorites": 200, "career-path": 200, "who-are-ya": 250,
    "tictactoe": 400, "contexto": 350, "who-would-win": 100,
    "heatmap": 300, "connections": 200, "nba-grid": 270, "bingo": 200, "pack-five": 220, "superdraft": 100,
}
# Online rounds that pay less than the solo game: online Wordle has no daily lock, so no daily jackpot, and a
# Tic-Tac-Toe duel pays the relay's fixed win.
MATCH_MAX_POINTS = {"wordle": 200, "tictactoe": 300}
# A game id in neither table (new or unknown).
DEFAULT_MAX_POINTS = 300

FIRST_GAME_BONUS = 100
# Every game point counts in full (owner decision 2026-10-20: no daily soft cap). Streak milestones are the
# reward for coming back: paid automatically, on the day the streak reaches the milestone. Close together at the
# start, where most streaks end, and growing up to a year (owner, 2026-12-30).
STREAK_MILESTONES = {
    3: 100, 5: 150, 10: 300, 15: 500, 30: 1_000, 45: 1_500, 60: 2_000, 90: 3_000, 100: 4_000, 120: 5_000,
    200: 10_000, 300: 15_000, 365: 25_000,
}
# A held freeze covers one missed day; refilled whenever the streak reaches a multiple of FREEZE_EVERY_DAYS.
MAX_FREEZES = 1
FREEZE_EVERY_DAYS = 7

# Online rounds credited per account in any rolling hour (S-01). Solo play is bounded by the score-submit
# throttle (60/hour, backend/throttles.py); online rounds had no bound at all, so two accounts paired with each
# other could farm the board through the relay. 60 matches the solo bound: an honest online round costs at
# least about a minute end to end (matchmaking, the 2.6 s intro, a whole game, waiting for the opponent, the
# play-again handshake the opponent must accept), so a real player does not reach 60 credited rounds in an hour.
# Rounds past the bound are still recorded (GameSession, awarded=0); they only stop paying until the hour rolls.
MATCH_CREDITS_PER_HOUR = 60
MATCH_CREDIT_WINDOW = datetime.timedelta(hours=1)
# How long after Paris midnight a solo daily play (Wordle, Contexto) may still be credited to the day it was
# claimed for (the `day` the daily-play endpoint returned): a puzzle started before midnight and finished after
# it counts for the day it was dealt, not the next one (C-02).
DAILY_CLAIM_GRACE = datetime.timedelta(hours=2)

ACTIVITY_FIELDS = ["points", "rank", "active_days", "last_active_day", "streak_days", "streak_best", "streak_freezes"]


def cap_for(game, mode):
    if mode == "match" and game in MATCH_MAX_POINTS:
        return MATCH_MAX_POINTS[game]
    return GAME_MAX_POINTS.get(game, DEFAULT_MAX_POINTS)


def clamp_score(game, mode, raw):
    try:
        score = int(raw)
    except (TypeError, ValueError):
        return 0
    return min(max(0, score), cap_for(game, mode))


def day_start_utc(day):
    """Paris civil midnight of `day`, as a UTC datetime (what finished_at is compared against)."""
    return datetime.datetime.combine(day, datetime.time.min, tzinfo=CET).astimezone(datetime.timezone.utc)


def week_start_utc(day):
    """Monday 00:00 Paris of the week containing `day`, in UTC (the weekly board's window)."""
    return day_start_utc(day - datetime.timedelta(days=day.weekday()))


def streak_alive(user, today):
    """True while a scoring game today would extend the streak: last active today or yesterday, or two
    days ago with a freeze held to cover the missed day."""
    last = user.last_active_day
    if last is None:
        return False
    gap = (today - last).days
    return 0 <= gap <= 1 or (gap == 2 and user.streak_freezes > 0)


def next_milestone(days):
    """The next streak bonus after `days` in a row, {"days", "bonus"}, or None past the last one."""
    upcoming = next((d for d in STREAK_MILESTONES if d > days), None)
    return {"days": upcoming, "bonus": STREAK_MILESTONES[upcoming]} if upcoming else None


def _touch_activity(user, today):
    """Count `today` once, move the streak. Returns the streak milestone bonus (0 when none). A day before the
    last active one (a daily play credited to its claimed day after a later day was already counted) changes
    nothing: the streak never moves backwards."""
    if user.last_active_day is not None and user.last_active_day >= today:
        return 0
    if streak_alive(user, today):
        if user.last_active_day == today - datetime.timedelta(days=2):
            user.streak_freezes -= 1  # the freeze covers yesterday
        user.streak_days += 1
    else:
        user.streak_days = 1
    user.active_days += 1
    user.last_active_day = today
    user.streak_best = max(user.streak_best, user.streak_days)
    if user.streak_days % FREEZE_EVERY_DAYS == 0:
        user.streak_freezes = min(MAX_FREEZES, user.streak_freezes + 1)
    return STREAK_MILESTONES.get(user.streak_days, 0)


def _promoted(before, after):
    """A move up the ladder. An old-ladder rank the previous backend wrote (same database) can recalculate
    lower; that is no rank-up. A name off the ladder counts as the bottom."""
    names = ranks.RANK_NAMES
    return (names.index(after) if after in names else 0) > (names.index(before) if before in names else 0)


def is_daily_play(game, mode):
    """A solo play of a once-a-day puzzle (trivia.wordle_daily.DAILY_GAMES)."""
    return game in DAILY_GAMES and mode == "single"


DIFFICULTIES = ("easy", "medium", "hard")


def normalise_difficulty(raw):
    """The level a client says a game was played on: easy, medium or hard (any case, padded), else "".
    A missing or bad value (None, a number, a list, "extreme") is stored as "" and never an error, so a bad
    client cannot break score logging."""
    if not isinstance(raw, str):
        return ""
    level = raw.strip().lower()
    return level if level in DIFFICULTIES else ""


def claimed_play_day(raw, today=None):
    """The Paris day a solo daily play is credited to, from the `day` the client got back from daily-play.

    `today`, or yesterday while it is less than DAILY_CLAIM_GRACE past Paris midnight (a puzzle started before
    midnight and finished after it). Anything else (missing, malformed, older, in the future, yesterday after the
    grace) is today: a claimed day can move a play back at most one day and never scores one day twice
    (`_repeat_blocked` checks the claimed day)."""
    today = today or cet_today()
    try:
        day = datetime.date.fromisoformat(str(raw)) if raw else None
    except ValueError:
        day = None
    yesterday = today - datetime.timedelta(days=1)
    if day == yesterday and timezone.now() < day_start_utc(today) + DAILY_CLAIM_GRACE:
        return yesterday
    return today


def _sessions_of_day(user, day):
    """The account's plays credited to the Paris `day`: stamped with it (solo daily plays, by their claimed day),
    or without play_day (every other play, and daily rows written before play_day existed) finished on it."""
    unstamped = Q(play_day__isnull=True, finished_at__gte=day_start_utc(day),
                  finished_at__lt=day_start_utc(day + datetime.timedelta(days=1)))
    return GameSession.objects.filter(user=user).filter(Q(play_day=day) | unstamped)


def _repeat_blocked(user, game, mode, day):
    """Solo Wordle and Contexto are once a day (trivia.wordle_daily): only the first scoring play credited to
    `day` (its claimed day) counts. Repeated claims were the easiest route onto the weekly board. Rows written
    before play_day existed (or by the previous backend while both are live) count for the Paris day they
    finished on."""
    if not is_daily_play(game, mode):
        return False
    return _sessions_of_day(user, day).filter(game=game, mode="single", score__gt=0).exists()


def _match_capped(user, mode):
    """True once the account has MATCH_CREDITS_PER_HOUR paying online rounds in the last hour."""
    if mode != "match":
        return False
    since = timezone.now() - MATCH_CREDIT_WINDOW
    paid = GameSession.objects.filter(user=user, mode="match", awarded__gt=0, finished_at__gte=since)
    return paid.count() >= MATCH_CREDITS_PER_HOUR


def award(user, game, mode, score, duration_ms, play_day=None, difficulty=""):
    """Log the play and credit the account. `score` is already clamped (clamp_score). Returns the receipt
    the client applies: awarded, base, first_game_bonus, streak_bonus, points, rank, rank_up, progress, streak.

    `play_day` (solo daily games only, already validated by `claimed_play_day`) is the Paris day the play was
    claimed for; the once-a-day rule, the first-game bonus and the streak follow it, like the session log.
    `difficulty` (already normalised by `normalise_difficulty`) is only recorded on the row; points do not use it.
    An online round past MATCH_CREDITS_PER_HOUR is logged and awards nothing."""
    today = cet_today()
    daily_day = (play_day or today) if is_daily_play(game, mode) else None
    activity_day = daily_day or today  # the claimed day of a solo daily play, today for everything else
    with transaction.atomic():
        user = type(user).objects.select_for_update().get(pk=user.pk)
        rank_before = user.rank
        todays = _sessions_of_day(user, activity_day).filter(mode__in=("single", "match"))
        scoring = score > 0 and not _repeat_blocked(user, game, mode, daily_day) and not _match_capped(user, mode)
        base = score if scoring else 0
        # "First scoring game" = the first one that paid: a round logged with its score but nothing awarded
        # (a repeat daily play, an online round past the hourly bound) must not use up the day's bonus.
        first_bonus = FIRST_GAME_BONUS if scoring and not todays.filter(awarded__gt=0).exists() else 0
        streak_bonus = _touch_activity(user, activity_day) if scoring else 0
        awarded = base + first_bonus + streak_bonus
        GameSession.objects.create(
            user=user, game=game, mode=mode, score=score, duration_ms=duration_ms, awarded=awarded,
            play_day=daily_day, difficulty=difficulty,
        )
        user.points += awarded
        user.update_rank()
        user.save(update_fields=ACTIVITY_FIELDS)
    leaderboard.record_score(user)
    return {
        "awarded": awarded,
        "base": base,
        "first_game_bonus": first_bonus,
        "streak_bonus": streak_bonus,
        "points": user.points,
        "rank": user.rank,
        "rank_up": {"from": rank_before, "to": user.rank} if _promoted(rank_before, user.rank) else None,
        "progress": ranks.progress(user.points, user.active_days),
        "streak": {
            "days": user.streak_days, "best": user.streak_best, "freezes": user.streak_freezes,
            "next": next_milestone(user.streak_days),
        },
    }
