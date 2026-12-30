"""The rules for the text next to a social post (docs/marketing/social/POST_TEXT.md), as code.

Plain Python without Django: the admin panel's API uses it, and so does the command line check
scripts/marketing/social/check_text.py. Change a rule here and in POST_TEXT.md, nowhere else.
"""
import re

# The order the panel shows them in.
PLATFORMS = ("tiktok", "instagram", "shorts", "facebook", "x", "linkedin", "reddit")

# aim (from, to), never over, hashtags (from, to). Characters, without hashtags.
RULES = {
    "tiktok": ((1, 40), 100, (3, 5)),
    "instagram": ((50, 100), 125, (3, 5)),
    "shorts": ((21, 40), 60, (0, 2)),
    "facebook": ((1, 80), 125, (0, 2)),
    "x": ((71, 100), 280, (0, 2)),
    "linkedin": ((300, 600), 900, (0, 3)),
    "reddit": ((0, 300), 600, (0, 0)),
}
# First times to test (docs/marketing/social/POSTING_GUIDE.md): weekdays with Monday = 0, New York time.
TIMES = {
    "tiktok": [((1, 2, 3), "16:00"), ((5,), "17:00")],
    "instagram": [((1, 2, 3), "12:00"), ((1, 2, 3), "18:00")],
    "shorts": [((4,), "16:00"), ((4,), "18:00")],
    "facebook": [((1, 2, 3), "09:00")],
    "x": [((1, 2, 3), "10:00")],
    "linkedin": [((1, 2, 3), "11:00"), ((1, 2, 3), "16:00")],
    "reddit": [((1, 2), "08:00")],
}
LINKEDIN_ALONE = (600, 900)
# Only Reddit has a separate title; Reddit itself refuses more than 300.
TITLE_AIM, TITLE_LIMIT = (20, 80), 300

BANNED = [
    "excited to announce", "thrilled to", "hey guys", "let's dive", "dive in", "game changer", "game-changer", "did you know",
    "comment yes", "tag a friend", "elevate", "unleash", "seamless", "official nba", "real opponent", "real players",
    "play alone", "alone or", "play solo", "single player", "single-player",
]
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF]")
NUMBERS = r"\d[\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen"
COUNT = re.compile(rf"\b({NUMBERS})\+? (?:\w+ ){{0,3}}((?:mini)?games|players|users|people)\b", re.I)


def check(platform, post):
    """(errors, notes) for one platform. `post`: {"text", "hashtags", "title" (Reddit), "alone" (LinkedIn)}."""
    if platform not in RULES:
        return [f"unknown platform, use one of {', '.join(RULES)}"], []
    aim, limit, tags = RULES[platform]
    if platform == "linkedin" and post.get("alone"):
        aim = LINKEDIN_ALONE
    text, hashtags = (post.get("text") or "").strip(), post.get("hashtags") or []
    title = (post.get("title") or "").strip()
    errors, notes = [], []
    size = len(text)
    if platform == "reddit":
        if not title:
            errors.append("no title")
        elif len(title) > TITLE_LIMIT:
            errors.append(f"title has {len(title)} characters, never over {TITLE_LIMIT}")
        elif not TITLE_AIM[0] <= len(title) <= TITLE_AIM[1]:
            notes.append(f"title has {len(title)} characters, aim for {TITLE_AIM[0]} to {TITLE_AIM[1]}")
    elif not text:
        errors.append("no text")
    if size > limit:
        errors.append(f"{size} characters, never over {limit}")
    elif text and not aim[0] <= size <= aim[1]:
        notes.append(f"{size} characters, aim for {aim[0]} to {aim[1]}")
    if not tags[0] <= len(hashtags) <= tags[1]:
        wanted = f"{tags[0]} to {tags[1]}" if tags[1] else "none"
        errors.append(f"{len(hashtags)} hashtags, use {wanted}")
    if platform == "x" and size + sum(len(h) + 1 for h in hashtags) > 280:
        errors.append("text and hashtags together are over 280 characters")
    both = f"{title}\n{text}".strip()
    if "#" in both:
        errors.append("hashtags go in their own list")
    low = both.lower().replace("\u2019", "'")
    errors += [f'banned: "{b}"' for b in BANNED if b in low]
    if EMOJI.search(both):
        errors.append("emoji")
    if "\u2014" in both or "\u2013" in both:
        errors.append("long dash")
    if platform == "instagram" and "swishquest.com" in low:
        errors.append('an address is not clickable here, write "Link in bio"')
    count = COUNT.search(both)
    if count:
        notes.append(f'"{count.group()}": fine as an NBA fact, never our own number of games or players')
    if platform == "tiktok" and "?" in text:
        notes.append("a question got fewer views than a statement")
    first = text.split("\n")[0]
    if platform == "linkedin" and len(first) > 40:
        notes.append(f"first line has {len(first)} characters, aim for up to 40")
    return errors, notes
