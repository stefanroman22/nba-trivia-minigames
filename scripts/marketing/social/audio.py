"""The sound of a video, synthesised here so no licence is needed: a quiet beat, a tick per countdown second
(higher on the last two) and a two-note chime at the reveal."""
import wave

import numpy as np

RATE = 48000
BEAT = 60 / 96  # s


def _env(n, decay):
    return np.exp(-np.arange(n) / RATE / decay)


def _tone(freq, length, decay):
    n = int(length * RATE)
    attack = np.minimum(np.arange(n) / (0.004 * RATE), 1)
    return np.sin(2 * np.pi * freq * np.arange(n) / RATE) * _env(n, decay) * attack


def _kick():
    n = int(0.22 * RATE)
    t = np.arange(n) / RATE
    return np.sin(2 * np.pi * (48 * t + 5 * (1 - np.exp(-t * 28)))) * _env(n, 0.07)


def _hat(rng):
    n = int(0.05 * RATE)
    return np.diff(rng.standard_normal(n + 1)) * _env(n, 0.012)


def build(script):
    """Mono float samples in -1..1, as long as the script."""
    scenes = {s["name"]: s for s in script["scenes"]}
    total = max(s["end"] for s in script["scenes"])
    out = np.zeros(int(total * RATE))
    rng = np.random.default_rng(0)

    def add(at, sound, gain):
        i = int(at * RATE)
        sound = sound[: max(len(out) - i, 0)]
        out[i:i + len(sound)] += sound * gain

    for k in range(int(total / (BEAT / 2))):
        at = k * BEAT / 2
        if k % 4 == 0:
            add(at, _kick(), 0.45)
        if k % 2 == 1:
            add(at, _hat(rng), 0.05)
    start, end = scenes["countdown"]["start"], scenes["countdown"]["end"]
    for k in range(int(round(end - start))):
        add(start + k, _tone(1320 if end - start - k <= 2 else 880, 0.12, 0.03), 0.35)
    reveal = scenes["reveal"]["start"]
    add(reveal, _tone(659.3, 0.9, 0.25), 0.3)
    add(reveal + 0.12, _tone(987.8, 1.2, 0.35), 0.3)
    fade = int(0.6 * RATE)
    out[-fade:] *= np.linspace(1, 0, fade)
    return np.tanh(out)


def write_wav(script, path):
    mono = (build(script) * 32000).astype("<i2")
    with wave.open(str(path), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(np.repeat(mono[:, None], 2, axis=1).tobytes())
