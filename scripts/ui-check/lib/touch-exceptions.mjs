// The only touch targets that may be smaller than 44×44 px on a touch screen (rule `tap-target-touch`, a failure since
// 2026-12-25). Links inside running text are exempt in the detector itself (WCAG 2.5.8). Each entry still has a floor, and
// a reason that is about the target, not about the work of fixing it. Adding one is the owner's
// decision (UI-36): report the target and what stands in the way, never add it to get a check green.
export const TOUCH_EXCEPTIONS = [
  { selector: '.wk-key', w: 20, h: 36, why: 'ten letter keys share one row (a 320 px phone leaves 28 px each), and three rows share a phone held sideways with the board' },
];
