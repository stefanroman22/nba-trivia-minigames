import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from check_text import check  # noqa: E402

TAGS = ["#NBA", "#NBATrivia", "#basketball"]
SITE = " swishquest.com"  # every text names it


class CheckText(unittest.TestCase):
    def errors(self, platform, text, tags=TAGS, **extra):
        return check(platform, {"text": text, "hashtags": tags, **extra})[0]

    def test_good_text_passes(self):
        self.assertEqual(check("tiktok", {"text": "Live now at" + SITE, "hashtags": TAGS}), ([], []))

    def test_too_long_fails_and_a_bit_long_is_a_note(self):
        self.assertTrue(self.errors("tiktok", "a" * 151))
        errors, notes = check("tiktok", {"text": "a" * 60 + SITE, "hashtags": TAGS})
        self.assertEqual((errors, len(notes)), ([], 1))

    def test_hashtags(self):
        self.assertTrue(self.errors("tiktok", "Live now", TAGS * 2))
        self.assertTrue(self.errors("tiktok", "Live now #NBA"))

    def test_words_and_signs(self):
        for text in ("Excited to announce it", "Live \U0001F3C0", "Live \u2014 now"):
            self.assertTrue(self.errors("tiktok", text), text)

    def test_counts_are_a_note(self):
        for text in ("Eleven free NBA trivia games", "Join 5,000 players", "The Warriors won 73 games in 2016"):
            errors, notes = check("tiktok", {"text": text + "." + SITE, "hashtags": TAGS})
            notes = [n for n in notes if "characters" not in n]
            self.assertEqual((errors, len(notes)), ([], 1), text)
        self.assertEqual(check("tiktok", {"text": "Play free NBA games" + SITE, "hashtags": TAGS}), ([], []))

    def test_platform_rules(self):
        self.assertTrue(self.errors("instagram", "Free NBA trivia at swishquest.com, alone or with a friend"))
        self.assertTrue(self.errors("linkedin", ""))
        self.assertTrue(self.errors("myspace", "hi"))

    def test_linkedin_text_alone_aims_longer(self):
        post = {"text": "I built it.\n\n" + "a" * 400 + SITE, "hashtags": []}
        self.assertEqual(check("linkedin", post)[1], [])
        self.assertEqual(len(check("linkedin", {**post, "alone": True})[1]), 1)


if __name__ == "__main__":
    unittest.main()
