import logging

from django.http import JsonResponse

from trivia.data_pipeline.live_pool import load_dataset as load_curated_dataset
from trivia.models import Player

logger = logging.getLogger(__name__)


def get_all_players(request):
    """All player full names: the central store, else the bundled curated dataset
    (the same list data/all-players.json is published from, memoized by live_pool)."""
    try:
        names = list(Player.objects.values_list("full_name", flat=True))
        if not names:
            names = [row["full_name"] for row in load_curated_dataset()]
        return JsonResponse({"players": names})
    except Exception:
        logger.exception("get_all_players failed")
        return JsonResponse({"error": "Could not load players."}, status=500)
