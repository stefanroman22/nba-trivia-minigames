// Prints how often the agent's design verdict matched the owner's answer (docs/team/design-verdicts.json), next to the
// score of always approving: when nearly every answer is a yes, a high rate alone proves little.
import { readFileSync } from "node:fs";

const file = process.argv[2] || new URL("../../docs/team/design-verdicts.json", import.meta.url);
const { rows } = JSON.parse(readFileSync(file, "utf8"));
const answered = rows.filter((r) => r.his?.answer === "yes" || r.his?.answer === "no");
const agrees = (r) => (r.agent.verdict === "pass") === (r.his.answer === "yes");
const line = (label, n) => `${label}: ${n} of ${answered.length} (${answered.length ? Math.round((100 * n) / answered.length) : 0}%)`;

console.log(line("agreement", answered.filter(agrees).length));
console.log(line("always approve would score", answered.filter((r) => r.his.answer === "yes").length));
for (const r of answered.filter((x) => !agrees(x))) console.log(`miss: ${r.ticket}: agent ${r.agent.verdict}, owner ${r.his.answer}`);
