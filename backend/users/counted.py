"""Who counts in the usage numbers: everyone except admin accounts (owner, 2026-12-28).

The owner keeps testing the live app with an admin account, and at this site's size those plays would
skew every number. Every count of players, plays, time on the site or answers leaves out `is_staff`
accounts through the filters below; never name an account or an email address in code (the repository
is public). The global and weekly leaderboards leave them out too (users.leaderboard, owner, 2027-01-01);
their points, their own page and their friends' board keep them.

Logged-out plays have no account, so they can't be told apart here: a browser an admin has signed in on
doesn't send them at all (src/utils/uncounted.ts).
"""
from django.db.models import Q

# For User rows.
COUNTED_USERS = Q(is_staff=False)
# For rows with a nullable `user` (GameSession, GuessLog, Feedback, QuestionReport) and DailyActivity.
COUNTED_ROWS = Q(user__isnull=True) | Q(user__is_staff=False)
