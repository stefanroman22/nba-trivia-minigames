"""Check the texts of one post against docs/marketing/social/POST_TEXT.md.

    python3 scripts/marketing/social/check_text.py <folder>/texts.json

texts.json: {"tiktok": {"text": "...", "hashtags": ["#NBA"]}, "instagram": {...}, "shorts": {...}, "facebook": {...}, "x": {...},
"linkedin": {...}, "reddit": {"title": "...", "text": "..."}}
Leave out a platform the post does not go to. "alone": true marks a LinkedIn post without a video or image.
The rules themselves are in backend/social/text_rules.py, because the admin panel checks with the same ones.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "backend"))

from social.text_rules import check  # noqa: E402


def main(path):
    with open(path, encoding="utf-8") as f:
        posts = json.load(f)
    failed = not posts
    seen = {}
    for platform, post in posts.items():
        errors, notes = check(platform, post)
        text = post.get("text", "").strip()
        if text and text in seen:
            notes.append(f"same text as {seen[text]}, fine only when the owner asked for one text")
        seen[text] = platform
        failed = failed or bool(errors)
        print(f"{platform}: {'FAIL' if errors else 'ok'} ({len(text)} characters)")
        for line in errors + [f"note: {n}" for n in notes]:
            print(f"  {line}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
