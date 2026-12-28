"""Draw a draft's script as a 1080x1920 reel: Pillow frames piped to ffmpeg, then checked with ffprobe.

The renderer has no image input: it draws rectangles, arcs and text in the site's dark theme
(`theme.py`), so no logo or photo can reach a frame. Timeline (from `script["scenes"]`):
question (complete from frame 0, the likely cover; a career video adds its teams one by one), countdown (a ring that empties from 5 to 1), reveal (the correct card turns the good
colour, the others dim to 40 %, the ring fades and `reveal_line` takes its place), cta (wordmark, game title,
swishquest.com).

The layout keeps everything at rest inside `SAFE_BOX`: out of the top 14 %, the bottom 35 % and 6 % of each
side, where the Reels and TikTok interface (account, caption, buttons) covers the video. A `career` script lists
the player's teams one by one as its option rows; none of them is an answer, the reveal line is.
"""
import json
import math
import random
import shutil
import subprocess
import tempfile

import audio
import theme

W, H = theme.WIDTH, theme.HEIGHT
MARGIN = 90
CONTENT_W = W - 2 * MARGIN
MIN_SCALE = 0.6      # text shrinks to 60 % of its size before it wraps
SHRINK_STEP = 4      # px
EASE_IN = 0.4        # s, the call to action's ease
GLOW = 0.16          # the brand glow's share at its centre
NOISE = 3            # levels, the width of the noise that hides the glow's steps
CARD_EASE = 0.35     # s, one option card's ease
CARD_STAGGER = 0.15  # s between two cards
FADE = 0.25          # s, cross-fades (reveal state, cta)

# (x0, y0, x1, y1) the Reels interface leaves free.
SAFE_BOX = (math.ceil(W * 0.06), math.ceil(H * 0.14), math.floor(W * 0.94), math.floor(H * 0.65))
# Layout (px). The header, the question block, the options; the ring and later the reveal line stand halfway
# between the question's last line and the options (`Renderer.slot_cy`).
WORDMARK_Y = 300
QUESTION_TOP, QUESTION_H = 414, 146
RING_R, RING_W = 74, 14
OPTIONS_TOP = 758
MVP_CARD_H, MVP_GAP = 110, 16
CAREER_ROW_H, CAREER_GAP = 88, 10
CAREER_STAGGER = 0.9  # s between two teams, so each one can be read
SERIES_CARD_W, SERIES_CARD_H, SERIES_GAP = 420, 486, 60
CTA_TOP = 700
BADGE_R, BADGE_RING = 128, 14

_DARK_TEXT = "#101010"


class RenderError(RuntimeError):
    """The video could not be encoded or probed (ffmpeg missing, a failed encode, an unreadable file)."""


# --- small helpers -------------------------------------------------------------------------------
def _rgb(color):
    color = color.lstrip("#")
    return tuple(int(color[i:i + 2], 16) for i in (0, 2, 4))


def _rgba(color, alpha=255):
    return color if isinstance(color, tuple) and len(color) == 4 else (*_rgb(color), alpha)


def _over(top, bottom):
    """An RGBA token composited over an opaque colour, as an opaque hex colour."""
    r, g, b, a = top
    br, bg, bb = _rgb(bottom)
    k = a / 255
    return "#%02x%02x%02x" % (round(r * k + br * (1 - k)), round(g * k + bg * (1 - k)), round(b * k + bb * (1 - k)))


def _luminance(color):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b = _rgb(color)
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b):
    """WCAG contrast ratio of two opaque colours (1 to 21)."""
    la, lb = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def _ease(x):
    """easeOutCubic on 0..1, clamped."""
    x = min(max(x, 0.0), 1.0)
    return 1 - (1 - x) ** 3


def _progress(t, start, length):
    return _ease((t - start) / length) if length > 0 else float(t >= start)


def _scenes(script):
    return {s["name"]: (float(s["start"]), float(s["end"])) for s in script["scenes"]}


def duration_of(script):
    return max(float(s["end"]) for s in script["scenes"])


# --- text fitting --------------------------------------------------------------------------------
def _two_lines(words, role, size):
    """The split of `words` into two lines whose wider line is narrowest."""
    best = None
    for i in range(1, len(words)):
        lines = [" ".join(words[:i]), " ".join(words[i:])]
        widest = max(theme.text_width(line, role, size) for line in lines)
        if best is None or widest < best[0]:
            best = (widest, lines)
    return best


def fit_text(text, role, size, max_w, max_lines=2):
    """(lines, size): the text shrinks in 4 px steps down to 60 % of `size`, and at each size one line is
    tried first, then two balanced lines (so a long name wraps at a readable size instead of shrinking to
    the floor on one line); if even two lines at 60 % overflow, they shrink further until they fit."""
    floor = max(int(size * MIN_SCALE), 1)
    sizes = list(range(int(size), floor - 1, -SHRINK_STEP))
    words = text.split()
    wrap = max_lines >= 2 and len(words) >= 2
    for s in sizes:
        if theme.text_width(text, role, s) <= max_w:
            return [text], s
        if wrap:
            widest, lines = _two_lines(words, role, s)
            if widest <= max_w:
                return lines, s
    if not wrap:
        s = floor
        while s > 8 and theme.text_width(text, role, s) > max_w:
            s -= 2
        return [text], s
    s = floor
    while s > 8:
        widest, lines = _two_lines(words, role, s)
        if widest <= max_w:
            return lines, s
        s -= 2
    return _two_lines(words, role, s)[1], s


def _draw_block(draw, cx, top, height, text, role, size, fill, max_w, max_lines=2, line_gap=1.18):
    """Draw `text` fitted to `max_w`, centred on `cx` and vertically inside [top, top + height]."""
    lines, s = fit_text(text, role, size, max_w, max_lines)
    step = s * line_gap
    y = top + height / 2 - step * (len(lines) - 1) / 2
    for line in lines:
        theme.draw_text(draw, (cx, y), line, role, s, fill, anchor="mm")
        y += step
    return lines, s


# --- layers --------------------------------------------------------------------------------------
def _layer(w, h):
    from PIL import Image

    return Image.new("RGBA", (int(w), int(h)), (0, 0, 0, 0))


def _with_opacity(layer, opacity):
    if opacity >= 0.999:
        return layer
    out = layer.copy()
    out.putalpha(layer.getchannel("A").point(lambda v: round(v * opacity)))
    return out


def option_boxes(script):
    """[(x0, y0, x1, y1)] of each option card at rest, in option order (also used by the tests)."""
    n = len(script["options"])
    if script["kind"] == "series-winner":
        total = n * SERIES_CARD_W + (n - 1) * SERIES_GAP
        x0 = (W - total) // 2
        return [
            (x0 + i * (SERIES_CARD_W + SERIES_GAP), OPTIONS_TOP,
             x0 + i * (SERIES_CARD_W + SERIES_GAP) + SERIES_CARD_W, OPTIONS_TOP + SERIES_CARD_H)
            for i in range(n)
        ]
    if script["kind"] == "career":
        return [(MARGIN, y, W - MARGIN, y + CAREER_ROW_H) for y in (OPTIONS_TOP + i * (CAREER_ROW_H + CAREER_GAP) for i in range(n))]
    return [
        (MARGIN, OPTIONS_TOP + i * (MVP_CARD_H + MVP_GAP), W - MARGIN, OPTIONS_TOP + i * (MVP_CARD_H + MVP_GAP) + MVP_CARD_H)
        for i in range(n)
    ]


def badge_style(abbr, card=theme.SURFACE2, season=None):
    """(fill, ring, outline or None, text colour) of a team badge on a card; `season` as in `theme.team_colors`.

    Several team colours all but vanish on the dark card (Nets #000000, Nuggets #0E2240, a black ring):
    when the ring does not stand out from the card (contrast under 2), a light outline is drawn around
    it, so the badge's edge always reads; the abbreviation takes whichever of the light or dark text
    reads better on the fill."""
    fill, ring = theme.team_colors(abbr, season)
    outline = theme.MUTED if contrast(ring, card) < 2.0 else None
    text = theme.TEXT if contrast(theme.TEXT, fill) >= contrast(_DARK_TEXT, fill) else _DARK_TEXT
    return fill, ring, outline, text


class Renderer:
    """Draws the frames of one script; the layers that do not change inside a scene are cached."""

    def __init__(self, script):
        self.script = script
        self.scenes = _scenes(script)
        self.boxes = option_boxes(script)
        self._cache = {}

    def _cached(self, key, build):
        if key not in self._cache:
            self._cache[key] = build()
        return self._cache[key]

    # Static layers ----------------------------------------------------------------------------
    def background(self):
        def build():
            from PIL import Image, ImageMath

            # A faint brand glow falling off from the middle of the top edge (no image input). It is computed in
            # floats and rounded with seeded noise: 8-bit steps this small would otherwise show as bands. The noise
            # is 2x2 px and different per channel, or the video's half-size colour planes would lose it.
            small = Image.radial_gradient("L")
            edge = small.getpixel((small.width // 2, 0))  # its value where the ellipse meets the image's side
            gw, gh = 2 * W, 2 * H
            distance = small.convert("F").resize((gw, gh), Image.Resampling.BICUBIC).crop((W // 2, H, W // 2 + W, gh))
            rng = random.Random(0)

            def channel(base, brand):
                noise = Image.frombytes("L", (W // 2, H // 2), rng.randbytes(W * H // 4))
                noise = noise.resize((W, H), Image.Resampling.NEAREST).convert("F")

                def mix(a):
                    near = a["max"](1 - a["d"] / edge, 0)
                    return a["convert"](a["n"] * NOISE / 256 + (1 - NOISE) / 2 + base + (brand - base) * GLOW * near * near * near, "L")

                return ImageMath.lambda_eval(mix, d=distance, n=noise)

            bands = [channel(b, t) for b, t in zip(_rgb(theme.BG), _rgb(theme.BRAND))]
            return Image.merge("RGB", bands).convert("RGBA")

        return self._cached("bg", build)

    def header(self):
        """The wordmark on a transparent layer, 220 px tall, positioned by its top edge."""
        def build():
            from PIL import ImageDraw

            layer = _layer(W, 220)
            d = ImageDraw.Draw(layer)
            swish, quest = "Swish ", "Quest"
            size = 76
            total = theme.text_width(swish + quest, "display", size)
            x = (W - total) / 2
            x += theme.draw_text(d, (x, 50), swish, "display", size, _rgba(theme.TEXT), anchor="lm")
            theme.draw_text(d, (x, 50), quest, "display", size, _rgba(theme.BRAND), anchor="lm")
            return layer

        return self._cached("header", build)

    def subtitle(self):
        """The small game title under the wordmark, on a layer placed like the header's; it leaves with the quiz."""
        def build():
            from PIL import ImageDraw

            layer = _layer(W, 220)
            _draw_block(ImageDraw.Draw(layer), W / 2, 92, 60, self.script["title"].upper(), "body-semibold", 38,
                        _rgba(theme.MUTED), CONTENT_W, max_lines=1)
            return layer

        return self._cached("subtitle", build)

    def question(self):
        def build():
            from PIL import ImageDraw

            layer = _layer(W, QUESTION_H)
            _draw_block(ImageDraw.Draw(layer), W / 2, 0, QUESTION_H, self.script["question"], "display", 60,
                        _rgba(theme.TEXT), CONTENT_W)
            return layer

        return self._cached("question", build)

    def slot_cy(self):
        """The centre of the ring and of the reveal line: halfway between the question's last line and the options."""
        question_bottom = QUESTION_TOP + self.question().getbbox()[3]
        return (question_bottom + OPTIONS_TOP) // 2

    def countdown_box(self):
        """The ring's square (x0, y0, x1, y1), digit included."""
        r, cy = RING_R + RING_W, self.slot_cy()
        return (W // 2 - r, cy - r, W // 2 + r, cy + r)

    def card(self, i, state):
        """Option `i` as a layer in `state` ("idle" or "correct")."""
        return self._cached(("card", i, state), lambda: self._build_card(i, state))

    def _build_card(self, i, state):
        from PIL import ImageDraw

        x0, y0, x1, y1 = self.boxes[i]
        w, h = x1 - x0, y1 - y0
        layer = _layer(w, h)
        d = ImageDraw.Draw(layer)
        correct = state == "correct"
        fill = _over(theme.GOOD_SOFT, theme.SURFACE2) if correct else theme.SURFACE2
        border = _rgba(theme.GOOD) if correct else _rgba(_over(theme.LINE2, theme.SURFACE2))
        d.rounded_rectangle((0, 0, w - 1, h - 1), radius=28, fill=_rgba(fill), outline=border, width=6 if correct else 3)
        option = self.script["options"][i]
        if self.script["kind"] == "series-winner":
            self._draw_badge(d, w / 2, 36 + BADGE_R, option.get("abbr"), fill)
            top = 36 + 2 * BADGE_R + 24
            _draw_block(d, w / 2, top, h - top - 24, option["label"], "body-bold", 44, _rgba(theme.TEXT), w - 50)
        elif self.script["kind"] == "career":
            self._draw_badge(d, 70, h / 2, option.get("abbr"), fill, radius=34, ring_w=5, size=26)
            years = option["years"]
            years_w = theme.text_width(years, "body-semibold", 36)
            theme.draw_text(d, (w - 32, h / 2), years, "body-semibold", 36, _rgba(theme.MUTED), anchor="rm")
            lines, s = fit_text(option["label"], "body-bold", 42, w - 128 - years_w - 60, max_lines=1)
            theme.draw_text(d, (128, h / 2), lines[0], "body-bold", s, _rgba(theme.TEXT), anchor="lm")
        else:
            chip_r = 38
            cx, cy = 40 + chip_r, h / 2
            chip_fill = theme.GOOD if correct else theme.SURFACE3
            d.ellipse((cx - chip_r, cy - chip_r, cx + chip_r, cy + chip_r), fill=_rgba(chip_fill))
            letter_fill = _DARK_TEXT if correct else theme.BRAND
            theme.draw_text(d, (cx, cy), "ABCDEFGH"[i], "display", 40, _rgba(letter_fill), anchor="mm")
            left = cx + chip_r + 32
            max_w = w - left - 40
            lines, s = fit_text(option["label"], "body-bold", 52, max_w)
            step = s * 1.12
            y = cy - step * (len(lines) - 1) / 2
            for line in lines:
                theme.draw_text(d, (left, y), line, "body-bold", s, _rgba(theme.TEXT), anchor="lm")
                y += step
        return layer

    def _draw_badge(self, d, cx, cy, abbr, card_fill, radius=BADGE_R, ring_w=BADGE_RING, size=84):
        fill, ring, outline, text = badge_style(abbr, card_fill, self.script.get("context", {}).get("season"))
        if outline:
            r = radius + (5 if radius > 60 else 2)
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=_rgba(outline))
        r = radius
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=_rgba(ring))
        r = radius - ring_w
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=_rgba(fill))
        label = (abbr or "").strip().upper() or "?"
        lines, s = fit_text(label, "display", size, 2 * r - (40 if radius > 60 else 10), max_lines=1)
        theme.draw_text(d, (cx, cy), lines[0], "display", s, _rgba(text), anchor="mm")

    def reveal_line(self):
        def build():
            from PIL import ImageDraw

            layer = _layer(W, 2 * (RING_R + RING_W))
            _draw_block(ImageDraw.Draw(layer), W / 2, 0, layer.height, self.script["reveal_line"], "display", 76 if self.script["kind"] == "career" else 56,
                        _rgba(theme.GOOD), CONTENT_W)
            return layer

        return self._cached("reveal", build)

    def cta(self):
        """The closing screen's centre block: the game title and the call to action in a brand pill."""
        def build():
            from PIL import ImageDraw

            layer = _layer(W, 460)
            d = ImageDraw.Draw(layer)
            _draw_block(d, W / 2, 0, 170, self.script["title"], "display", 80, _rgba(theme.TEXT), CONTENT_W)
            lines, s = fit_text(self.script["cta"], "body-bold", 56, CONTENT_W - 120, max_lines=1)
            tw = theme.text_width(lines[0], "body-bold", s)
            pill_w, pill_h = tw + 120, s + 70
            px0, py0 = (W - pill_w) / 2, 230
            d.rounded_rectangle((px0, py0, px0 + pill_w, py0 + pill_h), radius=pill_h / 2, fill=_rgba(theme.BRAND))
            theme.draw_text(d, (W / 2, py0 + pill_h / 2), lines[0], "body-bold", s, _rgba(_DARK_TEXT), anchor="mm")
            return layer

        return self._cached("cta", build)

    # Dynamic parts ----------------------------------------------------------------------------
    def ring(self, remaining, total):
        """The countdown ring with `remaining` of `total` seconds left: the arc empties, the digit counts down."""
        from PIL import ImageDraw

        size = 2 * (RING_R + RING_W)
        layer = _layer(size, size)
        d = ImageDraw.Draw(layer)
        box = (RING_W / 2, RING_W / 2, size - RING_W / 2, size - RING_W / 2)
        d.ellipse(box, fill=_rgba(theme.SURFACE2), outline=_rgba(_over(theme.LINE2, theme.BG)), width=RING_W)
        frac = max(0.0, min(1.0, remaining / total)) if total > 0 else 0.0
        if frac > 0:
            d.arc(box, start=-90, end=-90 + 360 * frac, fill=_rgba(theme.BRAND), width=RING_W)
        digit = str(max(1, min(int(round(total)), math.ceil(remaining - 1e-9))))
        theme.draw_text(d, (size / 2, size / 2), digit, "display", 84, _rgba(theme.TEXT), anchor="mm")
        return layer

    def frame(self, t):
        """The frame at `t` seconds as an RGB image."""
        sc = self.scenes
        q_start, _ = sc["question"]
        cd_start, cd_end = sc["countdown"]
        rv_start, _ = sc["reveal"]
        cta_start, _ = sc["cta"]

        im = self.background().copy()

        im.alpha_composite(self.header(), dest=(0, WORDMARK_Y - 50))

        # The quiz block fades out as the call to action comes in.
        quiz_alpha = 1 - _progress(t, cta_start, FADE)
        if quiz_alpha > 0:
            im.alpha_composite(_with_opacity(self.subtitle(), quiz_alpha), dest=(0, WORDMARK_Y - 50))
            im.alpha_composite(_with_opacity(self.question(), quiz_alpha), dest=(0, QUESTION_TOP))
            career = self.script["kind"] == "career"
            stagger = CAREER_STAGGER if career else CARD_STAGGER
            # Frame 0 is the likely cover: a career video opens with its first team standing, the others with every card.
            cards_start = q_start - CARD_EASE - (0 if career else stagger * len(self.boxes))
            reveal = t >= rv_start
            mix = _progress(t, rv_start, FADE) if reveal else 0.0
            for i, (x0, y0, _, _) in enumerate(self.boxes):
                c_in = _progress(t, cards_start + i * stagger, CARD_EASE)
                if c_in <= 0:
                    continue
                dy = int((1 - c_in) * 40)
                if i == self.script["answer_index"] and reveal:
                    layer, alpha = self.card(i, "correct"), mix * quiz_alpha
                    if mix < 1:  # the idle card stays solid under the green one
                        im.alpha_composite(_with_opacity(self.card(i, "idle"), quiz_alpha), dest=(x0, y0 + dy))
                else:
                    dim = 1 if career else 1 - 0.6 * mix
                    layer, alpha = self.card(i, "idle"), c_in * dim * quiz_alpha
                im.alpha_composite(_with_opacity(layer, alpha), dest=(x0, y0 + dy))

            # Countdown ring, then the reveal line in its slot; the ring is all but gone when the line starts.
            if t >= cd_start and mix < 1:
                ring = self.ring(max(cd_end - t, 0), cd_end - cd_start)
                x0, y0, _, _ = self.countdown_box()
                im.alpha_composite(_with_opacity(ring, _progress(t, cd_start, 0.2) * (1 - mix)), dest=(x0, y0))
            if reveal:
                line = self.reveal_line()
                r_in = _progress(t, rv_start + 0.15, CARD_EASE)
                if r_in > 0:
                    im.alpha_composite(_with_opacity(line, r_in * quiz_alpha),
                                       dest=(0, int(self.slot_cy() - line.height / 2 + (1 - r_in) * 20)))

        if t >= cta_start:
            c_in = _progress(t, cta_start + 0.2, EASE_IN)
            if c_in > 0:
                im.alpha_composite(_with_opacity(self.cta(), c_in), dest=(0, int(CTA_TOP + (1 - c_in) * 40)))

        return im.convert("RGB")


def render_frame(script, t):
    """The frame of `script` at `t` seconds (1080x1920 RGB). Pure: no I/O besides the fonts."""
    return Renderer(script).frame(t)


# --- encode and probe ----------------------------------------------------------------------------
def _tool(name):
    path = shutil.which(name)
    if not path:
        raise RenderError(f"{name} is not on PATH (install ffmpeg)")
    return path


def ffmpeg_command(out_path, fps, wav):
    return [
        _tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
        "-i", str(wav),
        "-map", "0:v", "-map", "1:a", "-shortest",
        "-c:v", "libx264", "-crf", "23", "-preset", "medium", "-pix_fmt", "yuv420p", "-r", str(theme.FPS),
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        str(out_path),
    ]


def render_video(script, out_path, fps=theme.FPS):
    """Encode the script to an MP4 at `out_path`: H.264 yuv420p 30 fps, the sound of `audio.py` as AAC 48 kHz stereo,
    +faststart. `fps` is the drawing rate (a lower one renders faster; the file is still 30 fps)."""
    frames = int(round(duration_of(script) * fps))
    renderer = Renderer(script)
    with tempfile.TemporaryFile() as err, tempfile.NamedTemporaryFile(suffix=".wav") as wav:
        audio.write_wav(script, wav.name)
        try:
            proc = subprocess.Popen(ffmpeg_command(out_path, fps, wav.name), stdin=subprocess.PIPE, stderr=err)
        except OSError as e:
            raise RenderError(f"could not start ffmpeg: {e}") from e
        try:
            for n in range(frames):
                proc.stdin.write(renderer.frame(n / fps).tobytes())
            proc.stdin.close()
        except BrokenPipeError:
            pass
        except Exception:
            proc.kill()
            proc.wait()
            raise
        code = proc.wait()
        if code != 0:
            err.seek(0)
            tail = err.read().decode("utf-8", "replace").strip()[-600:]
            raise RenderError(f"ffmpeg exited with {code}: {tail}")


def probe(path):
    """{"width", "height", "duration", "vcodec", "pix_fmt", "has_audio"} of a video, from ffprobe."""
    cmd = [_tool("ffprobe"), "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RenderError(f"ffprobe failed on {path}: {res.stderr.strip()[-400:]}")
    data = json.loads(res.stdout or "{}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if video is None:
        raise RenderError(f"no video stream in {path}")
    duration = float(data.get("format", {}).get("duration") or video.get("duration") or 0)
    return {
        "width": int(video.get("width", 0)),
        "height": int(video.get("height", 0)),
        "duration": round(duration, 3),
        "vcodec": video.get("codec_name", ""),
        "pix_fmt": video.get("pix_fmt", ""),
        "has_audio": any(s.get("codec_type") == "audio" for s in streams),
    }
