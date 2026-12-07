import { test } from "node:test";
import assert from "node:assert/strict";
import { STATUS, CATEGORIES } from "./team-config.mjs";

test("status vocabulary is exact", () => {
  assert.deepEqual(STATUS, { BACKLOG: "Backlog", TODO: "To Do", IN_PROGRESS: "In progress", QA: "QA", DONE: "Done" });
  assert.deepEqual(CATEGORIES, ["frontend", "backend", "fullstack", "CI/CD", "pipeline", "AI", "docs", "multiplayer"]);
});
