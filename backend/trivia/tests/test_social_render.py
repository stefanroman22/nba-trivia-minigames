"""Theme and renderer tests for the social drafts: the fonts' glyph coverage, the team-colour table that
must not drift from the site's, the frames (no answer before the reveal, the countdown, the badges) and,
when ffmpeg is installed, one encoded video checked with ffprobe."""
import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from unittest import mock, skipUnless

from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase, override_settings

from trivia.social import render, sources, theme
from trivia.social import script as S
from trivia.tests.social_fixture import load_fixture

REPO = Path(__file__).resolve().parents[3]
ACCENTED = "ćčšūŠŽžđŁł"
NAMES = ("Nikola Jokić", "Šarūnas Marčiulionis")


def _glyph_pixels(ch, role="body-bold", size=60):
    """The pixels PIL draws for `ch` with the font file `draw_text` would pick."""
    from PIL import Image, ImageDraw

    im = Image.new("L", (160, 160), 0)
    ImageDraw.Draw(im).text((20, 20), ch, font=theme.font_for_char(role, size, ch), fill=255)
    return im.tobytes()


class ThemeTokenTests(SimpleTestCase):
    def test_tokens_match_the_site_dark_theme(self):
        css = (REPO / "src" / "styles" / "theme.css").read_text(encoding="utf-8")
        root = css[css.index(":root {"):css.index(".light {")]
        expected = {
            "--bg": theme.BG, "--bg2": theme.BG2, "--surface": theme.SURFACE, "--surface2": theme.SURFACE2,
            "--surface3": theme.SURFACE3, "--text": theme.TEXT, "--muted": theme.MUTED, "--brand": theme.BRAND,
            "--brand2": theme.BRAND2, "--brand-deep": theme.BRAND_DEEP, "--good": theme.GOOD, "--bad": theme.BAD,
        }
        for token, value in expected.items():
            self.assertRegex(root, rf"{re.escape(token)}:\s*{re.escape(value)};", token)

    def test_size_is_a_1080x1920_reel(self):
        self.assertEqual((theme.WIDTH, theme.HEIGHT, theme.FPS), (1080, 1920, 30))

    def test_missing_font_folder_raises(self):
        with override_settings(BASE_DIR="/nonexistent/backend"):
            with self.assertRaises(ImproperlyConfigured):
                theme.fonts_dir()


class AccentedGlyphTests(SimpleTestCase):
    def test_each_accented_glyph_draws_something_other_than_the_notdef_box(self):
        notdef = _glyph_pixels("")
        for ch in ACCENTED:
            self.assertNotEqual(_glyph_pixels(ch), notdef, ch)
        for role in ("display", "body", "body-semibold", "body-bold"):
            for ch in "ćšūč":
                self.assertNotEqual(_glyph_pixels(ch, role), _glyph_pixels("", role), (role, ch))

    def test_the_latin_file_alone_would_fail_on_these_glyphs(self):
        # The reason draw_text splits runs: the -latin file has no S-caron.
        notdef = _glyph_pixels("")
        from PIL import Image, ImageDraw

        im = Image.new("L", (160, 160), 0)
        ImageDraw.Draw(im).text((20, 20), "Š", font=theme.font("body-bold", 60), fill=255)
        self.assertEqual(im.tobytes(), notdef)

    def test_draw_text_renders_accented_names_without_boxes(self):
        from PIL import Image, ImageDraw

        for name in NAMES:
            plain = Image.new("L", (900, 120), 0)
            width = theme.draw_text(ImageDraw.Draw(plain), (10, 10), name, "body-bold", 60, 255)
            # The same name with every accented letter swapped for the missing-glyph box differs.
            broken = Image.new("L", (900, 120), 0)
            boxed = "".join("" if ord(c) > 0x7F and c in ACCENTED + "ć" else c for c in name)
            theme.draw_text(ImageDraw.Draw(broken), (10, 10), boxed, "body-bold", 60, 255)
            self.assertNotEqual(plain.tobytes(), broken.tobytes(), name)
            self.assertGreater(width, 100)
            self.assertAlmostEqual(width, theme.text_width(name, "body-bold", 60), places=3)

    def test_anchor_middle_and_right_shift_by_the_width(self):
        from PIL import Image, ImageDraw

        def ink_box(anchor):
            im = Image.new("L", (800, 120), 0)
            theme.draw_text(ImageDraw.Draw(im), (400, 20), "Nikola Jokić", "body-bold", 50, 255, anchor)
            return im.getbbox()

        left, mid, right = ink_box("la"), ink_box("ma"), ink_box("ra")
        self.assertGreaterEqual(left[0], 399)
        self.assertLess(mid[0], 400)
        self.assertGreater(mid[2], 400)
        self.assertLessEqual(right[2], 401)

    def test_runs_split_where_the_site_switches_font_file(self):
        self.assertEqual(theme._runs("Jokić"), [("latin", "Joki"), ("latin-ext", "ć")])
        self.assertEqual(theme._runs("Doncic"), [("latin", "Doncic")])
        self.assertEqual(theme._runs("é·Š"), [("latin", "é·"), ("latin-ext", "Š")])


class TeamAbbrTests(SimpleTestCase):
    """social/team_abbr.json must equal TEAM_ABBR in src/constants/teamAbbr.ts."""

    def test_json_matches_the_site_map(self):
        ts = (REPO / "src" / "constants" / "teamAbbr.ts").read_text(encoding="utf-8")
        site = dict(re.findall(r'^\s*"([^"]+)":\s*"([A-Z]{2,3})"', ts, re.M))
        with open(Path(theme.__file__).with_name("team_abbr.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), site)
        self.assertGreater(len(site), 60)

    def test_every_curated_code_of_a_current_franchise_has_team_colours(self):
        with open(Path(theme.__file__).with_name("team_abbr.json"), encoding="utf-8") as f:
            codes = set(json.load(f).values())
        for code in sorted(codes):
            if code in theme.DEFUNCT:
                self.assertEqual(theme.team_colors(code), theme.NEUTRAL_BADGE, code)
            else:
                self.assertNotEqual(theme.team_colors(code), theme.NEUTRAL_BADGE, code)

    def test_washington_bullets_and_kansas_city_omaha_take_their_franchise_colours(self):
        self.assertEqual(theme.team_colors("WSB"), theme.team_colors("WAS"))
        self.assertEqual(theme.team_colors("KCO"), theme.team_colors("SAC"))

    def test_baltimore_takes_the_washington_colours_only_as_the_later_club(self):
        self.assertEqual(theme.team_colors("BAL", "1970-71"), theme.team_colors("WAS"))
        self.assertEqual(theme.team_colors("BAL", "1963-64"), theme.team_colors("WAS"))
        for season in ("1947-48", "1952-53", "1953-54", None):
            self.assertEqual(theme.team_colors("BAL", season), theme.NEUTRAL_BADGE, season)

    def test_abbr_for(self):
        self.assertEqual(theme.abbr_for("San Antonio Spurs", "SAN"), "SAS")
        self.assertEqual(theme.abbr_for("Nobody", "NWN"), "NWN")
        self.assertIsNone(theme.abbr_for("Nobody"))


class MvpRevealLineTests(SimpleTestCase):
    def test_the_longest_mvp_team_fits_on_one_line_at_the_reveal_size(self):
        rows = list(sources._file_rows("mvp")) + load_fixture()["mvps"]
        teams = {r["team"] for r in rows if sources._usable("mvp", r)}
        longest = max(teams, key=lambda t: theme.text_width(t, "display", 56))
        for team in (longest, *teams):
            lines, size = render.fit_text(team, "display", 56, render.CONTENT_W, max_lines=1)
            self.assertEqual((len(lines), size), (1, 56), team)

    def test_no_reveal_line_starts_with_the_separator(self):
        for r in load_fixture()["mvps"]:
            item = {"kind": "mvp", "source_game": "mvps", "source_qid": r["season"], "row": r}
            line = S.build_script(item, load_fixture()["mvps"], "s")["reveal_line"]
            self.assertFalse(line.lstrip().startswith("·"))
            self.assertEqual(line, r["team"])


class TeamColourTests(SimpleTestCase):
    """social/team_colors.json must equal the site's table: `nbaTeamColors` (name -> primary, secondary) keyed
    through `TEAM_ABBR` (name -> abbreviation)."""

    def site_table(self):
        colors = (REPO / "src" / "constants" / "nbaTeamColors.tsx").read_text(encoding="utf-8")
        abbrs = (REPO / "src" / "constants" / "teamAbbr.ts").read_text(encoding="utf-8")
        by_name = {
            name: [primary.upper(), secondary.upper()]
            for name, primary, secondary in re.findall(
                r'"([^"]+)":\s*\{\s*primary:\s*"(#[0-9A-Fa-f]{6})",\s*secondary:\s*"(#[0-9A-Fa-f]{6})"', colors
            )
        }
        abbr_of = dict(re.findall(r'^\s*"([^"]+)":\s*"([A-Z]{2,3})"', abbrs, re.M))
        return {abbr_of[name]: pair for name, pair in by_name.items()}

    def test_the_site_table_parses(self):
        self.assertEqual(len(self.site_table()), 30)

    def test_json_matches_the_site_colours(self):
        site = self.site_table()
        with open(Path(theme.__file__).with_name("team_colors.json"), encoding="utf-8") as f:
            ours = {abbr: [c.upper() for c in pair] for abbr, pair in json.load(f).items()}
        self.assertEqual(ours, site)

    def test_team_colors_lookup(self):
        self.assertEqual(theme.team_colors("LAL"), ("#552583", "#FDB927"))
        self.assertEqual(theme.team_colors("lal"), ("#552583", "#FDB927"))

    def test_data_codes_resolve_to_the_franchise_and_unknown_is_neutral(self):
        self.assertEqual(theme.team_colors("GOS"), theme.team_colors("GSW"))
        self.assertEqual(theme.team_colors("PHL"), theme.team_colors("PHI"))
        for unknown in ("XYZ", "", None, "AND"):
            self.assertEqual(theme.team_colors(unknown), theme.NEUTRAL_BADGE)

    def test_every_alias_points_at_a_current_team(self):
        table = theme._team_table()
        for old, current in theme.ABBR_ALIASES.items():
            self.assertIn(current, table, old)


# --- renderer -------------------------------------------------------------------------------------
GOOD_RGB = tuple(int(theme.GOOD[i:i + 2], 16) for i in (1, 3, 5))
HAS_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def _rows(kind):
    raw = load_fixture()["mvps" if kind == "mvp" else "playoff"]
    return sorted((sources._without_logos(r) for r in raw if sources._usable(kind, r)), key=lambda r: sources.qid_of(kind, r))


def _script(kind, pick=None):
    rows = _rows(kind)
    row = next(r for r in rows if pick(r)) if pick else rows[0]
    item = {"kind": kind, "source_game": sources.SOURCE_GAME[kind], "source_qid": sources.qid_of(kind, row), "row": row}
    return S.build_script(item, rows, "2026-W52")


def jokic_script():
    return _script("mvp", lambda r: r["season"] == "2020-21")


def _has_good(im, box=None):
    region = im.crop(box) if box else im
    colors = region.getcolors(maxcolors=region.width * region.height) or []
    return any(rgb == GOOD_RGB for _, rgb in colors)


class RenderFrameTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.scripts = {"mvp": jokic_script(), "series-winner": _script("series-winner")}

    def test_frames_are_1080x1920_rgb(self):
        for sc in self.scripts.values():
            im = render.render_frame(sc, 6.0)
            self.assertEqual((im.size, im.mode), ((1080, 1920), "RGB"))

    def test_the_whole_video_fits_in_30_seconds(self):
        for sc in self.scripts.values():
            self.assertLessEqual(render.duration_of(sc), 30)
            self.assertEqual(render.duration_of(sc), 14.0)

    def test_frame_0_is_a_cover_with_the_header_and_the_question_in_full(self):
        for kind, sc in self.scripts.items():
            first, settled = render.render_frame(sc, 0), render.render_frame(sc, 2.5)
            top = (0, 0, render.W, render.QUESTION_TOP + render.QUESTION_H)
            self.assertEqual(first.crop(top).tobytes(), settled.crop(top).tobytes(), kind)
            empty = render.Renderer(sc).background().convert("RGB")
            for y0, y1 in ((250, 330), (render.QUESTION_TOP, render.QUESTION_TOP + render.QUESTION_H)):
                box = (0, y0, render.W, y1)
                self.assertNotEqual(first.crop(box).tobytes(), empty.crop(box).tobytes(), (kind, y0))

    def test_everything_at_rest_stays_in_the_area_the_reels_interface_leaves_free(self):
        from PIL import ImageChops

        self.assertEqual(render.SAFE_BOX, (65, 269, 1015, 1248))
        for kind, sc in self.scripts.items():
            empty = render.Renderer(sc).background().convert("RGB")
            for t in (0, 2.5, 5.0, 10.0, 13.5):  # one moment of each scene with its motion finished
                x0, y0, x1, y1 = ImageChops.difference(render.render_frame(sc, t), empty).getbbox()
                self.assertGreaterEqual(x0, render.SAFE_BOX[0], (kind, t))
                self.assertGreaterEqual(y0, render.SAFE_BOX[1], (kind, t))
                self.assertLessEqual(x1, render.SAFE_BOX[2], (kind, t))
                self.assertLessEqual(y1, render.SAFE_BOX[3], (kind, t))

    def test_the_1970_71_finals_badges_are_both_in_colour(self):
        row = next(r for r in sources._file_rows("series-winner") if r["match_id"] == "1970-71-1610612749-1610612764")
        item = {"kind": "series-winner", "source_game": "playoff", "source_qid": row["match_id"], "row": row}
        sc = S.build_script(item, [row], "s")
        self.assertEqual({o["abbr"] for o in sc["options"]}, {"MIL", "BAL"})
        im = render.render_frame(sc, 5.0)
        for option, box in zip(sc["options"], render.option_boxes(sc)):
            team = {"BAL": "WAS"}.get(option["abbr"], option["abbr"])
            colours = {rgb for _, rgb in im.crop(box).getcolors(maxcolors=1080 * 1920)}
            for colour in theme.team_colors(team):
                self.assertIn(render._rgb(colour), colours, option["abbr"])

    def test_the_winning_card_stays_solid_while_it_turns_green(self):
        sc = self.scripts["mvp"]
        x0, y0, x1, y1 = render.option_boxes(sc)[sc["answer_index"]]
        inside = (x1 - 60, (y0 + y1) // 2)  # card surface, right of the name
        surface, soft = render._rgb(theme.SURFACE2), render._rgb(render._over(theme.GOOD_SOFT, theme.SURFACE2))
        for t in (8.0, 8.04, 8.1, 8.2):
            for got, a, b in zip(render.render_frame(sc, t).getpixel(inside), surface, soft):
                self.assertTrue(min(a, b) - 1 <= got <= max(a, b) + 1, (t, got, a, b))

    def test_the_glow_has_no_step(self):
        from PIL import ImageStat

        bg = render.Renderer(self.scripts["mvp"]).background().convert("RGB")
        rows = [ImageStat.Stat(bg.crop((340, y, 740, y + 16))).mean[0] for y in range(0, 1920, 16)]
        self.assertTrue(all(abs(a - b) < 1.5 for a, b in zip(rows, rows[1:])), rows)
        self.assertAlmostEqual(rows[-1], render._rgb(theme.BG)[0], delta=0.5)

    def test_no_good_colour_anywhere_before_the_reveal(self):
        for kind, sc in self.scripts.items():
            reveal = next(s["start"] for s in sc["scenes"] if s["name"] == "reveal")
            for t in (0, 0.3, 2.5, 4.0, 6.0, reveal - 0.01):
                self.assertFalse(_has_good(render.render_frame(sc, t)), (kind, t))

    def test_the_correct_card_carries_the_good_colour_after_the_reveal(self):
        for kind, sc in self.scripts.items():
            im = render.render_frame(sc, 10.5)
            boxes = render.option_boxes(sc)
            self.assertEqual(len(boxes), len(sc["options"]))
            for i, box in enumerate(boxes):
                self.assertEqual(_has_good(im, box), i == sc["answer_index"], (kind, i))

    def test_the_other_cards_dim_at_the_reveal(self):
        sc = self.scripts["mvp"]
        wrong = next(i for i in range(len(sc["options"])) if i != sc["answer_index"])
        before, after = render.render_frame(sc, 7.9), render.render_frame(sc, 10.5)
        box = render.option_boxes(sc)[wrong]
        bright = lambda im: sum(im.crop(box).convert("L").getdata())
        self.assertLess(bright(after), bright(before) * 0.75)

    def test_the_countdown_digit_changes(self):
        sc = self.scripts["mvp"]
        box = render.Renderer(sc).countdown_box()
        early, late = render.render_frame(sc, 3.5).crop(box), render.render_frame(sc, 7.5).crop(box)
        self.assertNotEqual(early.tobytes(), late.tobytes())
        # The ring is not drawn before the countdown starts.
        self.assertEqual(render.render_frame(sc, 2.5).crop(box).tobytes(), render.Renderer(sc).background().convert("RGB").crop(box).tobytes())

    def test_the_ring_stands_halfway_between_the_question_and_the_cards(self):
        from PIL import ImageChops

        gaps = {}
        for kind, sc in self.scripts.items():  # a one-line question (mvp) and a two-line one (series-winner)
            empty = render.Renderer(sc).background().convert("RGB")
            before, counting = render.render_frame(sc, 2.5), render.render_frame(sc, 5.0)
            block = (0, render.QUESTION_TOP, render.W, render.OPTIONS_TOP)
            question_bottom = render.QUESTION_TOP + ImageChops.difference(before.crop(block), empty.crop(block)).getbbox()[3]
            _, ring_top, _, ring_bottom = ImageChops.difference(before, counting).getbbox()
            above, below = ring_top - question_bottom, render.OPTIONS_TOP - ring_bottom
            self.assertLessEqual(abs(above - below), 2, (kind, above, below))
            gaps[kind] = above
        self.assertGreater(gaps["series-winner"], 20)
        self.assertGreater(gaps["mvp"], gaps["series-winner"])

    def test_the_ring_fades_out_in_place_at_the_reveal(self):
        for kind, sc in self.scripts.items():
            r = render.Renderer(sc)
            x0, y0, x1, y1 = r.countdown_box()
            on_ring = ((x0 + x1) // 2, y0 + render.RING_W)  # the top of the ring's track, clear of the reveal line
            empty = r.background().convert("RGB").getpixel(on_ring)[2]
            level = [r.frame(t).getpixel(on_ring)[2] - empty for t in (8.0, 8.05, 8.1, 8.25)]
            self.assertGreater(level[0], level[1], kind)
            self.assertGreater(level[1], level[2], kind)
            self.assertEqual(level[3], 0, kind)

    def test_the_reveal_line_fades_out_where_it_stands(self):
        for kind, sc in self.scripts.items():
            r = render.Renderer(sc)
            with mock.patch.object(r, "reveal_line", return_value=render._layer(render.W, 176)):
                without = {t: r.frame(t) for t in (10.5, 11.08)}
            from PIL import ImageChops

            rest, leaving = (ImageChops.difference(r.frame(t), without[t]).getbbox() for t in (10.5, 11.08))
            self.assertLessEqual(abs(rest[1] - leaving[1]), 1, kind)
            self.assertLessEqual(abs(rest[3] - leaving[3]), 1, kind)

    def test_the_closing_screen_has_the_wordmark_in_place_and_no_small_title(self):
        for kind, sc in self.scripts.items():
            quiz, end = render.render_frame(sc, 5.0), render.render_frame(sc, 13.5)
            empty = render.Renderer(sc).background().convert("RGB")
            wordmark, small = (0, 250, render.W, 345), (0, 350, render.W, render.QUESTION_TOP)
            self.assertEqual(quiz.crop(wordmark).tobytes(), end.crop(wordmark).tobytes(), kind)
            self.assertNotEqual(quiz.crop(small).tobytes(), empty.crop(small).tobytes(), kind)
            self.assertEqual(end.crop(small).tobytes(), empty.crop(small).tobytes(), kind)

    def test_render_frame_is_deterministic(self):
        sc = self.scripts["series-winner"]
        self.assertEqual(render.render_frame(sc, 6.2).tobytes(), render.render_frame(sc, 6.2).tobytes())

    def test_the_call_to_action_replaces_the_quiz(self):
        sc = self.scripts["mvp"]
        end = render.render_frame(sc, 13.5)
        self.assertFalse(_has_good(end))
        # swishquest.com sits in a brand-colour pill.
        brand = tuple(int(theme.BRAND[i:i + 2], 16) for i in (1, 3, 5))
        self.assertIn(brand, {rgb for _, rgb in end.getcolors(maxcolors=1080 * 1920)})

    def test_the_renderer_has_no_image_or_network_input(self):
        source = Path(render.__file__).read_text(encoding="utf-8")
        for banned in ("Image.open", "urlopen", "requests", "http"):
            self.assertNotIn(banned, source)


class FitTextTests(SimpleTestCase):
    def test_short_text_keeps_its_size_on_one_line(self):
        self.assertEqual(render.fit_text("James Harden", "body-bold", 52, 700), (["James Harden"], 52))

    def test_long_text_shrinks_or_wraps_and_fits(self):
        for text, max_w in (("Giannis Antetokounmpo", 500), ("Ft. Wayne Zollner Pistons", 370),
                            ("1953-54 Division Round Robin: who won the series?", 900)):
            lines, size = render.fit_text(text, "body-bold", 52, max_w)
            self.assertLessEqual(len(lines), 2)
            self.assertEqual(" ".join(lines), text)
            self.assertGreaterEqual(size, int(52 * render.MIN_SCALE))
            for line in lines:
                self.assertLessEqual(theme.text_width(line, "body-bold", size), max_w)

    def test_a_single_word_never_wraps(self):
        lines, size = render.fit_text("Antetokounmpo", "display", 80, 200, max_lines=2)
        self.assertEqual(lines, ["Antetokounmpo"])
        self.assertLessEqual(theme.text_width("Antetokounmpo", "display", size), 200)


class BadgeContrastTests(SimpleTestCase):
    """Some team colours vanish on the dark card (Nets #000000, a black ring): every badge's edge and its
    abbreviation must still read, on the idle card and on the revealed one."""

    CARDS = (theme.SURFACE2, render._over(theme.GOOD_SOFT, theme.SURFACE2))

    def test_every_badge_edge_stands_out_from_the_card(self):
        for abbr in [*theme._team_table(), "XYZ"]:
            for card in self.CARDS:
                fill, ring, outline, _ = render.badge_style(abbr, card)
                edge = max(render.contrast(ring, card), render.contrast(outline, card) if outline else 0)
                self.assertGreaterEqual(edge, 2.0, (abbr, card))

    def test_every_abbreviation_reads_on_its_fill(self):
        for abbr in [*theme._team_table(), "XYZ"]:
            fill, _, _, text = render.badge_style(abbr)
            self.assertGreaterEqual(render.contrast(text, fill), 3.0, abbr)

    def test_nets_black_badge_keeps_its_white_ring_and_light_text(self):
        fill, ring, outline, text = render.badge_style("BKN")
        self.assertEqual((fill, ring, outline, text), ("#000000", "#FFFFFF", None, theme.TEXT))

    def test_a_black_ring_gets_an_outline(self):
        self.assertIsNotNone(render.badge_style("CHI")[2])


@skipUnless(HAS_FFMPEG, "ffmpeg and ffprobe are not installed")
class RenderVideoTests(SimpleTestCase):
    def test_a_rendered_video_is_a_1080x1920_h264_reel_with_a_silent_track(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "jokic.mp4")
            render.render_video(jokic_script(), path, fps=5)
            info = render.probe(path)
            self.assertEqual((info["width"], info["height"]), (1080, 1920))
            self.assertEqual((info["vcodec"], info["pix_fmt"]), ("h264", "yuv420p"))
            self.assertTrue(info["has_audio"])
            self.assertGreaterEqual(info["duration"], 13.5)
            self.assertLessEqual(info["duration"], 30)
            self.assertLess(os.path.getsize(path), 8 * 1024 * 1024)

    def test_probe_of_a_non_video_raises(self):
        with tempfile.NamedTemporaryFile(suffix=".mp4") as f:
            f.write(b"not a video")
            f.flush()
            with self.assertRaises(render.RenderError):
                render.probe(f.name)


class MissingFfmpegTests(SimpleTestCase):
    def test_render_video_without_ffmpeg_raises_render_error(self):
        with mock.patch("trivia.social.render.shutil.which", return_value=None):
            with self.assertRaises(render.RenderError):
                render.render_video(jokic_script(), os.path.join(tempfile.gettempdir(), "never.mp4"))
