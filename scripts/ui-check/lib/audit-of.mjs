// The audit of a browser context, for code that is handed only a page (the game adapters, also through the online view
// of lib/mp-play.mjs, whose page is a Proxy with the same context()). createAudit registers itself here.
const audits = new WeakMap();
export const registerAudit = (page, audit) => { audits.set(page.context(), audit); };
export const auditOf = (page) => audits.get(page.context()) || null;
