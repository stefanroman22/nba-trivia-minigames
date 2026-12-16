// Selftest for the games adapters' typed-name lookup (games/helpers.mjs lookupIds / pickGuessId), a port of
// src/utils/questions.ts buildNameLookup().resolveIds and pickGuessId: namesakes are all reachable, an exact full name or
// alias wins outright, a suffix-less name finds the suffixed player, a suffix the player lacks falls back, and the
// round's target wins among the ids. The names are the NAMES of scripts/test-name-lookup.mjs (the app's own test), and the
// expected ids per typed text are that test's results for resolveIds. Pure node, no browser.
import { test, expect } from '@playwright/test';
import { lookupIds, pickGuessId } from '../../games/helpers.mjs';

const NAMES = [
  { id: 698, full_name: 'Eddie Johnson', aliases: [] },
  { id: 77144, full_name: 'Eddie Johnson', aliases: [] },
  { id: 56, full_name: 'Gary Payton', aliases: [] },
  { id: 1627780, full_name: 'Gary Payton II', aliases: [] },
  { id: 1626171, full_name: 'Bobby Portis Jr.', aliases: [] },
  { id: 3, full_name: 'Steven Smith', aliases: ['Steve Smith'] },
  { id: 1495, full_name: "Shaquille O'Neal", aliases: ['Shaq'] },
  { id: 1626164, full_name: 'Karl-Anthony Towns', aliases: [] },
  { id: 920, full_name: 'A.C. Green', aliases: [] },
  { id: 201144, full_name: 'Mike Conley', aliases: [] },
  { id: 203077, full_name: 'Nikola Jokić', aliases: ['Nikola Jokic'] },
];

test('[ST-NAME-LOOKUP] adapter name lookup: namesakes, exact-first, suffix fallbacks and the target preference match the app', () => {
  const resolve = lookupIds(NAMES);

  // Passes: what the app's resolveIds returns for each typed text
  const cases = {
    'Eddie Johnson': [698, 77144],
    'eddie johnson': [698, 77144],
    'Gary Payton': [56], // exact full name wins, never Gary Payton II
    'Gary Payton II': [1627780],
    'Bobby Portis': [1626171], // suffix-less finds the suffixed player
    'Bobby Portis Jr.': [1626171],
    'Mike Conley Jr': [201144], // a suffix the name does not carry falls back
    'Mike Conley Jr.': [201144],
    'Steve Smith': [3], // alias
    Shaq: [1495],
    'Shaquille O Neal': [1495],
    'Shaquille ONeal': [1495],
    'Karl Anthony Towns': [1626164],
    'karlanthony towns': [1626164],
    'A C Green': [920],
    'AC Green': [920],
    'Nikola Jokic': [203077],
    'Nobody Here': [],
  };
  for (const [typed, ids] of Object.entries(cases)) expect(resolve(typed), typed).toEqual(ids);

  // The target wins among a namesake's ids: the second of two Eddie Johnsons resolves to itself, the first to itself
  const eddies = resolve('Eddie Johnson');
  expect(pickGuessId(eddies, 77144)).toBe(77144);
  expect(pickGuessId(eddies, 698)).toBe(698);
  // No target among the ids: the first id `accept` allows (every one when omitted), else null
  expect(pickGuessId(eddies, 5)).toBe(698);
  expect(pickGuessId(eddies, null)).toBe(698);
  expect(pickGuessId(eddies, undefined, (id) => id === 77144)).toBe(77144);
  expect(pickGuessId(eddies, 5, (id) => id !== 698)).toBe(77144);
  expect(pickGuessId(resolve('Gary Payton'), 1627780)).toBe(56); // exact only, the namesake II is not an id
  expect(pickGuessId([], 77144)).toBeNull();
  expect(pickGuessId(eddies, 5, () => false)).toBeNull();

  // A returned list is a copy: mutating it never changes the lookup
  eddies.push(1);
  expect(resolve('Eddie Johnson')).toEqual([698, 77144]);

  // Must still fail: the checks the adapters rely on
  expect(pickGuessId(eddies.slice(0, 2), 77144), 'the target is not the first claimant').not.toBe(698);
  // A namesake is never a safe miss: its ids list is not exactly [that id]
  expect(resolve('Eddie Johnson').length, 'namesake name is ambiguous').toBeGreaterThan(1);
  expect(resolve('Eddie Johnson')).not.toEqual([698]);
  expect(resolve('Eddie Johnson')).not.toEqual([77144]);
  // "Gary Payton" never reaches Gary Payton II, so typing it never claims him
  expect(resolve('Gary Payton')).not.toContain(1627780);
  // Unknown text resolves to nothing, so it can never be picked
  expect(pickGuessId(resolve('Nobody Here'), 77144)).toBeNull();
});
