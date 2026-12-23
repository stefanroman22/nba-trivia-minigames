"""The look of a draft video: size, the site's dark-theme colours, its fonts and team-colour badges.

Colours are copied from `src/styles/theme.css` (the default dark theme), each constant naming its
token. Fonts are the site's own files in `public/fonts/` (Russo One for headings, Chakra Petch for
text), which the site splits into `-latin` and `-latin-ext` files by unicode-range: `draw_text` does
the same per character, so `Jokić` and `Šarūnas` do not draw as empty boxes. Team badges come from
`team_colors.json` (abbreviation -> [fill, ring]); there is no logo or photo anywhere.

PIL is imported inside the functions only: the web function must not import it (trivia/tests/test_startup.py).
"""
import json
import os
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

WIDTH, HEIGHT, FPS = 1080, 1920, 30

# --- colours (src/styles/theme.css, dark) --------------------------------------------------------
BG = "#101010"          # --bg
BG2 = "#161616"         # --bg2
SURFACE = "#1c1c1e"     # --surface
SURFACE2 = "#232327"    # --surface2
SURFACE3 = "#2b2b30"    # --surface3
TEXT = "#f5f3ef"        # --text
MUTED = "#9c9a95"       # --muted
BRAND = "#ff6a1a"       # --brand
BRAND2 = "#ff8a3d"      # --brand2
BRAND_DEEP = "#c2510a"  # --brand-deep
GOOD = "#2fc762"        # --good
BAD = "#ff4d4d"         # --bad
# The translucent tokens as RGBA (alpha 0-255), for compositing over a surface.
LINE = (255, 255, 255, 23)         # --line: rgba(255,255,255,.09)
LINE2 = (255, 255, 255, 43)        # --line2: rgba(255,255,255,.17)
BRAND_SOFT = (255, 106, 26, 36)    # --brand-soft: rgba(255,106,26,.14)
GOOD_SOFT = (47, 199, 98, 41)      # --good-soft: rgba(47,199,98,.16)
BAD_SOFT = (255, 77, 77, 41)       # --bad-soft: rgba(255,77,77,.16)

# A team with no colours (defunct, unknown): --surface3 with a --line2 ring composited over --surface.
NEUTRAL_BADGE = (SURFACE3, "#424244")
# The data's own codes disagree with the curated ones (src/constants/teamAbbr.ts): old code -> the franchise's current one.
ABBR_ALIASES = {
    "GOS": "GSW", "PHL": "PHI", "SAN": "SAS", "UTH": "UTA", "CHH": "CHA", "NJN": "BKN", "NOH": "NOP",
    "SEA": "OKC", "KCK": "SAC", "BUF": "LAC", "SDR": "HOU", "PHW": "GSW", "SFW": "GSW", "CAP": "WAS",
    "MNL": "LAL", "SYR": "PHI", "CIN": "SAC", "ROC": "SAC", "STL": "ATL", "FTW": "DET",
    "WSB": "WAS", "KCO": "SAC", "CHP": "WAS", "CHZ": "WAS", "MLH": "ATL", "TRI": "ATL", "NJA": "BKN",
    "NYN": "BKN", "NOJ": "UTA", "NOK": "NOP", "SDC": "LAC", "VAN": "MEM",
}
# Codes two clubs shared: code -> (first season of the later club, the franchise's current code). BAL is the Wizards
# franchise's 1963-73 Baltimore Bullets from 1963-64 on; before that it is the 1940s-50s club that folded in 1954-55.
SEASON_ALIASES = {"BAL": ("1963-64", "WAS")}
# Curated codes that stay grey: franchises with no current team (BAL only before the season in SEASON_ALIASES).
DEFUNCT = frozenset({"BAL", "AND", "CHS", "CLR", "DEF", "JET", "INO", "PIT", "PRO", "SHE", "BOM", "HUS", "WSC", "WAT"})

_COLORS_PATH = Path(__file__).with_name("team_colors.json")
# Full team name -> the abbreviation the site's badges show (copy of src/constants/teamAbbr.ts TEAM_ABBR; a test compares them).
_ABBR_PATH = Path(__file__).with_name("team_abbr.json")

# --- fonts ---------------------------------------------------------------------------------------
# role -> font family file stem and weight (public/fonts/<stem>-<weight>-<subset>.woff2).
FONT_ROLES = {
    "display": ("russo-one", 400),
    "body": ("chakra-petch", 400),
    "body-semibold": ("chakra-petch", 600),
    "body-bold": ("chakra-petch", 700),
}
# The `latin` subset's unicode-range from src/styles/theme.css; every other character uses `latin-ext`.
_LATIN_RANGES = (
    (0x0000, 0x00FF), (0x0131, 0x0131), (0x0152, 0x0153), (0x02BB, 0x02BC), (0x02C6, 0x02C6),
    (0x02DA, 0x02DA), (0x02DC, 0x02DC), (0x0304, 0x0304), (0x0308, 0x0308), (0x0329, 0x0329),
    (0x2000, 0x206F), (0x20AC, 0x20AC), (0x2122, 0x2122), (0x2191, 0x2191), (0x2193, 0x2193),
    (0x2212, 0x2212), (0x2215, 0x2215), (0xFEFF, 0xFEFF), (0xFFFD, 0xFFFD),
)


def fonts_dir():
    """`<repo>/public/fonts`, the folder the site serves its fonts from."""
    path = Path(getattr(settings, "BASE_DIR")).parent / "public" / "fonts"
    if not path.is_dir():
        raise ImproperlyConfigured(f"The site's font folder is missing: {path}")
    return path


def _subset(ch):
    cp = ord(ch)
    return "latin" if any(lo <= cp <= hi for lo, hi in _LATIN_RANGES) else "latin-ext"


@lru_cache(maxsize=64)
def _load(stem, weight, subset, size):
    from PIL import ImageFont

    path = fonts_dir() / f"{stem}-{weight}-{subset}.woff2"
    if not path.is_file():
        raise ImproperlyConfigured(f"Font file missing: {path}")
    return ImageFont.truetype(str(path), size)


def font(role, size):
    """The Latin subset of the role's font at `size` px (use `font_for_char` / `draw_text` for names)."""
    stem, weight = FONT_ROLES[role]
    return _load(stem, weight, "latin", int(size))


def font_for_char(role, size, ch):
    """The font file that holds `ch`, chosen the way the site's unicode-range does."""
    stem, weight = FONT_ROLES[role]
    return _load(stem, weight, _subset(ch), int(size))


def _runs(text):
    """`text` as [(subset, substring)] runs, so each run is drawn with the file that has its glyphs."""
    runs = []
    for ch in text:
        subset = _subset(ch)
        if runs and runs[-1][0] == subset:
            runs[-1][1] += ch
        else:
            runs.append([subset, ch])
    return [(s, t) for s, t in runs]


def text_width(text, role, size):
    stem, weight = FONT_ROLES[role]
    return sum(_load(stem, weight, subset, int(size)).getlength(run) for subset, run in _runs(text))


def draw_text(draw, xy, text, role, size, fill, anchor="la"):
    """Draw `text` at `xy` with PIL's two-letter `anchor` (horizontal l/m/r, vertical a/m/s...); returns its width."""
    stem, weight = FONT_ROLES[role]
    runs = _runs(text)
    fonts = [_load(stem, weight, subset, int(size)) for subset, _ in runs]
    widths = [f.getlength(run) for f, (_, run) in zip(fonts, runs)]
    total = sum(widths)
    x, y = xy
    x -= {"l": 0, "m": total / 2, "r": total}[anchor[0]]
    for f, (_, run), w in zip(fonts, runs, widths):
        draw.text((x, y), run, font=f, fill=fill, anchor="l" + anchor[1])
        x += w
    return total


# --- team colours --------------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _team_table():
    with open(_COLORS_PATH, encoding="utf-8") as f:
        return json.load(f)


@lru_cache(maxsize=1)
def _team_abbr_table():
    with open(_ABBR_PATH, encoding="utf-8") as f:
        return json.load(f)


def abbr_for(name, fallback=None):
    """The curated badge abbreviation for a team's full name (as the data spells it); `fallback` (the data's own
    code) only for a name the site's map does not know."""
    return _team_abbr_table().get((name or "").strip()) or (fallback or None)


def team_colors(abbr, season=None):
    """(fill, ring) for a team abbreviation: the team's primary and secondary colour, a neutral pair when unknown.
    `season` ("1970-71") tells apart two clubs that used the same code; without it such a code stays neutral."""
    key = (abbr or "").strip().upper()
    if key in SEASON_ALIASES and season and season >= SEASON_ALIASES[key][0]:
        key = SEASON_ALIASES[key][1]
    pair = _team_table().get(ABBR_ALIASES.get(key, key))
    return (pair[0], pair[1]) if pair else NEUTRAL_BADGE
