# Prompting and agent loops for the team pipeline: research notes (2026-12-07)

Scope: what current evidence says about writing briefs and prompts for Claude Fable 5.2, Opus 5.5, Sonnet 5.5 and
Haiku 5.5, and about designing agent loops and multi-agent systems, so the pipeline's brief format and loop rules
(`docs/team/PIPELINE.md`, `docs/team/designs/2026-10-03-pipeline-v2-loop-architecture.md`) can be rewritten.

Evidence labels used on every rule:
- **[S]** source states: the linked source says this directly (Anthropic docs, an Anthropic engineering post, or a paper's own numbers).
- **[P]** widely repeated practitioner advice: several practitioners say it; no controlled measurement found.
- **[I]** my inference: my reading of how a finding applies to this pipeline. Not established fact.

Numbers marked "Anthropic's testing" come from Anthropic's own internal evaluations as reported in its docs. Results for
arXiv papers come from search-result summaries because arxiv.org was not reachable from this session (see the last section).

## Summary

Anthropic's current guidance has turned against most prompting habits written for 2024 and 2025 models. For Fable 5.2,
Opus 5.5, Sonnet 5.5 and Haiku 5.5, the documented levers are: state the goal, the reason, the scope and what "done" means,
and let the model plan the steps; control depth with the `effort` setting, not with "think hard" or "think less"; write
plain-volume instructions and move any rule that must never bend into a hook, a permission rule or a script; and remove
cautions, delegation mandates, verification rituals and token budgets that older models needed. For loops, the strongest
evidence favours deterministic checks first (tests, typecheck, build), one LLM review of the finished diff by a reviewer with
fresh context, a hard cap of two or three automatic fix or continue rounds, and append-only resume of the same agent rather
than respawning. Measured results on multi-agent systems are consistent across Anthropic and Cognition once you read past the
headlines: extra agents pay for parallel reading and for fresh-context review, not for splitting one dependent coding task,
and writes should stay with one agent. For routing, Anthropic's own measurements say to tune effort on one model before adding
a second model, and to compare models on cost per completed card, not per token. The pipeline's v2 design already follows
several of these rules (resume-then-escalate, caps, circuit breaker, scripts for mechanical gates); the main gaps are in the
brief's wording, in how the reviewer is prompted, and in per-role effort settings.

## Rules for briefs and prompts

1. **Lead with the goal, the reason behind it and who uses the result, then the constraints; leave the step order to the model.**
   Why: current models connect a task to relevant context better when they know its purpose, and prescriptive step lists written
   for older models reduce output quality. [S]
   Sources: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices ("Add context
   to improve performance"); claude-api skill reference, Migrating to Claude Fable 5.1 ("De-prescribe migrated prompts and skills",
   "Give the reason, not just the request").

2. **Keep numbered steps only where the order really matters or exactly one sequence is safe** (migrations, deploy commands, git
   operations). Why: the same docs that warn against choreography keep exact scripts for fragile operations. [S]
   Source: claude-api skill reference `shared/prompt-audit.md`, keep list item 3 and Group 1c; best-practices page ("Provide
   instructions as sequential steps ... when the order or completeness of steps matters").

3. **State "done" as something that comes back pass or fail, and put the exact command in the brief.** Why: "Claude stops when the
   work looks done"; with a check it can run, it closes the loop itself. Boris Cherny's often-quoted estimate is a 2 to 3 times
   quality gain from a feedback loop. [S] for the docs, [P] for the 2-3x figure (secondhand, original post not found).
   Sources: https://code.claude.com/docs/en/best-practices ("Give Claude a check to run");
   https://www.infoq.com/news/2026/01/claude-code-creator-workflow

4. **Require evidence in the build report: the command run and its output, not "all tests pass".** Add Anthropic's grounding text:
   "Before reporting progress, audit each claim against a tool result from this session ... if something is not yet verified, say
   so explicitly." Why: in Anthropic's testing this "nearly eliminated fabricated status reports". [S]
   Sources: claude-api skill reference, Migrating to Claude Fable 5.1, "Ground progress claims on long runs";
   https://code.claude.com/docs/en/best-practices

5. **Write the scope boundary into the brief and say what to do with out-of-scope findings: report them as follow-ups, do not fix
   them.** Anthropic's tested text: "If ... you find a pre-existing bug ... don't fix, optimize or extend it in this change unless
   the requested behavior cannot work without it; report it as a follow-up in your summary." Why: the builders otherwise fix nearby
   code and commit scratch checks as tests; with this text Anthropic saw "far fewer unrequested additions". [S]
   Source: claude-api skill reference, Migrating to Claude Fable 5.1 from Claude Fable 5, "Scope and test coverage".

6. **Do not add the "you own this codebase" sentence to pipeline briefs.** Why: on Fable 5.2 it raised output tokens by 70 to 80
   percent, caused unrequested changes and behaviour changes in some runs, and a scope rule elsewhere in the prompt did not cancel
   it; the owner's rule here is surgical changes. [S] for the effect, [I] for leaving it out.
   Source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2 ("Say who owns the code").

7. **Name exactly which actions are pre-approved and which need a stop, and write the exception into the rule itself.** Write "ask
   before deleting files" rather than "never delete files" when a person can approve. Why: the models apply approval rules as
   written; a broad category rule made Fable 5.2 hold back about half of routine requests, and "never" is read as absolute. [S]
   Source: Prompting Claude Fable 5.2, "Approvals" and "Keep caution from piling up".

8. **For unattended stages, include the autonomy paragraph and its stop condition.** Anthropic's text starts "You are operating
   autonomously. The user is not watching in real time and cannot answer questions mid-task" and ends "End your turn only when the
   task is complete or you are blocked on input only the user can provide." Pair it with the "Finishing work" text on Fable 5.2,
   and with the Opus 5.5 "four ways turns end" paragraph for Opus builders. Why: at medium effort the Fable text roughly halved
   sessions that ended with doable work left (output tokens +30 percent). [S]
   Sources: Prompting Claude Fable 5.2 ("Finish the whole task");
   https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5 ("Unattended agentic runs").

9. **For Sonnet 5.5 and Haiku 5.5 builders at low or medium effort, keep an explicit real-check line** ("run a real check that
   exercises the change before reporting it done ... a syntax-only check, or a check command that failed to start, does not
   count"). Why: at low effort these models sometimes report a change done without running anything. [S]
   Source: claude-api skill reference, Migrating to Claude Sonnet 5.5 and Claude Haiku 5.5, "Verification on coding tasks".

10. **Use markdown headings for instruction sections and XML tags to fence inputs, especially text the owner did not write as an
    instruction** (Notion card body, comments, attachments, prior post-mortems). Use a tag with a random id, as in
    `<pasted_content id="ab12"> ... </pasted_content id="ab12">`, and tell the model to follow instructions inside it only where the
    brief asks. Why: XML tags reduce misreading when a prompt mixes instructions, context and inputs; Opus 5.5 resists injected
    instructions better when pasted text is marked. [S] for both mechanisms, [I] for applying it to Notion content.
    Sources: best-practices page ("Structure prompts with XML tags"); Prompting Claude Opus 5.5 ("Mark pasted text in user messages");
    https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents (sections, "exact formatting may matter less").

11. **Put long reference material (quoted constraint docs, file excerpts) above the task, and the task and acceptance criteria last.**
    Why: for inputs over about 20K tokens, queries at the end improved quality "by up to 30 percent" in Anthropic's tests. [S]
    For briefs under 20K tokens, a one-line goal at the top plus the full task at the end costs nothing. [I]
    Source: best-practices page, "Long context prompting".

12. **Write rules at normal volume, once, with the reason attached.** Replace "CRITICAL: you MUST" with "Use X when ..."; keep only
    the one or two real constraints and say why. Why: current models over-apply emphasis and over-trigger tools under shouting;
    a reason lets the model generalise correctly. [S]
    Sources: best-practices page ("Tool usage", "Add context"); https://code.claude.com/docs/en/best-practices ("What you can stop
    doing": IMPORTANT/ALL CAPS row).

13. **Write only what the model cannot find by reading the repo, and keep shared instruction files short.** Test each line: could it
    find this by reading the code, and would it go and look? If both are yes, leave it out. Why: every always-loaded line takes
    attention on every task. [S]
    Source: https://code.claude.com/docs/en/best-practices ("Tell Claude what it can't see", "Keep CLAUDE.md short").

14. **Use prose for behaviour and keep bullets for reference data.** Why: bullets cut rules off from their reasons, and prompt format
    leaks into output format. [S]
    Source: claude-api skill reference `shared/prompt-audit.md`, Group 1c.

15. **If you include examples, give three to five varied ones labelled as illustrative, and delete stale ones.** Why: examples are the
    strongest signal in a prompt; a single gold example or an example written for an older model freezes that behaviour. [S]
    Sources: best-practices page ("Use examples effectively"); `shared/prompt-audit.md`, Group 1c.

16. **Ask for the final report in the "Communicating clearly" style** (low-context reader, key points first, no terms invented during
    the work, short full sentences). Why: the owner reads Slack cards and Notion comments without seeing the tool calls; in testing
    the text made reports less dense. [S]
    Source: Prompting Claude Fable 5.2, "Make reports easy to follow".

17. **Brief a subagent with an objective, an output format, the tools and sources to use, and clear boundaries, and restate any rule
    that must hold inside it.** Ask for a condensed result of roughly 1,000 to 2,000 tokens. Why: vague delegation produced misread
    tasks and duplicated work; subagents start with fresh context and do not see the parent's conversation. [S]
    Sources: https://www.anthropic.com/engineering/multi-agent-research-system; https://code.claude.com/docs/en/sub-agents ("Context
    isolation"); https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents.

18. **Treat each brief as a per-model artifact and re-audit it at every model release.** Why: Anthropic's own audit guide says a line
    that is load-bearing on one generation is cruft on the next, and gives a deletion rule: keep what only the author knows
    (audience, environment facts, quality bar, reasons), test-delete restatements of trained defaults. [S]
    Source: claude-api skill reference `shared/prompt-audit.md`, Step 3 and Step 7.

## Rules for loops and multi-agent orchestration

1. **Run deterministic gates before any LLM judgment, and make the must-pass ones harness-enforced.** Tests, typecheck, lint and build
   come back pass or fail; a `Stop` hook or a script gate holds the turn until they pass. Why: a prompt instruction is the model's
   call every turn; a hook is not. [S]
   Source: https://code.claude.com/docs/en/best-practices ("Deterministic and non-deterministic instructions", "Enforce the check
   with a Stop hook").

2. **Run one LLM review, on the finished diff, by a reviewer with fresh context that sees the spec and the diff but not the builder's
   reasoning.** Why: "a reviewer that hasn't seen how the code was written" is what makes review useful; Anthropic's harness audit
   says a same-tier reviewer on every step adds full cost for no gain on work that fits one context, and recommends one check of the
   finished result instead. [S]
   Sources: https://code.claude.com/docs/en/best-practices ("Know what subagents cost", "Review against your spec");
   `shared/harness-audit.md`, Group H1 reviewer row.

3. **Do not run open-ended second and third review rounds. After fixes, re-check only that the earlier findings are resolved.** Why:
   one preprint found single-pass review had the best F1 (0.376); a follow-up round added 15 percent more true positives and 62
   percent more false positives, and an independent fresh re-review scored worst (0.263). [S] for the paper's numbers (single
   preprint, read via search summary), [I] for the "verify-fixes-only" second pass.
   Source: Song Tae-Eun, "More Rounds, More Noise", arXiv 2603.16244 (March 2026).

4. **Prompt the reviewer for coverage of correctness gaps with a confidence and severity per finding, and filter in a separate step
   (script or orchestrator).** Tell it to skip style. Why: when told "only high-severity" or "be conservative", current models find the
   bugs and then drop them, which lowers measured recall; a reviewer asked to find problems "will always find something", so style
   findings must be out of scope. [S]
   Sources: claude-api skill reference, Migrating to Opus 4.7 "Code review" (carried to 4.8, Opus 5, Sonnet 5);
   https://code.claude.com/docs/en/best-practices ("Review against your spec").

5. **Cap automatic fix or continue rounds at two or three, then fail with a reason or escalate once.** Why: Anthropic's Opus 5.5 guide
   says to stop after two or three automatic continuations so a stuck run ends and can be reviewed; a 2026 self-repair study reports
   that two repair rounds capture roughly 76 to 95 percent of achievable gains. [S] for Anthropic, [S] for the study's numbers via
   search summary only. The v2 design's three rounds with escalation on round three fits this. [I]
   Sources: Prompting Claude Opus 5.5 ("Unattended agentic runs"); arXiv 2604.10508 (2026).

6. **Treat a text-only end of turn as a report, not as completion.** If items are still open and no blocker is stated, send one short
   user message naming them; optionally have a smaller model check a stated completion condition at each end of turn. Why: Opus 5.5
   ends some turns with progress text; an unattended loop that reads `end_turn` as "done" stops early. [S]
   Sources: Prompting Claude Opus 5.5 ("Unattended agentic runs"); https://code.claude.com/docs/en/best-practices (`/goal`, which
   "sets a condition that a separate model checks against the conversation after every turn").

7. **Resume the same agent with an appended message; never edit its system prompt, tools or earlier turns mid-run.** Put new
   instructions (fix findings, a reviewer's conditions) in the newest turn. Why: Fable 5.2, Opus 5.5 and Sonnet 5.5 bind thinking
   blocks to the exact conversation; an edit to `system`, `tools` or an earlier message can fail the request with a 400, and
   append-only history also keeps the prompt cache warm. [S]
   Sources: Prompting Claude Fable 5.2 (note at top, "Harness code that edits earlier turns"); https://code.claude.com/docs/en/sub-agents
   ("Resumed subagents retain their full conversation history").

8. **Detect no-progress with signals the script can compute, and stop on them.** Good signals: no file changed in a round; the same first
   failure line twice; the same tool call with the same result hash repeated. Normalise arguments before hashing. Why: open-source loop
   detectors converge on exact repeats, alternation and "same result, different arguments"; a hard step limit stays as the backstop. [P]
   Sources: https://www.jetbrains.com/pages/ai-agents/architecture/ai-agent-loops/;
   https://openrouter.ai/docs/projects/docs/agent-sdk/call-model/doom-loop-detection (both read via search summary).

9. **Do not show the model a token budget or a remaining-context countdown; keep the caps in the harness** (`--max-turns`,
   `--max-budget-usd`, wall-clock timeouts). Why: on Fable 5.2 removing a large visible budget lowered cost at equal performance;
   visible countdowns cause "context anxiety" and early wrap-up; mid-turn harness text after tool results can be read as prompt
   injection on Sonnet 5.5. [S]
   Sources: Prompting Claude Fable 5.2 ("A token budget shown to the model"); `shared/harness-audit.md`, Group H3;
   claude-api skill reference, Migrating to Claude Sonnet 5.5 ("Mid-turn user messages").

10. **Keep writes single-threaded: one builder per card and per worktree; other agents read, review or advise.** Why: Cognition's 2025
    argument is that parallel writers make conflicting implicit decisions because they cannot share full context; its April 2026
    follow-up says the patterns that work are "setups where multiple agents contribute intelligence to a task while writes stay
    single-threaded". Anthropic's research system also says coding has fewer parallelizable parts than research. [S] (Cognition read
    via search excerpts only.)
    Sources: https://cognition.ai/blog/dont-build-multi-agents; https://cognition.ai/blog/multi-agents-working;
    https://www.anthropic.com/engineering/multi-agent-research-system.

11. **Use extra agents only where they buy something you can name: parallel independent work, keeping bulky output out of the main
    context, a fresh-eyes review, or narrower tool permissions.** Delegating the same task to a subagent "doesn't make the answer any
    better". Why: Anthropic measured multi-agent research at about 15 times chat tokens; its routing page found an orchestrator with
    workers came out ahead only for routine work with a long cost tail or work larger than one context window. [S]
    Sources: https://code.claude.com/docs/en/best-practices ("Know what subagents cost", "What you can stop doing");
    https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence.

12. **Give the agent a separate evaluator when quality is subjective or the task is near the model's limit, and tune that evaluator
    against its logs.** Why: agents "reliably skew positive when grading their own work", and "out of the box, Claude is a poor QA
    agent" that talks itself into approving; with Opus 4.6 the author moved the evaluator to a single pass at the end. [S]
    Source: https://www.anthropic.com/engineering/harness-design-long-running-apps (Prithvi Rajasekaran, March 2026).

13. **Do not assume a different model makes a better reviewer; a stronger or equal model with fresh context is the documented win.**
    Why: a 2026 controlled study (900 sessions, planted errors) found a top-tier cross-model reviewer was not significantly better in
    F1 than the same model in a fresh session, although their findings overlapped only about 41 percent. [S] via search summary.
    Source: "When Does a Second Model Help? Cross-Model Review in LLM Verification", arXiv 2610.01471.

14. **For state across sessions, use structured files the model updates (JSON for status, plain text for notes) plus git, and start each
    session by reading them.** Why: Anthropic's long-running harness uses a feature list in JSON (less likely to be overwritten than
    Markdown), a progress file, commits, and a fixed start routine that runs a basic end-to-end check before new work. [S]
    Sources: https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents; best-practices page ("Workflows across
    multiple context windows").

15. **Prune carried notes and post-mortems before they become standing cautions.** Remove notes whose reason no longer holds; list the
    routine steps that need no approval; check stop conditions that reviewers attach ("stop at the first error"). Why: in Anthropic's
    tests one stale "never retry" note among a dozen cut retries from nearly all tries to about four in ten. [S]
    [I]: anything from `docs/team/RETRO.md` that reaches a brief should carry its scope and expiry.
    Source: Prompting Claude Fable 5.2, "Keep caution from piling up"; claude-api skill reference, Migrating to Claude Fable 5.2.

16. **Give the unattended run a way to report a broken task or environment, which returns a fixed acknowledgement.** Why: Anthropic's
    harness audit lists this as worth adding to unattended harnesses with no such path; it keeps the agent from improvising around a
    broken setup. [S] The pipeline's `Needs human` flag could be the destination. [I]
    Source: `shared/harness-audit.md`, "Worth adding - a way for the agent to report a broken task or environment".

17. **Re-examine the harness at every model release and remove pieces that are no longer load-bearing.** Why: the harness-design post
    dropped context resets once Opus 4.5 stopped showing context anxiety, and dropped sprints with Opus 4.6; "the space of interesting
    harness combinations doesn't shrink as models improve", it moves. [S]
    Source: https://www.anthropic.com/engineering/harness-design-long-running-apps.

18. **Measure on a small fixed set of real cards before and after any loop change, and judge by end state.** Why: Anthropic found about
    20 real queries enough to show large effects, and end-state evaluation works better than per-step judging for stateful agents. [S]
    Source: https://www.anthropic.com/engineering/multi-agent-research-system.

## Model and effort routing

What the sources say:
- **Opus 5.5 is the default starting model for most workloads; Fable 5.2 is for when Opus 5.5 at `xhigh` or `max` still falls short;
  Sonnet 5.5 for everyday coding and agent work; Haiku 5.5 for lowest latency and price, high-volume work and subagent tasks.** [S]
  Source: https://platform.claude.com/docs/en/about-claude/models/choosing-a-model ("Model selection matrix").
- **Tune effort on one model before adding a second model.** "Sweep effort on your current model first, because most workloads end
  there", and build a pairing only if it beats the single model's whole curve of score against spend. [S]
  Source: https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence.
- **Measured pairings (Anthropic-internal, defect-search benchmark):** Opus 5.5 orchestrator with Sonnet 5.5 subagents matched Opus 5.5
  alone at `medium` for about a third less; Haiku 5.5 subagents under Opus 5.5 cut cost per attempt by 32 percent but lost about 4
  points of pass rate; Fable 5.2 alone scored 1.6 to 5.9 points above Opus 5.5 at `high` for 1.5 to 2.4 times the cost. An Opus 5.5
  executor with a Fable 5.1 advisor gained 1.7 points (edge of noise) at about 2.1 times the cost. [S] Same source.
- **Compare on cost per completed task, not per token.** A cheaper request that needs more rounds is not cheaper. [S] Same source.
- **Advisor pattern** (cheaper executor, frontier advisor consulted on hard decisions): Sonnet with an Opus advisor gained 2.7 points on
  SWE-bench Multilingual and cut cost per task 11.9 percent versus Sonnet alone (April 2026, earlier model generation). It pays only when
  the executor actually consults. [S] Sources: https://claude.com/blog/the-advisor-strategy; optimizing-for-cost page.
- **Subagent model:** Claude Code docs recommend `model: haiku` for simple subagent jobs (collecting importers, checking links) and say a
  subagent on the same or a smaller model gives parallelism or fresh eyes, not a smarter answer. [S]
  Source: https://code.claude.com/docs/en/best-practices ("Know what subagents cost").

Effort, per model (API defaults differ from Claude Code defaults; set it explicitly per role):
- **Fable 5.2:** API default `high`. `low` for well-specified tasks and fast subagents, `medium` for interactive coding, `high` for hard
  coding and long unattended runs, `xhigh` only where measured, `max` almost never. Most of the gain arrives by `high`. [S]
- **Opus 5.5:** API default `medium`, which in Anthropic's testing matches or beats Opus 5 at `high` on coding; set `max_tokens` large
  (128,000 worked well for long agentic coding). [S]
- **Sonnet 5.5:** API default `high`; start at `medium` for agentic coding and multistep tool use, `low` for classification, extraction
  and search. At `low` it more often stops early or skips verification. [S]
- **Haiku 5.5:** default `medium`; `low` for simple high-volume requests. At `low` in long agent prompts it may skip a check or stop early. [S]
- **Claude Code** defaults Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5 to `medium`, and recommends raising effort when correctness
  depends on easily missed cases (code you didn't write, flaky tests, schema changes with many readers). [S]
  Sources: Prompting Claude Fable 5.2 ("Calibrate effort"); Prompting Claude Opus 5.5 ("Calibrate effort");
  https://platform.claude.com/docs/en/about-claude/models/choosing-a-model; https://code.claude.com/docs/en/best-practices.
- **Lower effort instead of prompting for less thinking.** On Fable 5.2 and Sonnet 5.5 from `medium` up, a "don't deliberate" line has
  almost no effect. [S] Source: Prompting Claude Fable 5.2 ("Instructions to think less").

What this suggests for the pipeline (all [I], to be measured on real cards):
- The model table in `PIPELINE.md` §14 still names Fable 5.1 and Haiku 4.5. Fable 5.2 is cheaper per token ($8 / $40 against $10 / $50)
  and Haiku 5.5 adds effort levels and refusal handling. Check what the `fable` and `haiku` aliases resolve to in the routine.
- The current split (Fable for hard planning and risky review, Opus for judgment-heavy builds, Sonnet as default builder, Haiku for
  trivial work) matches the published matrix. The cheaper experiment Anthropic recommends first is per-role effort: Sonnet builders at
  `medium` with the real-check line, Opus builders at `medium`, Fable reviewers at `high`, classify on Sonnet or Haiku at `low`.
- Because the pipeline relies on Claude Code, roles inherit Claude Code's `medium` default unless the orchestrator passes `--effort` (or
  the agent definition sets it). A Fable reviewer silently running at `medium` is likely below the documented starting point of `high`.
- Opus 5.5's docs report stronger code review "with fewer false alarms" than Opus 5. A Fable-vs-Opus reviewer comparison on ten past
  diffs with known outcomes would show whether Fable review earns its price for `risk: high` cards.

## What not to do

Habits from older models that the current sources say now hurt:
- **Shouting** (CRITICAL, MUST, ALL CAPS, repeated reminders). Causes over-application and over-triggering. Rules that cannot bend go in
  hooks or permissions. [S] https://code.claude.com/docs/en/best-practices
- **"Think step by step", "think hard", "be thorough", "don't be lazy", "keep going until done".** These are ordinary text, not levers;
  the "keep going" lines are "more likely to cause over-work than fix a stall". Use effort and a check to pass. [S] Same source.
- **Rigid step choreography for judgment work** (STEP 1, STEP 2 ...). Reduces quality on current models. [S] `shared/prompt-audit.md`.
- **Role-play ceremony and identity stubs substituting for context.** A one-line role is fine; a fake proposal and sign-off between roles
  that one agent plays is not a second party. The v2 design already removed this after the design round wrote both sides itself. [S] for
  the identity rule (`shared/prompt-audit.md`, Group 1d), [I] for the ceremony.
- **Standing delegation mandates** ("always fan out", "the orchestrator never writes code"). Cost multiplies for the same result. [S]
  Prompting Claude Fable 5.2 ("Set expectations for subagents").
- **Generic verification rituals that name no check** ("double-check your work", "use a subagent to verify"). On Opus 5 deleting them
  reduced over-verification "with no capability regression". Keep specific, runnable checks. [S] claude-api skill reference, Migrating to
  Claude Opus 5.
- **Severity filters in the review prompt** ("only report high-severity", "be conservative"). Lowers recall. [S] Migrating to Opus 4.7.
- **Anti-update and anti-formatting rules** ("don't narrate", "hold all findings", "never use bullets") carried over from chattier models.
  Current models under-narrate and under-format with them. [S] `shared/prompt-audit.md`, Group 1d.
- **Hard prose-style limits** ("one instruction per sentence, 20 words or fewer"). Fable 5.2 follows them and its prose turns choppy. [S]
- **Token budgets and context countdowns shown to the model; editing history between turns; per-step harness text after tool results.** [S]
- **Old "never" notes accumulating in memory, retro files and reviewer conditions.** [S] Prompting Claude Fable 5.2.
- **Parallel writers on one task.** [S] Cognition (via search excerpts); Anthropic multi-agent research post on coding.

Common advice that the sources now contradict or qualify:
- **"Always ask the model to self-check" is model-dependent.** Opus 5 guidance says delete verification instructions; Sonnet 5.5 and
  Haiku 5.5 guidance says add a real-check instruction at low effort; Fable 5.1 guidance says keep existing test-before-report lines.
  A single global rule is wrong in one direction or the other. [S] claude-api skill reference, the three migration sections.
- **"More review rounds catch more bugs."** One 2026 preprint found single-pass review best on F1 and fresh repetition worst; Anthropic's
  harness author sometimes preferred a middle iteration over the last. [S]
- **"Use a different model to review."** The controlled 2026 study found no significant F1 gain over a fresh same-model reviewer of the
  same tier; the gain people see may come from fresh context and reviewer strength. [S] via search summary.
- **"Use subagents to protect the context window."** Claude Code docs now list this as advice to stop following, given 1M windows and
  automatic compaction. [S]
- **"Multi-agent beats single agent" (from Anthropic's 90.2 percent research result).** That result is for breadth-first research at about
  15 times chat tokens; Anthropic's own 2026 routing page found a single model at lower effort ahead whenever the work is one dependent
  chain that fits in one context. [S]
- **"Tell the model to keep going and never stop."** Claude Code docs say such lines cause over-work; Fable 5.2 docs add a specific
  finishing text that also tells it to leave deliberate blockers alone. The difference is naming which stops are wanted. [S]
- **"Instructions to think less save tokens."** No longer true on Fable 5.2 or Sonnet 5.5 at `medium` and above; only effort works. [S]
- **"Context resets beat compaction for long runs."** True for Sonnet 4.5; the same author dropped resets from Opus 4.5 onward. [S]
- **"Be specific in long prompts" versus "be minimal".** Both hold: Anthropic's audit says context is never cruft and too-short prompts
  produce generic output, while restated defaults and dated constraints are. The test is who knows the fact, not length. [S]

## Sources reached

Anthropic documentation and engineering posts (read in full or in large part):
- Prompting Claude Fable 5.2: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2
- Prompting Claude Opus 5.5: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5
- Prompting best practices: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Choosing a model: https://platform.claude.com/docs/en/about-claude/models/choosing-a-model
- Optimizing for cost and intelligence (first half): https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence
- Claude Code best practices: https://code.claude.com/docs/en/best-practices
- Claude Code subagents (first 100K characters): https://code.claude.com/docs/en/sub-agents
- Building effective agents: https://www.anthropic.com/engineering/building-effective-agents
- Effective context engineering for AI agents: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- How we built our multi-agent research system: https://www.anthropic.com/engineering/multi-agent-research-system
- Writing tools for agents: https://www.anthropic.com/engineering/writing-tools-for-agents
- Effective harnesses for long-running agents: https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- Harness design for long-running application development (March 2026): https://www.anthropic.com/engineering/harness-design-long-running-apps
- The advisor strategy (April 2026): https://claude.com/blog/the-advisor-strategy
- Building verification loops in Claude Code with skills (July 2026): https://claude.com/blog/building-verification-loops-in-claude-code-with-skills
- Claude API skill reference bundled with Claude Code 2.1.337 (Anthropic-authored; mirrors the per-model prompting pages):
  `shared/model-migration.md` (behavioural-shift sections for Opus 4.7 to Fable 5.2), `shared/prompt-audit.md`,
  `shared/harness-audit.md`, `shared/agent-design.md`. Cited above as "claude-api skill reference".

Read only through search-result summaries (claims are as summarised, not checked against the full text):
- Cognition, "Don't Build Multi-Agents" (June 2025) and "Multi-Agents: What's Actually Working" (April 2026).
- arXiv 2603.16244 "More Rounds, More Noise"; arXiv 2604.10508 (iterative self-repair); arXiv 2610.01471 (cross-model review);
  arXiv 2607.21656 (Claude and Codex cross-review); arXiv 2503.13657 "Why Do Multi-Agent LLM Systems Fail?" (MAST, NeurIPS 2025).
- InfoQ on Boris Cherny's workflow (January 2026); Simon Willison, Agentic Engineering Patterns (February 2026); JetBrains and OpenRouter
  loop-detection docs; AWS gated review pipeline post; AI Engineer 2026 talk listings (Lance Martin, "Claude for long-horizon tasks";
  Prabaker and Wilson, "How to Build Agents That Run for Hours").
- LLM-judge self-preference research (NeurIPS 2024, EMNLP 2026 Findings): judges favour their own outputs; blinding authorship reduces it.

## Sources not reachable

- **cognition.ai and cognition.com:** DNS blocked in this session's network. Cognition claims above come from search excerpts; the host
  would need to be allowed to read the essays in full.
- **arxiv.org:** DNS blocked. All arXiv numbers above come from search summaries; treat them as unverified until read.
- **X/Twitter and YouTube:** not fetched directly. Searches found no transcript of a Claude Code team talk; Walden Yan's X article
  surfaced only as a search result. Boris Cherny's "2-3x" figure is secondhand.
- **Not attempted, to avoid spending time on blocked hosts:** jxnl.co, langchain.com, ai.engineer talk pages, support.claude.com
  power-user tips, the second half of the optimizing-for-cost page and the last part of the subagents page.
