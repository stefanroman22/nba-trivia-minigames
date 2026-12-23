"""How many live questions of a player game would fall in each derived level (ticket T5 of
docs/games/DIFFICULTY_PLAN.md). Report only: no database write, no file, stdout only.

    difficulty_report --game who-are-ya|career-path --existing export.json

export.json is question_writer export's output. A live question whose player is missing from the
dataset or no longer eligible is counted as unplaced.
"""
from django.core.management.base import BaseCommand, CommandError

from trivia.management.commands.question_writer import _dataset, _load
from trivia.models import Question
from trivia.questions.base import Invalid
from trivia.questions.games import GAME_MODULES
from trivia.questions.quality import LEVELS


class Command(BaseCommand):
    help = "Count live questions per derived difficulty level (read-only, see the module docstring)."

    def add_arguments(self, parser):
        parser.add_argument("--game", choices=("who-are-ya", "career-path"), required=True)
        parser.add_argument("--existing", required=True, help="an export JSON (production state)")

    def handle(self, *args, **o):
        game = o["game"]
        existing = _load(o["existing"])
        if existing.get("game") != game:
            raise CommandError(f"{o['existing']} is for {existing.get('game')}, not {game}")
        mod = GAME_MODULES[game]
        dataset = _dataset(existing)
        active = [q for q in existing["questions"] if q["status"] == Question.STATUS_ACTIVE]
        counts = dict.fromkeys((*LEVELS, "unplaced"), 0)
        for q in active:
            try:
                materialized = mod.materialize(q["definition"], dataset)
            except Invalid:
                counts["unplaced"] += 1
            else:
                counts[mod.derive_difficulty(materialized, dataset)] += 1
        self.stdout.write(f"{game}: {len(active)} active questions")
        for name, n in counts.items():
            self.stdout.write(f"{name}: {n}")
