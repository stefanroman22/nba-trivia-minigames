"""Check the texts of one post against docs/marketing/social/POST_TEXT.md.

    python3 scripts/marketing/social/check_text.py <folder>/texts.json

texts.json: {"tiktok": {"text": "...", "hashtags": ["#NBA"]}, "instagram": {...}, "shorts": {...}, "linkedin": {...}}
Leave out a platform the post does not go to. "alone": true marks a LinkedIn post without a video or image.
"""
import json
import re
import sys

# aim (from, to), never over, hashtags (from, to)
RULES = {
    "tiktok": ((1, 40), 100, (3, 5)),
    "instagram": ((50, 100), 125, (3, 5)),
    "shorts": ((21, 40), 60, (0, 2)),
    "linkedin": ((300, 600), 900, (0, 3)),
}
LINKEDIN_ALONE = (600, 900)
BANNED = [
    "excited to announce", "thrilled to", "hey guys", "let's dive", "dive in", "game changer", "game-changer", "did you know",
    "comment yes", "tag a friend", "elevate", "unleash", "seamless", "official nba", "real opponent", "real players",
]
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF]")
NUMBERS = r"\d[\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen"
COUNT = re.compile(rf"\b({NUMBERS})\+? (?:\w+ ){{0,3}}((?:mini)?games|players|users|people)\b", re.I)


def check(platform, post):
    """Return (errors, notes) for one platform."""
    if platform not in RULES:
        return [f"unknown platform, use one of {', '.join(RULES)}"], []
    aim, limit, tags = RULES[platform]
    if platform == "linkedin" and post.get("alone"):
        aim = LINKEDIN_ALONE
    text, hashtags = post.get("text", "").strip(), post.get("hashtags", [])
    errors, notes = [], []
    size = len(text)
    if not text:
        errors.append("no text")
    elif size > limit:
        errors.append(f"{size} characters, never over {limit}")
    elif not aim[0] <= size <= aim[1]:
        notes.append(f"{size} characters, aim for {aim[0]} to {aim[1]}")
    if not tags[0] <= len(hashtags) <= tags[1]:
        errors.append(f"{len(hashtags)} hashtags, use {tags[0]} to {tags[1]}")
    if "#" in text:
        errors.append("hashtags go in their own list")
    low = text.lower().replace("\u2019", "'")
    errors += [f'banned: "{b}"' for b in BANNED if b in low]
    if EMOJI.search(text):
        errors.append("emoji")
    if "\u2014" in text or "\u2013" in text:
        errors.append("long dash")
    if platform == "instagram" and "swishquest.com" in low:
        errors.append('an address is not clickable here, write "Link in bio"')
    count = COUNT.search(text)
    if count:
        notes.append(f'"{count.group()}": fine as an NBA fact, never our own number of games or players')
    if platform == "tiktok" and "?" in text:
        notes.append("a question got fewer views than a statement")
    first = text.split("\n")[0]
    if platform == "linkedin" and len(first) > 40:
        notes.append(f"first line has {len(first)} characters, aim for up to 40")
    return errors, notes


def main(path):
    with open(path, encoding="utf-8") as f:
        posts = json.load(f)
    failed = not posts
    seen = {}
    for platform, post in posts.items():
        errors, notes = check(platform, post)
        text = post.get("text", "").strip()
        if text and text in seen:
            errors.append(f"same text as {seen[text]}")
        seen[text] = platform
        failed = failed or bool(errors)
        print(f"{platform}: {'FAIL' if errors else 'ok'} ({len(text)} characters)")
        for line in errors + [f"note: {n}" for n in notes]:
            print(f"  {line}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
