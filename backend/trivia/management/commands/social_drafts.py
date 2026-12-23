"""Weekly job (GitHub Actions "Social drafts"): render the week's Instagram Reel drafts from published
game data, upload the MP4s to the public bucket and create `SocialPost` draft rows. Nothing is posted.
Exit 1 when the week ends with fewer than 3 drafts, or the storage budget stops the run."""
import tempfile

from django.core.management.base import BaseCommand, CommandError

from trivia.social import batch


class Command(BaseCommand):
    help = "Render and store this week's Instagram Reel drafts (3-5, topped up to --count)."

    def add_arguments(self, parser):
        parser.add_argument("--count", type=int, default=batch.DEFAULT_DRAFTS,
                            help=f"drafts for the week, clamped to {batch.MIN_DRAFTS}..{batch.MAX_DRAFTS} (default {batch.DEFAULT_DRAFTS})")
        parser.add_argument("--week", default=None, help="ISO week the drafts are for, e.g. 2026-W52 (default: next week)")
        parser.add_argument("--out", default=None, help="folder for the rendered MP4s (default: a temp folder)")
        parser.add_argument("--dry-run", action="store_true", help="render and probe only: no storage call, no row")

    def handle(self, *args, **opts):
        out_dir = opts["out"] or tempfile.mkdtemp(prefix="social-drafts-")
        try:
            result = batch.run_batch(opts["count"], opts["week"], out_dir, opts["dry_run"], stdout=self.stdout)
        except ValueError as e:
            raise CommandError(str(e))
        for line in result["skipped"]:
            self.stdout.write(f"skipped: {line}")
        for line in result["failed"]:
            self.stderr.write(f"failed: {line}")
        produced = len(result["rendered"]) if opts["dry_run"] else len(result["created"])
        total = result["existing"] + produced
        self.stdout.write(f"week {result['week']}: {produced} new drafts ({total} in total), files in {out_dir}")
        if total < batch.MIN_DRAFTS:
            raise CommandError(f"only {total} drafts for {result['week']}, need at least {batch.MIN_DRAFTS}")
