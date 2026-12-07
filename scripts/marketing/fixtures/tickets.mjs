// Test fixtures: a valid ticket file's text with the parts a test varies.
export const ticketText = ({ id = 'mkt-test', rank = 1, gate = 'pipeline', decision = '', after = '', extra = '', done = '- `node --test x.test.mjs` passes.' } = {}) => `---
id: ${id}
title: A test ticket
rank: ${rank}
gate: ${gate}
${decision ? `decision: ${decision}\n` : ''}kind: growth
effect: high
category: frontend
priority: P2
difficulty: standard
measure: plays 28 days after ship
${after ? `after: ${after}\n` : ''}---
## Goal
Players can do a thing, because it grows the site.${extra}

## Context
- Where it lives.

## Scope
- What to change.

## Constraints
- What not to touch.

## Done when
${done}
`;
