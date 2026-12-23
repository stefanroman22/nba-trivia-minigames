"""Suggested posting times for the weekly Instagram Reel drafts.

The slots and why they were chosen are in docs/marketing/social.md ("Audience hours"). They are wall-clock
times in US Eastern, so they follow the US daylight-saving change, and the drafts store them in UTC
(`SocialPost.suggested_time`). The weekly analysis ticket replaces them with the account's own insights.

Pure standard library: no Django, no I/O, so the batch, the command and the tests can call it anywhere.
"""
import datetime
import re
from zoneinfo import ZoneInfo

# (ISO weekday abbreviation, "HH:MM" in SLOT_TZ), in the order drafts take them.
# Midday US Eastern is 09:30-10:00 US Pacific and early evening in the UK and Central Europe.
POSTING_SLOTS = [("tue", "12:30"), ("wed", "13:00"), ("thu", "12:30"), ("fri", "13:00"), ("sun", "13:00")]
SLOT_TZ = "America/New_York"

_WEEKDAYS = {"mon": 1, "tue": 2, "wed": 3, "thu": 4, "fri": 5, "sat": 6, "sun": 7}
_WEEK_RE = re.compile(r"^(\d{4})-W(\d{2})$")


def week_label(day):
    """ISO week of a date as "2026-W52"."""
    year, week, _ = day.isocalendar()
    return f"{year}-W{week:02d}"


def parse_week(week):
    """"2026-W52" -> (2026, 52). Raises ValueError for a malformed label or a week the year does not have."""
    match = _WEEK_RE.match(week or "")
    if not match:
        raise ValueError(f"week must look like 2026-W52, got {week!r}")
    year, num = int(match.group(1)), int(match.group(2))
    datetime.date.fromisocalendar(year, num, 1)  # raises ValueError for W00 or a W53 the year lacks
    return year, num


def target_week(now=None):
    """The ISO week after `now` (default: the current time). A naive `now` is read as UTC."""
    if now is None:
        now = datetime.datetime.now(datetime.timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=datetime.timezone.utc)
    today = now.astimezone(datetime.timezone.utc).date()
    return week_label(today + datetime.timedelta(days=7))


def suggest_times(week, n):
    """`n` distinct aware UTC datetimes inside `week`, the first `n` of POSTING_SLOTS in slot order.

    Raises ValueError when `n` is negative or larger than the number of slots.
    """
    if n < 0 or n > len(POSTING_SLOTS):
        raise ValueError(f"n must be between 0 and {len(POSTING_SLOTS)}, got {n}")
    year, num = parse_week(week)
    tz = ZoneInfo(SLOT_TZ)
    times = []
    for day, hhmm in POSTING_SLOTS[:n]:
        hour, minute = (int(part) for part in hhmm.split(":"))
        date = datetime.date.fromisocalendar(year, num, _WEEKDAYS[day])
        local = datetime.datetime.combine(date, datetime.time(hour, minute), tzinfo=tz)
        times.append(local.astimezone(datetime.timezone.utc))
    return times
