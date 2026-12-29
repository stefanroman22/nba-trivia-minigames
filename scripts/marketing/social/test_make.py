"""The weekly video picks: no repeats, one answer per player, times inside the week, no answer in a caption."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import audio  # noqa: E402
import make  # noqa: E402
import render  # noqa: E402
import script as script_mod  # noqa: E402

ROWS = make.load_rows()


class WeekTests(unittest.TestCase):
    def scripts(self, week):
        for item in make.pick(ROWS, 5, set(), week):
            yield item, script_mod.build_script(item, [r for _, r in ROWS[item["kind"]]], week)

    def test_used_items_are_not_picked_again(self):
        used = set()
        for n in range(1, 11):
            week = [f"{i['kind']}:{i['source_qid']}" for i in make.pick(ROWS, 4, used, f"2027-W{n:02d}")]
            self.assertEqual(len(set(week)), 4)
            self.assertFalse(used & set(week))
            used |= set(week)

    def test_caption_never_gives_the_answer(self):
        for n in range(1, 11):
            for item, script in self.scripts(f"2027-W{n:02d}"):
                answer = script["reveal_line"] if item["kind"] == "career" else script["options"][script["answer_index"]]["label"]
                self.assertNotIn(answer, script_mod.build_caption(script, "x"))

    def test_slots_fall_inside_the_week(self):
        self.assertEqual([make.slot("2027-W01", n).date().isoformat() for n in range(5)],
                         ["2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-10"])

    def test_options_stay_in_the_safe_box_and_sound_covers_the_video(self):
        for _, script in self.scripts("2027-W01"):
            self.assertLessEqual(render.option_boxes(script)[-1][3], render.SAFE_BOX[3])
            self.assertEqual(len(audio.build(script)), int(render.duration_of(script) * audio.RATE))


if __name__ == "__main__":
    unittest.main()
