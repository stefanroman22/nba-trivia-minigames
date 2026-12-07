// <home>/board-cards.json: fingerprint → { key, card, url, title, status, run, at, decision } (card: a board ticket id,
// docs/team/BOARD.md). A mirror of what board-push decided, for speed and for humans; the board (the ticket's `source`)
// is the truth. It replaced notion-cards.json (fingerprint → Notion page id) on 2026-12-07: when the new file does not
// exist yet, readLedger reads the old one, so no fingerprint is forgotten (advisories are never filed twice). Its Notion
// ids are simply not found on the board; the first write saves everything under the new name.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { uicHome } from './home.mjs';

export const LEDGER_FILE = 'board-cards.json';
export const LEGACY_LEDGER_FILE = 'notion-cards.json';
export const ledgerPath = (home = uicHome()) => path.join(home, LEDGER_FILE);

const readJson = (file) => {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return {}; }
};

/** The ledger at `file`; when it does not exist, the old notion-cards.json next to it; else {}. */
export function readLedger(file = ledgerPath()) {
  const cur = readJson(file);
  if (cur) return cur;
  return (path.basename(file) === LEDGER_FILE && readJson(path.join(path.dirname(file), LEGACY_LEDGER_FILE))) || {};
}

/** Merge entries ({ fp: {...} }) into the ledger file (atomic rename). */
export function recordLedger(entries, file = ledgerPath()) {
  const all = { ...readLedger(file), ...entries };
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
  renameSync(tmp, file);
  return all;
}
