// In-page detectors for what a person sees and layoutScan (detect.mjs) does not: a control covered at its edge, text over
// text, content spilling out of its card, an element squeezed to nothing, uneven rows, cut placeholders, broken
// pictures, and anything a sticky or fixed part covers while the page scrolls. Written 2026-12-25 after people found 18
// groups of problems on screens the checks had passed. Same contract as detect.mjs: every function runs INSIDE the page
// (inPage serialises it with HELPERS), and results are { rule, selector, measured, expected, note?, rect? }.
//
//   lookScan(opts)     the screen as it stands (audit.layout runs it with layoutScan)
//   scrollCover(opts)  the whole page in steps of 80 px (audit.scrollCover)
//   inViewScan(opts)   is what the player needs next on the screen, without scrolling? (audit.inView)
//   formScan(opts)     text size, name and autocomplete of every field (audit.form)
import {
  alphaOf, clipInfo, coverScan, cssPath, effectiveOpacity, interactiveSelector, isShown, layerOf, paints, textBoxes, topDialog,
} from './detect.mjs';

export const LOOK_RULES = ['covered-part', 'text-covered', 'text-over-text', 'card-spill', 'squeezed', 'row-uneven', 'section-edge',
  'chip-orphan', 'empty-section', 'image-broken', 'image-squashed', 'placeholder-cut', 'word-broken', 'label-wraps', 'line-gap'];

export function lookScan({ scope = null, ignore = [], rules = null } = {}) {
  const want = (r) => !rules || !rules.length || rules.includes(r);
  const de = document.documentElement;
  const vw = de.clientWidth;
  const dialog = topDialog();
  let roots = scope ? [...document.querySelectorAll(scope)] : [document.body];
  if (dialog) roots = roots.map((r) => (r.contains(dialog) ? dialog : r)).filter((r) => dialog.contains(r));
  if (!roots.length) return [];
  const ignored = (el) => (ignore || []).some((s) => { try { return !!el.closest(s); } catch { return false; } });
  const out = [], count = {};
  const add = (rule, el, measured, expected, note, r) => {
    count[rule] = (count[rule] || 0) + 1;
    if (count[rule] > 6) return;
    const v = { rule, selector: cssPath(el), measured, expected };
    if (note) v.note = note;
    if (r) v.rect = { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top };
    out.push(v);
  };
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  const words = (t) => `"${t.length > 40 ? `${t.slice(0, 40)}…` : t}"`;
  const all = [];
  for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) if (!ignored(el) && !el.closest('svg, script, style, noscript, template')) all.push(el);
  const shown = all.filter(isShown);
  const style = new Map(shown.map((el) => [el, getComputedStyle(el)]));
  const css = (el) => style.get(el) || getComputedStyle(el);
  const texts = roots.flatMap((r) => textBoxes(r)).filter((t) => !ignored(t.el));

  // covered-part / text-covered: something unrelated on top of a control or a line of text, on the part of the page now on screen.
  if (want('covered-part') || want('text-covered')) {
    for (const c of coverScan({ roots, texts, ignored })) if (want(c.rule)) add(c.rule, c.el, c.measured, c.expected, c.note, c.rect);
  }

  // text-over-text: the ink of two lines crosses and both can be seen.
  if (want('text-over-text')) {
    const seen = new Set();
    // What scrolls under a sticky or fixed part is scrollCover's to judge, here only text of one layer (or none) counts.
    const lines = texts.filter((t) => effectiveOpacity(t.el) > 0.3).map((t) => ({ ...t, layer: layerOf(t.el) }));
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i], b = lines[j];
        if (a.node === b.node || a.layer !== b.layer || seen.has(a.el) || seen.has(b.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w < 3 || h < 2) continue;
        const x = Math.max(a.r.left, b.r.left) + w / 2, y = Math.max(a.r.top, b.r.top) + h / 2;
        // On screen: an opaque box between the two hides the lower one (text-covered reports that, or it is a top bar at work).
        const stack = document.elementsFromPoint(x, y);
        const ia = stack.findIndex((e) => e === a.el), ib = stack.findIndex((e) => e === b.el);
        if (ia >= 0 && ib >= 0) {
          const [hi, lo] = ia < ib ? [ia, ib] : [ib, ia];
          if (stack.slice(hi, lo).some((e) => !e.contains(stack[lo]) && paints(e) > 0.5)) continue;
        }
        seen.add(a.el);
        add('text-over-text', a.el, `${words(a.text)} and ${words(b.text)} overlap by ${Math.round(w)}×${Math.round(h)}px`, 'no text over other text', `with ${cssPath(b.el)}`,
          { left: Math.min(a.r.left, b.r.left), top: Math.min(a.r.top, b.r.top), right: Math.max(a.r.right, b.r.right), bottom: Math.max(a.r.bottom, b.r.bottom) });
      }
    }
  }

  // Cards: a visible box with a border, a fill or a shadow. A box without either has no edge to stick out of.
  const isCard = (el) => {
    const cs = css(el);
    if (cs.display === 'inline' || el === document.body) return false;
    const edge = ['Top', 'Left'].every((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none' && alphaOf(cs[`border${s}Color`]) > 0.03);
    return edge || alphaOf(cs.backgroundColor) > 0.03 || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none';
  };
  const cards = shown.filter((el) => { const r = el.getBoundingClientRect(); return r.width >= 24 && r.height >= 16 && isCard(el); });
  const cardSet = new Set(cards);
  const interactive = new Set(shown.filter((el) => el.matches(interactiveSelector())));

  // card-spill: in-flow content outside its card's border, or eating a side padding of 8 px or more.
  if (want('card-spill')) {
    const leaves = [...texts.map((t) => ({ el: t.el, r: t.r, what: words(t.text), text: true })),
      ...[...interactive, ...shown.filter((e) => e.matches('img, video, canvas'))].map((el) => ({ el, r: el.getBoundingClientRect(), what: words((el.innerText || el.getAttribute('aria-label') || el.tagName.toLowerCase()).replace(/\s+/g, ' ').trim()) }))];
    const done = new Map();
    for (const leaf of leaves) {
      let marginOut = false;
      for (let p = leaf.text ? leaf.el : leaf.el.parentElement, from = leaf.text ? null : leaf.el; p && p !== document.body && p !== de; from = p, p = p.parentElement) {
        if (from) {
          const fs = css(from);
          if (fs.position === 'absolute' || fs.position === 'fixed') break; // placed on purpose (badge, popup, thumb)
          if (['Left', 'Right', 'Top', 'Bottom'].some((s) => parseFloat(fs[`margin${s}`]) < 0)) marginOut = true;
          if (fs.transform !== 'none' && !/^matrix\(1, 0, 0, 1, 0, 0\)$/.test(fs.transform)) break;
        }
        const cs = css(p);
        if (cardSet.has(p)) {
          const c = p.getBoundingClientRect();
          const over = { right: leaf.r.right - c.right, left: c.left - leaf.r.left, bottom: leaf.r.bottom - c.bottom, top: c.top - leaf.r.top };
          const pad = (s) => { const v = parseFloat(cs[`padding${s}`]); return v >= 8 && !marginOut ? v + (parseFloat(cs[`border${s}Width`]) || 0) : 0; };
          const into = { right: pad('Right') ? leaf.r.right - (c.right - pad('Right')) : 0, left: pad('Left') ? (c.left + pad('Left')) - leaf.r.left : 0 };
          const [side, by] = Object.entries(over).sort((x, y) => y[1] - x[1])[0];
          const [padSide, padBy] = Object.entries(into).sort((x, y) => y[1] - x[1])[0];
          const outside = by > (marginOut ? 6 : 1.5);
          if (outside || padBy > 3) {
            const n = done.get(p) || 0;
            done.set(p, n + 1);
            if (n < 1) {
              const onto = outside && cards.find((o) => o !== p && !o.contains(p) && !p.contains(o) && (() => { const b = o.getBoundingClientRect(); return Math.min(b.right, leaf.r.right) - Math.max(b.left, leaf.r.left) > 2 && Math.min(b.bottom, leaf.r.bottom) - Math.max(b.top, leaf.r.top) > 2; })());
              add('card-spill', leaf.el, outside ? `${leaf.what} sticks out of its card by ${px(by)} (${side})` : `${leaf.what} runs ${px(padBy)} into the card's ${padSide} padding`,
                'content inside its card', `card ${cssPath(p)}${onto ? `; lands on ${cssPath(onto)}` : ''}`, leaf.r);
            }
          }
          break; // judged against its nearest card only
        }
        // The padding may sit on a plain box inside the card: content that eats it reaches the card's edge all the same.
        if (p !== leaf.el && !/inline/.test(cs.display)) {
          const b = p.getBoundingClientRect(), pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
          const eats = Math.max(pl >= 8 ? b.left + pl - leaf.r.left : 0, pr >= 8 ? leaf.r.right - (b.right - pr) : 0);
          if (eats > 3 && !marginOut && !done.get(p)) {
            done.set(p, 1);
            add('card-spill', leaf.el, `${leaf.what} runs ${px(eats)} into the side padding around it`, 'content inside its box', `box ${cssPath(p)}`, leaf.r);
            break;
          }
        }
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') break; // cut or scrolled there: `clipped` owns it
      }
    }
  }

  // squeezed: a box far lower than the in-flow content in it (a flex child that was allowed to shrink to nothing).
  if (want('squeezed')) {
    for (const el of shown) {
      if (!el.children.length || interactive.has(el)) continue;
      const cs = css(el);
      if (/inline|contents/.test(cs.display) || cs.position === 'absolute' && el.getBoundingClientRect().height <= 2) continue;
      const r = el.getBoundingClientRect();
      if (r.height <= 2 && r.width <= 2) continue;
      if (/auto|scroll/.test(cs.overflowY) && r.height > 48) continue;
      let bottom = r.top, inside = 0;
      for (const k of el.children) {
        if (!isShown(k)) continue;
        const ks = css(k);
        if (ks.position === 'absolute' || ks.position === 'fixed' || ks.float !== 'none') continue;
        if (ks.transform !== 'none' && k.getAnimations().some((a) => a.playState === 'running')) continue; // on the move: a bouncing ball in its loader
        const kr = k.getBoundingClientRect();
        bottom = Math.max(bottom, kr.bottom);
        inside++;
      }
      const need = bottom - r.top;
      if (inside && need - r.height > 40 && r.height < need * 0.5) add('squeezed', el, `${Math.round(r.height)}px high around ${Math.round(need)}px of content`, 'a box as high as what is in it', null, r);
    }
  }

  // row-uneven: siblings of one kind on one line differ in height, in line or in spacing; or their matching parts do.
  if (want('row-uneven')) {
    const kind = (el) => `${el.tagName}.${[...el.classList][0] || ''}`;
    for (const box of shown) {
      if (box.children.length < 2) continue;
      const cs = css(box);
      if (!/flex|grid/.test(cs.display) || /flex/.test(cs.display) && cs.flexDirection.startsWith('column')) continue;
      const kids = [...box.children].filter((k) => isShown(k) && !ignored(k) && !['absolute', 'fixed'].includes(css(k).position) && css(k).transform === 'none');
      const groups = new Map();
      for (const k of kids) { const id = kind(k); if (!groups.has(id)) groups.set(id, []); groups.get(id).push(k); }
      for (const peers of groups.values()) {
        if (peers.length < 2) continue;
        // Cards and controls are judged whole; plain columns of one kind (two teams, three stats) only by their matching parts.
        const boxes = peers.every((p) => cardSet.has(p)) || peers.every((p) => interactive.has(p));
        if (!boxes && !(peers[0].classList.length && peers.every((p) => p.children.length > 1 && p.children.length === peers[0].children.length))) continue;
        const rows = [];
        for (const p of peers) {
          const r = p.getBoundingClientRect();
          const row = rows.find((x) => Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top) > Math.min(x.bottom - x.top, r.height) * 0.5);
          if (row) { row.items.push({ p, r }); row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom); } else rows.push({ top: r.top, bottom: r.bottom, items: [{ p, r }] });
        }
        for (const row of rows) {
          if (row.items.length < 2) continue;
          const spread = (f) => { const v = row.items.map(f); return Math.max(...v) - Math.min(...v); };
          const first = row.items[0];
          const where = { left: Math.min(...row.items.map((i) => i.r.left)), right: Math.max(...row.items.map((i) => i.r.right)), top: row.top, bottom: row.bottom };
          const what = `${row.items.length} × ${kind(first.p).toLowerCase()} in ${cssPath(box)}`;
          const dh = spread((i) => i.r.height), dt = spread((i) => i.r.top);
          const dw = spread((i) => i.r.width);
          if (boxes && dh > 1.5) { add('row-uneven', first.p, `heights differ by ${px(dh)}`, 'equal heights in one row (within 1.5px)', what, where); continue; }
          if (boxes && dt > 1.5) { add('row-uneven', first.p, `tops differ by ${px(dt)}`, 'one line (within 1.5px)', what, where); continue; }
          if (boxes && dw > 2 && row.items.every((i) => i.r.height >= 60)) { add('row-uneven', first.p, `widths ${row.items.map((i) => Math.round(i.r.width)).join(' / ')}px`, 'equal widths for cards of one kind in one row (within 2px)', what, where); continue; }
          const sorted = [...row.items].sort((a, b) => a.r.left - b.r.left);
          const gaps = sorted.slice(1).map((i, n) => i.r.left - sorted[n].r.right);
          if (boxes && gaps.length > 1 && kids.length === peers.length && Math.max(...gaps) - Math.min(...gaps) > 2) { add('row-uneven', first.p, `gaps ${gaps.map((g) => Math.round(g)).join(' / ')}px`, 'equal gaps in one row (within 2px)', what, where); continue; }
          // Matching parts of the cards in one row (badge, name, value) share a line. A crest is hidden from screen readers, not from the eye.
          const parts = (p) => { const m = new Map(); for (const d of p.querySelectorAll('[class]')) { if (d.closest('svg') || !(isShown(d) || d.getBoundingClientRect().height > 8 && d.getAttribute('aria-hidden') === 'true' && effectiveOpacity(d) > 0.3) || ['absolute', 'fixed'].includes(css(d).position)) continue; const id = kind(d); if (!m.has(id)) m.set(id, d); else m.set(id, null); } return m; };
          const maps = sorted.map((i) => ({ i, m: parts(i.p) }));
          for (const [id, d] of maps[0].m) {
            if (!d || !maps.every((x) => x.m.get(id))) continue;
            const tops = maps.map((x) => { const b = x.m.get(id).getBoundingClientRect(); return { top: b.top, mid: (b.top + b.bottom) / 2, bottom: b.bottom }; });
            const off = Math.min(...['top', 'mid', 'bottom'].map((k) => Math.max(...tops.map((t) => t[k])) - Math.min(...tops.map((t) => t[k]))));
            if (off > 2) { add('row-uneven', d, `${id.toLowerCase()} sits up to ${px(off)} higher or lower from card to card`, 'matching parts of cards in one row on one line (within 2px)', what, where); break; }
          }
        }
      }
    }
  }

  // chip-orphan: a row of small things that wraps and leaves one alone on the last line (a chip, a counter, a button).
  if (want('chip-orphan')) {
    for (const box of shown) {
      const cs = css(box);
      if (box.children.length < 3 || !/flex/.test(cs.display) || cs.flexWrap === 'nowrap' || cs.flexDirection.startsWith('column')) continue;
      const kids = [...box.children].filter((k) => isShown(k) && !['absolute', 'fixed'].includes(css(k).position)).map((k) => k.getBoundingClientRect());
      if (kids.length < 3 || kids.length > 8 || kids.some((r) => r.height > 48 || r.width > vw * 0.6)) continue;
      const lines = [];
      for (const r of kids) { const l = lines.find((x) => Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top) > 4); if (l) l.n++; else lines.push({ top: r.top, bottom: r.bottom, n: 1 }); }
      if (lines.length > 1 && lines[lines.length - 1].n === 1 && lines[0].n > 1) add('chip-orphan', box, `${kids.length} items on ${lines.length} lines, the last one alone`, 'one line, or lines that are evenly filled', null, box.getBoundingClientRect());
    }
  }

  // section-edge: a near miss between the edges of the page's sections (2 to 16 px), or a card that starts on the shared
  // edge and stops short of the other one. Plain text narrower than the cards around it is a choice.
  if (want('section-edge') && !scope && !dialog) {
    const main = document.querySelector('main');
    let box = main;
    while (box && [...box.children].filter(isShown).length === 1) box = [...box.children].find(isShown);
    const secs = box ? [...box.children].filter((k) => isShown(k) && !['absolute', 'fixed'].includes(getComputedStyle(k).position) && k.getBoundingClientRect().width > vw * 0.4) : [];
    for (const side of ['left', 'right']) {
      const at = secs.map((s) => ({ s, x: s.getBoundingClientRect()[side] }));
      const mode = at.map((a) => ({ x: a.x, n: at.filter((b) => Math.abs(a.x - b.x) <= 1.5).length })).sort((a, b) => b.n - a.n)[0];
      if (!mode) continue;
      if (mode.n < 2) { if (side === 'left') continue; mode.x = Math.max(...at.map((a) => a.x)); } // no shared right edge at all: measure against the widest
      const starts = (s) => { const l = secs.map((x) => x.getBoundingClientRect().left); return l.filter((x) => Math.abs(x - s.getBoundingClientRect().left) <= 1.5).length > 1; };
      const boxed = (s) => cardSet.has(s) || [...s.children].filter(isShown).some((k) => cardSet.has(k) && Math.abs(k.getBoundingClientRect().width - s.getBoundingClientRect().width) < 2);
      for (const a of at) { const d = Math.abs(a.x - mode.x); if (d > 1.5 && (d <= 16 || side === 'right' && boxed(a.s) && starts(a.s))) add('section-edge', a.s, `${side} edge ${px(a.x)}, the other sections ${px(mode.x)}`, 'sections share an edge', null, a.s.getBoundingClientRect()); }
    }
  }

  // empty-section: a card or a section with nothing to see in it.
  if (want('empty-section')) {
    for (const el of shown) {
      if (!(el.matches('section, article, aside') || cardSet.has(el))) continue;
      const r = el.getBoundingClientRect();
      if (['absolute', 'fixed'].includes(css(el).position) || r.height < 40 || r.width < 120 || interactive.has(el) || el.matches('img, video, canvas, iframe, input, textarea')) continue;
      if (css(el).backgroundImage.includes('url(')) continue;
      if (el.innerText.trim() || el.querySelector('svg, img, video, canvas, iframe, input, select, textarea, button, [role="progressbar"], [role="img"], [aria-label]')) continue;
      if ([...el.querySelectorAll('*')].some((k) => isShown(k) && isCard(k) && k.getBoundingClientRect().height > 3)) continue; // drawn with boxes (skeleton, bar)
      if (el.parentElement && el.closest('[aria-hidden="true"]')) continue;
      add('empty-section', el, `${Math.round(r.width)}×${Math.round(r.height)}px with nothing in it`, 'no empty box', null, r);
    }
  }

  for (const img of shown.filter((e) => e.tagName === 'IMG')) {
    const r = img.getBoundingClientRect();
    if (want('image-broken') && img.complete && img.naturalWidth === 0 && img.currentSrc) {
      add('image-broken', img, `did not load: ${img.currentSrc.slice(0, 100)}`, 'every picture loads, or its fallback shows', null, r);
    } else if (want('image-squashed') && img.naturalWidth > 1 && img.naturalHeight > 1 && css(img).objectFit === 'fill') {
      const cs = css(img), side = (a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
      const w = r.width - side('paddingLeft', 'paddingRight'), h = r.height - side('paddingTop', 'paddingBottom');
      const drawn = w / h, real = img.naturalWidth / img.naturalHeight;
      if (Math.abs(drawn / real - 1) > 0.05) add('image-squashed', img, `drawn ${Math.round(w)}×${Math.round(h)}, the file is ${img.naturalWidth}×${img.naturalHeight}`, 'the picture keeps its shape (within 5%)', null, r);
    }
  }

  // placeholder-cut: the hint in an empty field is wider than the field.
  if (want('placeholder-cut')) {
    const ctx = document.createElement('canvas').getContext('2d');
    for (const el of shown.filter((e) => e.matches('input[placeholder], textarea[placeholder]') && !e.value && e.placeholder)) {
      const cs = css(el);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const spacing = parseFloat(cs.letterSpacing) || 0;
      const need = ctx.measureText(el.placeholder).width + spacing * el.placeholder.length;
      // From offsetWidth: Chromium leaves an input's padding out of its clientWidth.
      const have = el.offsetWidth - ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
      if (el.tagName === 'INPUT' && need > have + 1) add('placeholder-cut', el, `"${el.placeholder}" needs ${Math.round(need)}px, the field has ${Math.round(have)}px`, 'the whole hint fits its field', null, el.getBoundingClientRect());
    }
  }

  // label-wraps: a button's, chip's or status line's few words on more than one line. line-gap: the lines of one text far apart.
  if (want('label-wraps') || want('line-gap')) {
    const seen = new Set();
    for (const t of texts) {
      if (seen.has(t.node) || t.lines < 2) continue;
      seen.add(t.node);
      const range = document.createRange();
      range.selectNodeContents(t.node);
      const tops = [...new Set([...range.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top)))].sort((a, b) => a - b);
      const fs = parseFloat(css(t.el).fontSize), pitch = tops.length > 1 ? Math.max(...tops.slice(1).map((v, i) => v - tops[i])) : 0;
      if (want('line-gap') && pitch > fs * 2) { add('line-gap', t.el, `lines ${px(pitch)} apart at ${px(fs)} text`, 'lines at most twice the text size apart', null, t.el.getBoundingClientRect()); continue; }
      const text = t.node.nodeValue.replace(/\s+/g, ' ').trim(), host = t.el.closest('button, .btn, .chip, .gf-status, [role="tab"]');
      // One long name that goes on after its own hyphen (Gilgeous-/Alexander) is no label of a few words.
      if (want('label-wraps') && host && !/^\p{Lu}[^\s-]{3,}-\p{Lu}[^\s-]{3,}$/u.test(text) && text.length <= 24 && host.getBoundingClientRect().height < 90 && (host.innerText || '').replace(/\s+/g, ' ').trim().length <= 48) add('label-wraps', t.el, `"${text}" on ${tops.length} lines`, 'a short label on one line', null, t.el.getBoundingClientRect());
    }
  }

  // word-broken: a word split over two lines with no hyphen. A web address or file name (30 characters or more without a
  // space) that is wider than its line can't break anywhere else; the longest user name has 20.
  if (want('word-broken')) {
    const seen = new Set();
    for (const t of texts) {
      if (seen.has(t.node) || t.lines < 2) continue;
      seen.add(t.node);
      const s = t.node.nodeValue, range = document.createRange();
      for (const m of s.matchAll(/[\p{Script=Latin}\d'’]{3,}/gu)) {
        const run = s.slice(0, m.index).match(/\S*$/)[0].length + s.slice(m.index).match(/^\S*/)[0].length;
        if (run >= 30) continue;
        range.setStart(t.node, m.index); range.setEnd(t.node, m.index + m[0].length);
        const tops = [...range.getClientRects()].filter((q) => q.width > 0.5).map((q) => q.top);
        if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 4) { add('word-broken', t.el, `"${m[0]}" is split over two lines`, 'a line breaks between words', null, t.el.getBoundingClientRect()); break; }
      }
    }
  }
  return out;
}

/**
 * Walk the page from top to bottom in small steps and report what a sticky or fixed part covers on the way: controls
 * and text under it (`sticky-cover`), and text that reads through a see-through top bar (`see-through-bar`). A top bar
 * and a bottom bar over the full width may cover what scrolls under them; so may the floating Play online button on the
 * way down (scrollsFree). Nothing else may.
 * Leaves the page where it was.
 */
export async function scrollCover({ step = 80, ignore = [], max = 160 } = {}) {
  const de = document.documentElement;
  const from = window.scrollY;
  const ignored = (el) => (ignore || []).some((s) => { try { return !!el.closest(s); } catch { return false; } });
  const found = new Map();
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  // A very long page is walked in bigger steps, never left half unseen.
  step = Math.max(step, Math.ceil((de.scrollHeight - de.clientHeight) / max));
  let nextFull = 0;
  for (let y = 0; ; y += step) {
    window.scrollTo({ top: y, behavior: 'instant' });
    await frame();
    const vh = de.clientHeight, vw = de.clientWidth;
    const texts = textBoxes(document.body, { inView: true });
    // Once per screenful also what lies over something without being sticky: a badge, a negative margin.
    const last = y + vh >= de.scrollHeight;
    if (y >= nextFull || last) {
      nextFull = y + vh * 0.7;
      for (const c of coverScan({ roots: [document.body], texts, ignored })) {
        const key = `${c.rule}|${cssPath(c.el)}`;
        if (layerOf(c.by) || layerOf(c.el) || found.has(key)) continue;
        found.set(key, { n: 1, y: Math.round(window.scrollY), rule: c.rule, selector: cssPath(c.el), measured: `${c.measured} at scroll position ${Math.round(window.scrollY)}px`, expected: c.expected, note: c.note });
      }
    }
    for (const c of coverScan({ roots: [document.body], texts, ignored, layersOnly: true })) {
      const key = `${cssPath(c.el)}|${cssPath(c.by)}`;
      const at = found.get(key);
      if (at) { at.n++; continue; }
      found.set(key, { n: 1, y: Math.round(window.scrollY), rule: 'sticky-cover', selector: cssPath(c.by), measured: `covers ${c.what} at scroll position ${Math.round(window.scrollY)}px`, expected: 'nothing covered by a sticky or fixed part at any scroll position', note: `covered: ${cssPath(c.el)}` });
    }
    for (const bar of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(bar);
      if (cs.position !== 'sticky' && cs.position !== 'fixed') continue;
      const b = bar.getBoundingClientRect();
      if (b.top > 1 || b.width < vw * 0.8 || b.height > vh * 0.4 || b.height < 20 || !isShown(bar)) continue;
      // The bar's own background, or one drawn on a ::before / ::after that spans the whole bar.
      const layers = [cs, ...['::before', '::after'].map((q) => getComputedStyle(bar, q)).filter((q) => q.content !== 'none' && q.position === 'absolute' && q.display !== 'none'
        && parseFloat(q.width) >= b.width - 2 && parseFloat(q.height) >= b.height - 4 && parseFloat(q.opacity) > 0.9)];
      const a = Math.max(...layers.map((q) => alphaOf(q.backgroundColor)));
      // A blur that hides text: 6 px or more, under a background that is not nearly clear itself.
      const blur = a >= 0.5 && layers.some((q) => parseFloat((/blur\(([\d.]+)/.exec(q.backdropFilter || '') || [])[1]) >= 6);
      if (a >= 0.94 || blur || cs.backgroundImage !== 'none' && a === 0) continue;
      const under = texts.find((t) => !bar.contains(t.el) && t.r.top < b.bottom - 4 && t.r.bottom > b.top + 4 && !ignored(t.el));
      const key = `bar|${cssPath(bar)}`;
      if (under && !found.has(key)) found.set(key, { n: 1, y: Math.round(window.scrollY), rule: 'see-through-bar', selector: cssPath(bar), measured: `"${under.text.slice(0, 40)}" reads through the bar at scroll position ${Math.round(window.scrollY)}px (background ${Math.round(a * 100)}% opaque, no blur that hides it)`, expected: 'a solid bar, or one that blurs what is under it' });
    }
    if (last) break;
  }
  window.scrollTo({ top: from, behavior: 'instant' });
  await frame();
  const byLayer = {};
  return [...found.values()].filter((f) => { byLayer[f.selector] = (byLayer[f.selector] || 0) + 1; return byLayer[f.selector] <= 3; }).map(({ n, y, ...f }) => f);
}

/**
 * Is each of `needs` ([{ selector, what, part? }]) on the screen now, without scrolling and not under a bar?
 * `part` (0..1, default 1): how much of its height must show. Missing elements are reported as missing.
 */
export function inViewScan({ needs, when }) {
  const vh = document.documentElement.clientHeight, vw = document.documentElement.clientWidth;
  let top = 0;
  for (const el of document.querySelectorAll('nav, header, [class*="nav"]')) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if ((cs.position === 'sticky' || cs.position === 'fixed') && r.top <= 1 && r.width > vw * 0.8 && r.height < vh * 0.4) top = Math.max(top, r.bottom);
  }
  const out = [];
  for (const { selector, what, part = 1 } of needs) {
    const el = [...document.querySelectorAll(selector)].find(isShown);
    if (!el) { out.push({ rule: 'out-of-view', selector, measured: `${when}: ${what} is not there`, expected: `${what} on the screen` }); continue; }
    const r = el.getBoundingClientRect();
    const seen = Math.min(r.bottom, vh) - Math.max(r.top, top);
    const across = Math.min(r.right, vw) - Math.max(r.left, 0);
    if (seen >= Math.min(r.height, vh - top) * part - 1.5 && across >= Math.min(r.width, vw) * part - 1.5) continue;
    const ci = clipInfo(el);
    out.push({ rule: 'out-of-view', selector: cssPath(el), measured: `${when}: ${what} at ${across < Math.min(r.width, vw) * part - 1.5 ? `x ${Math.round(r.left)}–${Math.round(r.right)} of ${vw}, ` : ''}y ${Math.round(r.top)}–${Math.round(r.bottom)} of ${vh}${top ? ` (bar to ${Math.round(top)})` : ''}`, expected: `${what} on the screen without scrolling`, rect: ci.rect ? { x: r.left, y: r.top, w: r.width, h: r.height } : null });
  }
  return out;
}

/** Every visible text field: text of 16 px or more on touch (iOS zooms in below that), a name for screen readers, an autocomplete hint where the browser can fill it. */
export function formScan({ scope = null, touch = false } = {}) {
  const roots = scope ? [...document.querySelectorAll(scope)] : [topDialog() || document.body];
  const out = [];
  const add = (rule, el, measured, expected) => { const r = el.getBoundingClientRect(); out.push({ rule, selector: cssPath(el), measured, expected, rect: { x: r.left, y: r.top, w: r.width, h: r.height } }); };
  const FIELDS = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="button"]):not([type="submit"]), textarea, select';
  for (const el of new Set(roots.flatMap((r) => [...r.querySelectorAll(FIELDS)]))) {
    if (!isShown(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (touch && fs < 15.99) add('field-zoom', el, `${fs}px text`, '≥ 16px on touch (a phone zooms the page in below that)');
    const byId = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((i) => document.getElementById(i)).filter(Boolean).map((e) => e.textContent).join(' ');
    const name = (el.getAttribute('aria-label') || byId || (el.labels && [...el.labels].map((l) => l.textContent).join(' ')) || el.title || '').trim();
    if (!name) add('field-name', el, el.placeholder ? `only a placeholder ("${el.placeholder}")` : 'no name', 'a label or aria-label');
    const type = el.type, hint = (el.getAttribute('autocomplete') || '').trim();
    const about = `${el.name} ${el.id} ${name} ${el.placeholder || ''}`.toLowerCase();
    const personal = type === 'password' || type === 'email' || type === 'tel' || /\b(e-?mail|user ?name|password)\b/.test(about);
    if (personal && !hint) add('field-autocomplete', el, 'no autocomplete', type === 'password' ? 'current-password or new-password' : 'email or username');
    if (type === 'password' && hint && !/(current|new)-password|one-time-code|off/.test(hint)) add('field-autocomplete', el, `autocomplete="${hint}"`, 'current-password or new-password');
  }
  return out;
}
