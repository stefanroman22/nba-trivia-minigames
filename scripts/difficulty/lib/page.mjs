// One self-contained labeling page (no network, no build): works as a local file, a sent file or an artifact.
// It never shows a level that exists or that a rule would give: that would pull the owner's answer towards it.
const esc = (s) => JSON.stringify(s).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");

export function labelPage({ game, name, minimum, questions }) {
  const data = esc({ game, minimum, questions: questions.map(({ id, eyebrow, title, lines, answer }) => ({ id, eyebrow, title, lines, answer })) });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name.replace(/[<&]/g, "")} difficulty</title>
<style>
:root { color-scheme: dark; --bg: #101011; --card: #1c1c1e; --cell: #232328; --line: #38383d; --text: #f5f3ef; --muted: #a3a09a; --brand: #ff6b1a; --easy: #2fc762; --medium: #f0b429; --hard: #ff6b6b; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 620px; margin: 0 auto; padding: 24px 16px 48px; }
h1 { margin: 0 0 4px; font-size: 24px; line-height: 1.25; text-wrap: balance; }
p { margin: 0; } .muted { color: var(--muted); font-size: 14.5px; }
.bar { height: 6px; margin: 18px 0 8px; border-radius: 3px; background: var(--cell); overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--brand); transform-origin: left; transition: transform .2s ease-out; }
.card { margin-top: 18px; padding: 20px 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.eyebrow { color: var(--brand); font-size: 14px; font-weight: 600; }
.title { margin: 4px 0 12px; font-size: 20px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; } li { padding: 9px 12px; border-radius: 8px; background: var(--cell); overflow-wrap: anywhere; }
details { margin: 12px 0; } summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: var(--muted); }
input, textarea { width: 100%; min-height: 46px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--cell); color: var(--text); font: inherit; }
button { min-height: 48px; padding: 0 16px; border: 1px solid var(--line); border-radius: 10px; background: transparent; color: var(--text); font: inherit; font-weight: 600; cursor: pointer; }
button:disabled { opacity: .4; cursor: default; } button:focus-visible, input:focus-visible, summary:focus-visible, textarea:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
#note { margin-top: 12px; } details:not([hidden]) + #note { margin-top: 0; }
.levels { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
.levels button { border-color: var(--c); } .levels button.on { background: var(--c); color: #101011; }
.e { --c: var(--easy); } .m { --c: var(--medium); } .h { --c: var(--hard); }
.row { display: flex; justify-content: space-between; gap: 8px; margin-top: 12px; }
.copy { width: 100%; margin-top: 18px; } .copy.ready { border-color: var(--brand); background: var(--brand); color: #101011; }
textarea { margin-top: 10px; min-height: 160px; font: 13px/1.5 ui-monospace, monospace; }
@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
</head>
<body>
<main>
  <p class="eyebrow">${name.replace(/[<&]/g, "")}</p>
  <h1>How hard is each one?</h1>
  <p class="muted">Think of a normal NBA fan. Go with your first feeling. A short reason helps a lot when you have one.</p>
  <div class="bar"><i id="fill"></i></div>
  <p class="muted" id="status" aria-live="polite"></p>
  <section class="card">
    <p class="eyebrow" id="eyebrow"></p><p class="title" id="title"></p><ul id="lines"></ul>
    <details id="reveal"><summary>Show the answer</summary><p id="answer"></p></details>
    <input id="note" aria-label="Why" placeholder="Why? (optional)" maxlength="160">
    <div class="levels"><button class="e" data-l="E">Easy</button><button class="m" data-l="M">Medium</button><button class="h" data-l="H">Hard</button></div>
    <div class="row"><button id="back">Back</button><button id="skip">Skip</button></div>
  </section>
  <button class="copy" id="copy">Copy my picks</button>
  <textarea id="out" readonly hidden aria-label="Your picks"></textarea>
</main>
<script>
const D = ${data};
const KEY = "difficulty:" + D.game + ":" + D.questions.length + ":" + (D.questions[0] || {}).id;
const $ = (id) => document.getElementById(id);
let picks = {}, at = 0;
// Kept twice: a page opened as a file can lose its storage on a reload, the address (#) stays.
try { picks = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
try { const h = JSON.parse(decodeURIComponent(location.hash.slice(1))); if (h.k === KEY && Object.keys(h.p).length > Object.keys(picks).length) picks = h.p; } catch (e) {}
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(picks)); } catch (e) {}
  try { history.replaceState(null, "", "#" + encodeURIComponent(JSON.stringify({ k: KEY, p: picks }))); } catch (e) {}
};
const next = D.questions.findIndex((q) => !picks[q.id]);
at = next < 0 ? 0 : next;
const text = () => D.game + " difficulty picks (" + Object.keys(picks).length + ")\\n" + D.questions.filter((q) => picks[q.id]).map((q) => q.id + " " + picks[q.id].l + (picks[q.id].n ? "  # " + picks[q.id].n : "")).join("\\n");
function draw() {
  const q = D.questions[at], n = Object.keys(picks).length, p = picks[q.id];
  $("fill").style.transform = "scaleX(" + Math.min(1, n / D.minimum) + ")";
  $("status").textContent = n >= D.questions.length ? "All " + n + " done. Copy your picks and paste them into the chat."
    : n >= D.minimum ? n + " done, that is enough. Copy your picks, or keep going: every extra one makes the rule better."
    : n + " of " + D.minimum + " needed. There are " + (D.questions.length - D.minimum) + " more if you want to do extra.";
  $("eyebrow").textContent = q.eyebrow; $("title").textContent = q.title; $("answer").textContent = q.answer; $("reveal").open = false; $("reveal").hidden = !q.answer;
  $("lines").replaceChildren(...q.lines.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $("note").value = p ? p.n : "";
  document.querySelectorAll("[data-l]").forEach((b) => { const on = !!p && p.l === b.dataset.l; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  $("back").disabled = at === 0; $("skip").disabled = at === D.questions.length - 1; $("skip").textContent = p ? "Next" : "Skip";
  $("copy").classList.toggle("ready", n >= D.minimum); $("copy").disabled = n === 0; $("copy").textContent = "Copy my picks"; $("out").hidden = true;
}
const go = (k) => { at = Math.max(0, Math.min(D.questions.length - 1, k)); draw(); };
const pick = (l) => { picks[D.questions[at].id] = { l, n: $("note").value.replace(/\\s+/g, " ").trim() }; save(); go(at + 1); };
document.querySelectorAll("[data-l]").forEach((b) => b.addEventListener("click", () => pick(b.dataset.l)));
$("note").addEventListener("input", () => { const p = picks[D.questions[at].id]; if (p) { p.n = $("note").value.replace(/\\s+/g, " ").trim(); save(); } });
$("back").addEventListener("click", () => go(at - 1)); $("skip").addEventListener("click", () => go(at + 1));
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(text()); $("copy").textContent = "Copied. Paste it into the chat"; }
  catch (e) { $("out").value = text(); $("out").hidden = false; $("out").select(); $("copy").textContent = "Select all of this and copy it"; }
});
addEventListener("keydown", (e) => { if (e.target.matches("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return; const l = { 1: "E", 2: "M", 3: "H" }[e.key]; if (l) pick(l); });
draw();
</script>
</body>
</html>
`;
}
