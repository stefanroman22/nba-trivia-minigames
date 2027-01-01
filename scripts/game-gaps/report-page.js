// Runs inside the report page (report.mjs puts it in): keeps the Yes/No and the comment of each finding in the page's database.
const byId = (id) => document.getElementById(id);
const cards = [...document.querySelectorAll('[data-finding]')].map((el) => ({
  id: el.dataset.finding, el, text: el.querySelector('textarea'), status: el.querySelector('.saved'),
  link: document.querySelector(`nav a[href="#${el.dataset.finding}"]`),
  answer: { do: '', comment: '' }, // what the page shows
  stored: null, // what the database has; null until it has answered
  busy: false, timer: 0,
}));
let store = null, problem = '';

// A copy in this browser of what is not saved yet, so a reload or a lost connection takes nothing away.
const draftKey = (c) => `gap-answer-${location.pathname}-${c.id}`;
const draft = {
  get: (c) => { try { return JSON.parse(localStorage.getItem(draftKey(c))); } catch { return null; } },
  set: (c) => { try { localStorage.setItem(draftKey(c), JSON.stringify(c.answer)); } catch { /* private window */ } },
  clear: (c) => { try { localStorage.removeItem(draftKey(c)); } catch { /* private window */ } },
};
const same = (a, b) => a.do === b.do && a.comment === b.comment;
const open = (c) => !c.answer.do && !c.answer.comment.trim();

function show(c, message) {
  for (const b of c.el.querySelectorAll('[data-do]')) b.setAttribute('aria-pressed', String(b.dataset.do === c.answer.do));
  if (c.text.value !== c.answer.comment) c.text.value = c.answer.comment;
  c.link.className = c.answer.do || (open(c) ? '' : 'note');
  if (message !== undefined) c.status.textContent = message;
  const left = cards.filter(open).length, unsaved = cards.some((x) => x.stored ? !same(x.answer, x.stored) : !open(x));
  byId('count').textContent = problem || (left ? `${cards.length - left} of ${cards.length} answered` : unsaved ? 'Saving…' : 'All answered and saved. Write “done” in the chat.');
  byId('next').hidden = !left;
}

async function save(c) {
  clearTimeout(c.timer);
  if (c.busy || !store || !c.stored || same(c.answer, c.stored)) return;
  c.busy = true;
  const sent = { ...c.answer };
  show(c, 'Saving…');
  try {
    await store.doc(`answers/${c.id}`).set(sent);
    c.stored = sent;
    c.busy = false;
    if (!same(c.answer, sent)) return save(c);
    draft.clear(c);
    show(c, open(c) ? '' : 'Saved');
  } catch {
    c.busy = false;
    show(c, 'Not saved yet, trying again…');
    c.timer = setTimeout(() => save(c), 5000);
  }
}
function change(c, part, wait) {
  Object.assign(c.answer, part);
  draft.set(c);
  show(c, store ? 'Saving…' : 'Kept on this phone, not saved yet');
  clearTimeout(c.timer);
  c.timer = setTimeout(() => save(c), wait);
}

for (const c of cards) {
  const kept = draft.get(c);
  if (kept) Object.assign(c.answer, kept);
  c.el.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-do]')?.dataset.do;
    if (pick) change(c, { do: c.answer.do === pick ? '' : pick }, 0); // the same button again takes the answer back
  });
  c.text.addEventListener('input', () => change(c, { comment: c.text.value }, 700));
  c.text.addEventListener('blur', () => save(c));
  show(c);
}
byId('next').addEventListener('click', () => cards.find(open)?.el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));

const zoom = byId('zoom');
document.addEventListener('click', (e) => {
  if (zoom.open) return zoom.close();
  if (e.target.tagName !== 'IMG') return;
  zoom.querySelector('img').src = e.target.src;
  zoom.querySelector('p').textContent = e.target.alt;
  zoom.showModal();
});

function trouble(text) { problem = text; show(cards[0]); }
function received(snapshot) {
  if (snapshot.metadata?.fromCache) return; // an older copy must not overwrite a newer answer
  const found = new Map(snapshot.docs.map((d) => [d.id, d.data()]));
  problem = '';
  for (const c of cards) {
    const d = found.get(c.id), next = { do: d?.do ?? '', comment: d?.comment ?? '' };
    const edited = c.stored ? !same(c.answer, c.stored) : draft.get(c) !== null;
    c.stored = next;
    if (edited || c.busy) { if (!c.busy) save(c); continue; }
    c.answer = { ...next };
    show(c, open(c) ? '' : 'Saved');
  }
}
(async () => {
  const slow = setTimeout(() => trouble('Connecting…'), 10000);
  try { store = await globalThis.claude?.use('db'); } catch { store = null; }
  clearTimeout(slow);
  if (!store) return trouble('Answers can’t be saved here. Tell Claude in the chat.');
  problem = '';
  store.collection('answers').onSnapshot(received, () => trouble('Connection lost. Reload the page.'));
})();
