"""Write src/data/known-players.json: the ids of the players a fan can name (fame band KNOWN or better).

LeContexto's hint picks from this list, because the names list the browser loads carries no fame. Run it again
after the player dataset changes: `python manage.py known_players`."""
import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from trivia.data_pipeline.live_pool import load_players
from trivia.questions import fame

OUT = Path(settings.BASE_DIR).parent / "src" / "data" / "known-players.json"


class Command(BaseCommand):
    help = "Write the well-known player ids LeContexto's hint picks from (src/data/known-players.json)."

    def handle(self, *args, **options):
        ids = sorted(r["person_id"] for r in load_players() if fame.at_least(r, fame.KNOWN))
        OUT.write_text(json.dumps(ids, separators=(",", ":")) + "\n", encoding="utf-8")
        self.stdout.write(f"{len(ids)} players -> {OUT}")
