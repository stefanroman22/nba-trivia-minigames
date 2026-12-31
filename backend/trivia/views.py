import csv
import logging
import os
import json
import random
from contextlib import nullcontext
from django.conf import settings
from django.db import transaction
from django.http import JsonResponse
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from django.contrib.auth import get_user_model

from trivia.models import (
    FanFavoritesQuestion,
    Feedback,
    GameSession,
    GuessLog,
    Mvp,
    PlayoffSeries,
    QuestionReport,
    SeenQuestion,
    StartingFiveGame,
    Team,
)
from backend.relay_key import is_relay
from backend.throttles import (
    FeedbackRateThrottle,
    GuessLogRateThrottle,
    ReportRateThrottle,
    ScoreSubmitRateThrottle,
    SeenRateThrottle,
    WhoWouldWinGuestVoteRateThrottle,
    WordlePlayRateThrottle,
    ContextoPlayRateThrottle,
)
from trivia.data_pipeline.live_pool import load_dataset as load_curated_dataset
from trivia.data_pipeline.starting_five import (
    canonical_lineup_names,
    is_playable_lineup,
    playable_lineups,
)
from trivia.utils.fan_favorites import load_seed as load_fan_favorites_seed, published_board
from trivia.utils.logo_utils import logo
from trivia.games import HIDDEN_GAMES
from trivia import wordle_daily
from trivia import awarding

logger = logging.getLogger(__name__)

# Games read from the central Supabase store (populated by sync_nba_data). Where a bundled
# file exists (playoff JSON, starting-five JSON, MVP CSV, team JSON) an empty table falls back to it;
# otherwise it is a JSON error. Nothing here may import pandas or nba_api: they are not in
# the web function's requirements.txt (guard: trivia/tests/test_startup.py).

PLAYOFF_DATA_PATH = os.path.join(settings.BASE_DIR, 'trivia', 'utils', 'playoff_data.json')
STARTING_FIVE_DATA_PATH = os.path.join(settings.BASE_DIR, 'trivia', 'utils', 'starting_five_data.json')
MVP_DATA_PATH = os.path.join(settings.BASE_DIR, 'trivia', 'utils', 'nba_mvps.csv')

# In-memory cache for the fallback datasets (each file is read from disk once).
_dataset_cache = {}


def load_dataset(path):
    """Load and cache a JSON dataset from disk. Returns None if the file is missing."""
    if path not in _dataset_cache:
        if not os.path.exists(path):
            return None
        with open(path, 'r', encoding='utf-8') as f:
            _dataset_cache[path] = json.load(f)
    return _dataset_cache[path]


def _playoff_row(s):
    """Serialize a PlayoffSeries, randomizing which side is team_a/team_b."""
    winner = (s.winner_name, s.winner_abbreviation, s.winner_team_id, s.total_games - s.loser_wins)
    loser = (s.loser_name, s.loser_abbreviation, s.loser_team_id, s.loser_wins)
    a, b = (winner, loser) if random.choice([True, False]) else (loser, winner)
    return {
        'season': s.season,
        'team_a': a[0], 'team_b': b[0],
        'team_a_abbreviation': a[1], 'team_b_abbreviation': b[1],
        'team_a_logo': logo(a[2]), 'team_b_logo': logo(b[2]),
        'team_a_wins': a[3], 'team_b_wins': b[3],
        'winner': s.winner_name,
        'round': s.round,
        'match_id': s.series_id,
        'total_games': s.total_games,
    }


def get_random_playoff_series(request):
    qs = list(PlayoffSeries.real_series().order_by('?')[:5])
    if qs:
        return JsonResponse({'series': [_playoff_row(s) for s in qs]})
    # Fallback: bundled JSON (already in the team_a/team_b shape).
    data = load_dataset(PLAYOFF_DATA_PATH)
    if not data:
        return JsonResponse({'error': 'No playoff data available.'}, status=500)
    return JsonResponse({'series': random.sample(data, min(5, len(data)))})


def get_random_nba_teams(request):
    try:
        qs = list(Team.objects.all())
        pool = [
            {"team_id": t.team_id, "full_name": t.full_name,
             "abbreviation": t.abbreviation, "logo": t.logo or logo(t.team_id)}
            for t in qs
        ]
        if not pool:  # an empty table (the test site): the bundled list of the 30 teams
            pool = load_dataset(os.path.join(_game_data_dir(), 'name-logo.json'))
        if not pool:
            return JsonResponse({'error': 'No team data available.'}, status=500)
        return JsonResponse({"series": random.sample(pool, min(5, len(pool)))})
    except Exception:
        logger.exception("get_random_nba_teams failed")
        return JsonResponse({"error": "Error fetching NBA team logos", "message": "Error fetching NBA team logos"}, status=500)


_cached_mvps = None


def _mvp_rows():
    """Bundled MVP list (trivia/utils/nba_mvps.csv) read once; [] when the file is missing."""
    global _cached_mvps
    if _cached_mvps is None:
        if not os.path.exists(MVP_DATA_PATH):
            _cached_mvps = []
        else:
            with open(MVP_DATA_PATH, newline='', encoding='utf-8') as f:
                _cached_mvps = list(csv.DictReader(f))
    return _cached_mvps


def get_mvps(request):
    try:
        qs = list(Mvp.objects.order_by('?')[:5])
        if qs:
            return JsonResponse({'series': [
                {'season': m.season, 'mvp': m.mvp, 'team': m.team, 'team_logo_url': m.team_logo_url}
                for m in qs
            ]})
        rows = _mvp_rows()
        if not rows:
            return JsonResponse({'error': 'MVP data is empty.'}, status=500)
        return JsonResponse({'series': random.sample(rows, min(5, len(rows)))})
    except Exception:
        logger.exception("get_mvps failed")
        return JsonResponse({'error': 'Error fetching MVP data', 'message': "Error fetching MVP data"}, status=500)


def _player_names():
    """Canonical player names (what the autocomplete offers).

    The curated dataset, not the DB Player table: data/all-players.json — the
    list the autocomplete actually downloads — is published from it and is 1:1
    with it, so canonicalising a lineup against anything else would rewrite an
    answer to a spelling the client cannot type. load_curated_dataset() memoizes the
    file on (mtime, size), which is what the module-level cache here used to do.
    (Aliased: this module's own load_dataset(path) would otherwise shadow it.)
    """
    return [row["full_name"] for row in load_curated_dataset()]


def _starting_five_row(g):
    row = {
        'game_id': g.game_id, 'game_date': g.game_date,
        'team_a': g.team_a, 'team_b': g.team_b,
        'team_a_logo': g.team_a_logo, 'team_b_logo': g.team_b_logo,
        'final_score': g.final_score, 'winning_team': g.winning_team,
        'starting_5': [dict(p) for p in (g.starting_5 or [])],
    }
    # The store keeps the raw box-score names; the answer has to be typeable.
    return canonical_lineup_names([row], _player_names())[0]


def get_starting_five(request):
    """Return a random game whose starting five the 2-2-1 board can render."""
    for g in StartingFiveGame.objects.order_by('?')[:25]:
        if is_playable_lineup(g.starting_5):
            return JsonResponse({"series": [_starting_five_row(g)]})
    data = playable_lineups(load_dataset(STARTING_FIVE_DATA_PATH) or [])
    if not data:
        return JsonResponse({'error': 'No games available.'}, status=404)
    # Copy before canonicalizing — load_dataset caches the parsed file.
    game = dict(random.choice(data))
    game['starting_5'] = [dict(p) for p in game['starting_5']]
    return JsonResponse({"series": canonical_lineup_names([game], _player_names())})


def get_wordle(request):
    try:
        # The same words the daily game draws from.
        words = wordle_daily.candidate_words()
        if words:
            return JsonResponse({'series': [random.choice(words)]}, status=200)
        return JsonResponse({'error': 'no wordle words available'}, status=500)
    except Exception:
        logger.exception("get_wordle failed")
        return JsonResponse({'error': 'no wordle words available'}, status=500)


def _iso(dt):
    return dt.isoformat().replace('+00:00', 'Z')


def _daily_identity(request):
    """(Paris day, device id, account or None): who is asking about which day's daily game."""
    user = request.user if request.user.is_authenticated else None
    return wordle_daily.cet_today(), wordle_daily.resolve_device_id(request), user


def _daily_status(request, game):
    """Has this identity already played today's `game`? Read-only — never
    records a play, so the idle screen can check this before Play is pressed.
    `day` is the Paris day the answer is about (solo Contexto loads that day's question)."""
    day, device_id, user = _daily_identity(request)
    return JsonResponse({
        'locked': wordle_daily.has_played_today(user, device_id, day, game),
        'next_reset_at': _iso(wordle_daily.next_reset_utc(day)),
        'day': day.isoformat(),
    })


def _daily_locked(error, next_reset):
    return JsonResponse({'error': error, 'locked': True, 'next_reset_at': next_reset}, status=423)


@api_view(["GET"])
@permission_classes([AllowAny])
def wordle_daily_status(request):
    return _daily_status(request, 'wordle')


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([WordlePlayRateThrottle])
def wordle_daily_play(request):
    """Start today's single-player Wordle: locked (423) if already played
    today, otherwise records the play and returns the word of the day and the Paris
    `day` it counts for (like Contexto's). The client sends that `day` back with
    log-session, so a game finished after midnight is still credited to this day."""
    day, device_id, user = _daily_identity(request)
    next_reset = _iso(wordle_daily.next_reset_utc(day))

    if wordle_daily.has_played_today(user, device_id, day, 'wordle'):
        return _daily_locked("You already played today's word.", next_reset)

    try:
        daily_word = wordle_daily.get_or_create_daily_word(day)
    except ValueError:
        logger.exception("wordle_daily_play failed")
        return JsonResponse({'error': 'Daily word unavailable.'}, status=500)

    wordle_daily.record_play(user, device_id, day, 'wordle')
    return JsonResponse({'series': [daily_word.word], 'day': day.isoformat(), 'next_reset_at': next_reset})


@api_view(["POST"])
@authentication_classes([])  # a lookup in a committed file: nothing is stored or read about the player
@permission_classes([AllowAny])
def wordle_clue(request):
    """Body { word, guesses }: the clue after three misses, the player's name once the game is over
    (trivia.wordle_daily.clue_for). Solo and online alike: online each player asks for his own board."""
    data = request.data if isinstance(request.data, dict) else {}
    guesses = data.get("guesses")
    guesses = [str(g).upper() for g in guesses[:wordle_daily.MAX_GUESSES]] if isinstance(guesses, list) else []
    return JsonResponse(wordle_daily.clue_for(str(data.get("word") or "").upper(), guesses))


@api_view(["GET"])
@permission_classes([AllowAny])
def contexto_daily_status(request):
    return _daily_status(request, 'contexto')


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ContextoPlayRateThrottle])
def contexto_daily_play(request):
    """Record today's single-player Contexto: locked (423) if already played today, otherwise
    records the play and returns the Paris `day` it counts for. The questions are static files on
    the data host (their index carries each question's day), so the server only decides which day
    it is: the client reads it from daily-status, loads that day's question, and records the play
    here only once the question has loaded (a failed load never uses up the day). Online Contexto
    is dealt by the relay and has no lock."""
    day, device_id, user = _daily_identity(request)
    next_reset = _iso(wordle_daily.next_reset_utc(day))

    if wordle_daily.has_played_today(user, device_id, day, 'contexto'):
        return _daily_locked("You already played today's Contexto.", next_reset)

    wordle_daily.record_play(user, device_id, day, 'contexto')
    return JsonResponse({'day': day.isoformat(), 'next_reset_at': next_reset})


def _fan_favorites_row(q):
    return published_board({
        'qid': q.qid,
        'prompt': q.prompt,
        'survey_date': q.survey_date,
        'category': q.category,
        'answers': q.answers,
    })


def get_fan_favorites(request):
    """Return one random survey board (DB first, bundled seed as fallback)."""
    try:
        # A board needs >= 6 answers to be playable — skip malformed rows so
        # multiplayer gets the same guarantee the validated static pool has.
        for q in FanFavoritesQuestion.objects.filter(live=True).order_by('?')[:5]:
            if isinstance(q.answers, list) and len(q.answers) >= 6:
                return JsonResponse({'series': [_fan_favorites_row(q)]})
        seed = load_fan_favorites_seed()
        if not seed:
            return JsonResponse({'error': 'No fan favorites questions available.'}, status=500)
        return JsonResponse({'series': [published_board(random.choice(seed))]})
    except Exception:
        logger.exception("get_fan_favorites failed")
        return JsonResponse({'error': 'No fan favorites questions available.'}, status=500)


# A day in ms — sanity ceiling for client-reported durations.
_MAX_DURATION_MS = 86_400_000


# Who Would Win's community split is the sum of its GuessLog votes (trivia.games.who_would_win.tally),
# and it decides whether other players score 10 or 5: a vote row is a ballot, not just a statistic.
_WWW_GAME = 'who-would-win'
_WWW_SIDES = frozenset(('a', 'b'))


def _www_already_voted(user, qids):
    """The qids this account already has a raw vote row for (raw rows are kept GUESS_LOG_DAYS)."""
    if user is None or not qids:
        return set()
    return set(GuessLog.objects.filter(user=user, game=_WWW_GAME, question_id__in=qids)
               .values_list('question_id', flat=True))


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([GuessLogRateThrottle, WhoWouldWinGuestVoteRateThrottle])
def log_guesses(request):
    """Batch-log the answers of a finished round (the data flywheel: survey
    standings, rarity scores, difficulty tuning). Guests log anonymously.

    Who Would Win entries are votes (B-08): only "a"/"b" with a question id, at most one per
    question in a request, and a signed-in account's vote on a question it already voted on is
    dropped. Guests carry no identifier, so their votes are bounded per IP by
    WhoWouldWinGuestVoteRateThrottle instead. `logged` counts the rows actually stored."""
    body = request.data or {}
    game = str(body.get('game', ''))[:40]
    entries = body.get('entries')
    if not game or not isinstance(entries, list):
        return JsonResponse({'error': 'game and entries are required'}, status=400)
    user = request.user if request.user.is_authenticated else None
    is_vote = game == _WWW_GAME
    # A signed-in vote holds the account's row lock (the one awarding.award takes) from the dedupe read to the
    # write, so two simultaneous requests of one account serialize and the second sees the first's rows.
    # Best-effort (forgotten after GUESS_LOG_DAYS): see BACKEND_CONSTRAINTS.md, Rule BE-9.
    lock_account = is_vote and user is not None
    with transaction.atomic() if lock_account else nullcontext():
        if lock_account:
            User.objects.select_for_update().get(pk=user.pk)
        voted = _www_already_voted(user, [
            str(e.get('question_id', ''))[:60] for e in entries[:100] if isinstance(e, dict)
        ]) if is_vote else set()
        rows = []
        for e in entries[:100]:
            if not isinstance(e, dict):
                continue
            answer = str(e.get('answer', '')).strip()[:120]
            if not answer:
                continue
            if is_vote:
                qid = str(e.get('question_id', ''))[:60]
                if answer not in _WWW_SIDES or not qid or qid in voted:
                    continue
                voted.add(qid)  # one vote per question in this request
            elapsed = e.get('elapsed_ms')
            ok_elapsed = isinstance(elapsed, (int, float)) and 0 <= elapsed < _MAX_DURATION_MS
            rows.append(GuessLog(
                user=user,
                game=game,
                question_id=str(e.get('question_id', ''))[:60],
                answer=answer,
                correct=bool(e.get('correct')),
                elapsed_ms=int(elapsed) if ok_elapsed else None,
            ))
        if rows:
            GuessLog.objects.bulk_create(rows)
    return JsonResponse({'logged': len(rows)})


# A play is credited only for a game players can reach: every id with a ceiling minus HIDDEN_GAMES
# (mirrors `visibleGames` in src/utils/GameUtils.tsx). Anything else is logged with 0 (LC-GAMEDATA-02).
_CREDITED_GAMES = frozenset(awarding.GAME_MAX_POINTS) - HIDDEN_GAMES


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ScoreSubmitRateThrottle])
def log_session(request):
    """Record one finished play (game, mode, score, duration) and award its points.

    This is the ONLY path that grants account points. It used to log stats while
    `users.update_profile` awarded whatever `points` the client asked for, which let
    any signed-in player POST an arbitrary total. Awarding here instead means every
    award has a GameSession row behind it, and the score passes the same per-game
    clamping as the relay's results (trivia.awarding). Only `_CREDITED_GAMES` ids are credited.

    Solo Wordle and Contexto may send `day` (YYYY-MM-DD), the Paris day their daily-play
    response named: the once-a-day rule, the first-game bonus and the streak follow it
    (awarding.claimed_play_day accepts today, or yesterday shortly after midnight; anything else
    counts as today).

    A game with levels may send `difficulty` (easy | medium | hard); it is stored on the GameSession
    (awarding.normalise_difficulty), anything else as "", and it never changes the points.

    Mode `challenge` is a round opened from a friend's shared result (src/utils/friendRound.ts). It can be
    replayed knowing the answers, so it is logged and never credited.
    """
    body = request.data or {}
    game = str(body.get('game', ''))[:40]
    if not game:
        return JsonResponse({'error': 'game is required'}, status=400)
    mode = str(body.get('mode', 'single'))
    mode = mode if mode in ('single', 'match', 'friend', 'challenge') else 'single'
    difficulty = awarding.normalise_difficulty(body.get('difficulty'))
    credited = game in _CREDITED_GAMES
    # Clamped to the game's own ceiling (awarding.GAME_MAX_POINTS), so a forged submission is worth at
    # most one honest perfect game.
    score = awarding.clamp_score(game, mode, body.get('score', 0)) if credited else 0
    try:
        duration = max(0, min(int(body.get('duration_ms', 0)), _MAX_DURATION_MS))
    except (TypeError, ValueError):
        duration = 0

    user = request.user if request.user.is_authenticated else None

    # Online results are credited by the relay (multiplayer_result), never by the browser (AUTH-7),
    # guests have no account to credit, and a friend's round pays nothing: all are logged and awarded nothing.
    # An unknown or hidden game id is not a play a browser can have finished, so it is logged with
    # score 0 and credited nothing.
    if user is None or mode != 'single' or not credited:
        GameSession.objects.create(user=user, game=game, mode=mode, score=score, duration_ms=duration, difficulty=difficulty)
        return JsonResponse({
            'ok': True,
            'awarded': 0,
            'points': user.points if user is not None else 0,
            'rank': user.rank if user is not None else None,
            'rank_up': None,
        })

    play_day = awarding.claimed_play_day(body.get('day')) if awarding.is_daily_play(game, mode) else None
    return JsonResponse({'ok': True, **awarding.award(user, game, mode, score, duration, play_day=play_day, difficulty=difficulty)})


# One game's seen set is a few KB at this size; a batch is one game's worth of questions.
_MAX_SEEN_LISTED = 5000
_MAX_SEEN_BATCH = 200


def _seen_key(value, max_length):
    """A game name or qid as stored: a non-empty string that fits its column, no NUL (Postgres refuses it)."""
    return isinstance(value, str) and 0 < len(value) <= max_length and "\x00" not in value


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def seen_list(request, game):
    """The questions of `game` this account has already been shown, newest first (spec §4.4).
    Fetched once when a game starts and merged into the browser's own seen set."""
    qids = SeenQuestion.objects.filter(user=request.user, game=game).order_by(
        '-seen_at', '-id').values_list('qid', flat=True)[:_MAX_SEEN_LISTED]
    return JsonResponse({'qids': list(qids)})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([SeenRateThrottle])
def seen_add(request):
    """POST {game, qids}: record the questions shown in a finished game, one batch per game.
    Ids past the first 200 are ignored; ids already recorded are skipped. A malformed game or
    id is refused whole (400) rather than stored under a wrong key."""
    body = request.data if isinstance(request.data, dict) else {}
    game = body.get('game')
    qids = body.get('qids')
    if not _seen_key(game, 40) or not isinstance(qids, list):
        return JsonResponse({'error': 'game and qids are required'}, status=400)
    batch = qids[:_MAX_SEEN_BATCH]
    if not all(_seen_key(q, 60) for q in batch):
        return JsonResponse({'error': 'each qid must be a non-empty string of at most 60 characters'}, status=400)
    wanted = list(dict.fromkeys(batch))
    known = set(SeenQuestion.objects.filter(user=request.user, game=game, qid__in=wanted).values_list('qid', flat=True))
    rows = [SeenQuestion(user=request.user, game=game, qid=q) for q in wanted if q not in known]
    if rows:
        SeenQuestion.objects.bulk_create(rows, ignore_conflicts=True)
    return JsonResponse({'added': len(rows)})


_MAX_REPORT_NOTE = 500


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ReportRateThrottle])
def report_question(request):
    """POST {game, question_id, note?}: a player's "Report a problem" on one question they were dealt.
    Guests report anonymously. A malformed field is refused whole (400), like the seen endpoint."""
    body = request.data if isinstance(request.data, dict) else {}
    game = body.get('game')
    question_id = body.get('question_id')
    note = body.get('note', '')
    if not _seen_key(game, 40) or not _seen_key(question_id, 60):
        return JsonResponse({'error': 'game and question_id are required'}, status=400)
    if not isinstance(note, str) or len(note) > _MAX_REPORT_NOTE or "\x00" in note:
        return JsonResponse({'error': f'note must be text of at most {_MAX_REPORT_NOTE} characters'}, status=400)
    QuestionReport.objects.create(
        user=request.user if request.user.is_authenticated else None,
        game=game,
        question_id=question_id,
        note=note.strip(),
    )
    return JsonResponse({'ok': True})


User = get_user_model()

# A friend room seats at most 5 (imposter); anything longer is not from the relay.
_MAX_MATCH_PLAYERS = 8


@api_view(["POST"])
@authentication_classes([])  # server to server: the shared secret is the only credential
@permission_classes([AllowAny])
def multiplayer_result(request):
    """Record a finished online match (random 1v1 or friend room) and credit each 1v1 player's score.

    Called ONLY by the multiplayer relay (multiplayer_server/src/index.js creditRoom), authenticated
    by MULTIPLAYER_SHARED_SECRET in X-Relay-Key. Browsers can't reach it: they never have the key,
    and a match's scores come from the relay's own room state (clamped there and again here),
    the same per-game caps as a solo game. Banned or unknown players are skipped. A game players
    can't reach (hidden, unknown) is logged with score 0 and credited nothing, as in log_session.
    Each account is paid for at most awarding.MATCH_CREDITS_PER_HOUR rounds an hour; a round past
    that is logged with awarded 0 (trivia.awarding.award).

    The payload may carry a top-level `difficulty` (easy | medium | hard) for the board's level; it is
    normalised like log_session's and stored on each row, "" when absent (the relay sends none yet).
    """
    if not is_relay(request):
        return JsonResponse({'error': 'forbidden'}, status=403)
    body = request.data or {}
    game = str(body.get('game', ''))[:40]
    mode = str(body.get('mode', ''))
    results = body.get('results')
    if not game or mode not in ('match', 'friend') or not isinstance(results, list) or len(results) > _MAX_MATCH_PLAYERS:
        return JsonResponse({'error': 'game, mode and results are required'}, status=400)
    # A 1v1 round of a game players can't reach (hidden or unknown) is logged with score 0, like log_session.
    credited = game in _CREDITED_GAMES
    difficulty = awarding.normalise_difficulty(body.get('difficulty'))
    out = []
    for r in results:
        if not isinstance(r, dict):
            continue
        user = User.objects.filter(public_id=str(r.get('public_id', ''))[:20], banned_at__isnull=True).first()
        if user is None:
            continue
        score = awarding.clamp_score(game, mode, r.get('score', 0)) if credited or mode == 'friend' else 0
        try:
            duration = max(0, min(int(r.get('duration_ms') or 0), _MAX_DURATION_MS))
        except (TypeError, ValueError):
            duration = 0
        if mode == 'friend' or not credited:
            # Friend rooms are logged, never credited (AUTH-7): no points, no active day, no streak.
            # Neither is a round of a hidden or unknown game (C-19).
            GameSession.objects.create(user=user, game=game, mode=mode, score=score, duration_ms=duration, awarded=0, difficulty=difficulty)
            out.append({'public_id': user.public_id, 'awarded': 0, 'points': user.points, 'rank': user.rank, 'rank_up': None})
            continue
        out.append({'public_id': user.public_id, **awarding.award(user, game, mode, score, duration, difficulty=difficulty)})
    return JsonResponse({'ok': True, 'results': out})


# Long enough for a genuinely detailed report, short enough that the column
# can't be used as free storage.
_MAX_FEEDBACK_CHARS = 2000


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([FeedbackRateThrottle])
def submit_feedback(request):
    """Store one rating (1–5) plus an optional message from the feedback modal.

    Open to guests on purpose — the modal says "no account needed", and the
    ratings from players who never signed up are exactly the ones that would
    otherwise go unheard. Signed-in senders are identified from the JWT, never
    from the body, so nobody can file feedback under someone else's name.
    """
    body = request.data or {}
    try:
        rating = int(body.get("rating", 0))
    except (TypeError, ValueError):
        return JsonResponse({"error": "rating must be a whole number 1–5"}, status=400)
    if not 1 <= rating <= 5:
        return JsonResponse({"error": "rating must be between 1 and 5"}, status=400)

    message = str(body.get("message") or "").strip()[:_MAX_FEEDBACK_CHARS]
    user = request.user if request.user.is_authenticated else None

    if user is not None:
        # Trust the token, not the payload.
        email, display_name, public_id = user.email, user.username, user.public_id
    else:
        # Guests may leave an address so they can be replied to; it is optional
        # and never verified, so it is stored as given and shown as unverified.
        email = str(body.get("email") or "").strip()[:254]
        if "@" not in email:
            email = ""
        display_name, public_id = "", ""

    entry = Feedback.objects.create(
        user=user,
        email=email,
        display_name=display_name,
        public_id=public_id,
        rating=rating,
        message=message,
        page=str(body.get("page") or "")[:120],
        game=str(body.get("game") or "")[:40],
    )
    return JsonResponse({"ok": True, "id": entry.id}, status=201)


def _game_data_dir():
    return getattr(
        settings, "GAME_DATA_DIR", os.path.join(settings.BASE_DIR, "trivia", "data")
    )


def get_manifest(request):
    """Serve the versioned manifest of all published pools."""
    data = load_dataset(os.path.join(_game_data_dir(), "manifest.json"))
    if data is None:
        return JsonResponse(
            {"error": "manifest not found; run: manage.py build_pools_from_db"}, status=404
        )
    games = {slug: entry for slug, entry in data.get("games", {}).items() if slug not in HIDDEN_GAMES}
    return JsonResponse({**data, "games": games})


def get_pool(request, game):
    """Serve a whole game pool so the client can randomize locally / cache it."""
    safe = os.path.basename(game)  # block path traversal
    if safe == "manifest":
        return JsonResponse({"error": "use /trivia/manifest/"}, status=404)
    if safe in HIDDEN_GAMES:
        return JsonResponse({"error": f"pool '{game}' not found"}, status=404)
    data = load_dataset(os.path.join(_game_data_dir(), f"{safe}.json"))
    if data is None:
        return JsonResponse({"error": f"pool '{game}' not found"}, status=404)
    return JsonResponse(
        {"pool": data, "count": len(data) if isinstance(data, list) else None}
    )
