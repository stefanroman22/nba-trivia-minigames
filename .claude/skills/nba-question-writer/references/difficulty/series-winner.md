# Guess the Series Winner difficulty (owner guideline, 2026-12-23)

Served to players: the solo idle screen has the Easy / Medium / Hard switch (default Medium). The rules are
code: `src/utils/seriesDifficulty.ts`, computed from the series itself (season, round, teams) when a game is
dealt, and shown per series in the admin panel (Games, Guess the Series Winner, View records). Nothing is stored or published, so a series added by a data refresh has its level at once. To change what
a level means, change that file and this one together, from Stefan's examples, and add his picks to
`scripts/difficulty/picks/series-winner.txt` (`npm run test:series-difficulty` holds the rule to all of them).

Source: 61 series (62 until one left the pool, 2026-12-28) Stefan labeled on `/label/series` (dev only) on 2026-12-23, without written reasons. The
signals below are read from his picks, not quoted from him.

**Points follow the level** (owner, 2026-12-23; the numbers are in `../games/series-winner.md`). Online rounds mix levels, and
each series pays its own. So moving a series to another level also changes what it pays.

**What decides:** whether a fan still remembers the series, so mostly how long ago it was. A first round is
forgotten sooner than a later round. The result (upset, sweep, seven games) did not matter in his picks.

## Easy

- Second round or later, from 2011-12 (Cavaliers v Warriors 2015-16, Heat v Nets 2013-14).
- First round, from 2019-20 (Hawks v Knicks 2020-21, Timberwolves v Nuggets 2025-26).
- Iconic although older: Jordan's six NBA Finals (Bulls v Jazz 1997-98); LeBron from the second round on,
  Cleveland to 2009-10 and Miami 2010-11 (Celtics v Cavaliers 2009-10). Each rests on one example.
- Kobe's seven NBA Finals, 1999-00 to 2009-10 (Lakers v Celtics 2009-10). Stefan added these himself after the
  picks; it replaces his first Medium for that series.

**Not easy:** Bucks v Celtics, first round 2017-18; Lakers v Spurs, Conference Finals 2000-01 (both medium).

## Medium

- Second round or later, 1979-80 to 2010-11 (Celtics v Rockets 1979-80, Magic v Celtics 2008-09).
- First round, 1985-86 to 2018-19 (Lakers v Spurs 1985-86, Bucks v Celtics 2017-18).

**Not medium:** 76ers v Bullets, first round 1984-85 (hard).

## Hard

- Everything earlier, the Finals included (Knicks v Lakers, NBA Finals 1969-70).

## Where the picks leave doubt

`isUnsure` marks them and `/label/series` offers them first: the Jordan and LeBron series, first rounds of 2018-19 and
2019-20, and later rounds of 2010-11.

## Season limits

They are fixed years. Every new season is Easy, so Easy grows by 15 series a year; ask Stefan for new examples
when the 2011-12 to 2014-15 series no longer feel easy.
