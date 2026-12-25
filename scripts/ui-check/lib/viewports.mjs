// The 7 viewports from spec §2 (StatCounter worldwide, in-browser sizes) that run every check, plus 5 look sizes
// (2026-12-25) that run only the tests about how a screen looks: layout breaks at a size, not at a rule. Ids and sizes
// are fixed. A look size runs the tests whose title carries @sizes; keyboard-390 (a 390 px phone with its keyboard open)
// runs the ones with @keys, the screens that have a field.
// Phones: isMobile + touch, DPR 2. Tablets: touch, DPR 2. Desktop: DPR 1.
const vp = (id, width, height, cls, core, look = null) => ({
  id, width, height, cls, core, look,
  isMobile: cls === 'phone',
  hasTouch: cls !== 'desktop',
  deviceScaleFactor: cls === 'desktop' ? 1 : 2,
});

export const VIEWPORTS = {
  'phone-360': vp('phone-360', 360, 720, 'phone', false),
  'phone-390': vp('phone-390', 390, 664, 'phone', true),
  'phone-414': vp('phone-414', 414, 715, 'phone', false),
  'tablet-768': vp('tablet-768', 768, 954, 'tablet', true),
  'tablet-1280': vp('tablet-1280', 1280, 720, 'tablet', false),
  'desktop-1366': vp('desktop-1366', 1366, 657, 'desktop', true),
  'desktop-1920': vp('desktop-1920', 1920, 969, 'desktop', false),
  'phone-320': vp('phone-320', 320, 568, 'phone', false, 'sizes'),
  'sideways-844': vp('sideways-844', 844, 390, 'phone', false, 'sizes'),
  'tablet-820': vp('tablet-820', 820, 1180, 'tablet', false, 'sizes'),
  'tablet-1024': vp('tablet-1024', 1024, 768, 'tablet', false, 'sizes'),
  'keyboard-390': vp('keyboard-390', 390, 380, 'phone', false, 'keys'),
};

/** The viewports that run every check of a suite. */
export const FULL = Object.keys(VIEWPORTS).filter((id) => !VIEWPORTS[id].look);
/** The five sizes a changed screen is looked at before it is handed over (frontend-engine, scripts/team/qa.mjs). */
export const HANDOVER = ['phone-320', 'phone-390', 'sideways-844', 'tablet-820', 'desktop-1366'];

export const CORE = ['phone-390', 'tablet-768', 'desktop-1366'];

export const MP_PAIRS = {
  pairA: ['desktop-1366', 'phone-390'],
  pairB: ['phone-360', 'desktop-1920'],
  pairC: ['tablet-768', 'tablet-1280'],
  pairD: ['phone-414', 'phone-390'],
  // Look pairs: specs/multiplayer/look.spec.mjs only.
  pairE: ['phone-320', 'sideways-844'],
  pairF: ['tablet-820', 'tablet-1024'],
};

export const LOOK_PAIRS = ['pairE', 'pairF'];

/** Playwright browser-context options for a viewport id. */
export function contextOptions(id) {
  const v = VIEWPORTS[id];
  if (!v) throw new Error(`unknown viewport id "${id}" (known: ${Object.keys(VIEWPORTS).join(', ')})`);
  return {
    viewport: { width: v.width, height: v.height },
    isMobile: v.isMobile,
    hasTouch: v.hasTouch,
    deviceScaleFactor: v.deviceScaleFactor,
  };
}
