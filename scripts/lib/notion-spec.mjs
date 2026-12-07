// Pure spec assembly for a Notion task card: body blocks + Attachments property + comments.
// `download(url, index)` is injected so this stays testable; it returns a local path or null.
const FAILED = "[Image attached: DOWNLOAD FAILED — an image exists on this card but could not be fetched; ask the owner to re-upload it directly in Notion before building]";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)(\?|$)/i;

const plain = (rich) => (rich || []).map((t) => t.plain_text).join("");
const fileUrl = (f) => (f.type === "external" ? f.external?.url : f.file?.url);

export async function assembleSpec({ blocks = [], files = [], comments = [], botId, download }) {
  let index = 0;
  const out = [];
  const grab = async (url, label, name) => {
    const path = await download(url, index++, name);
    if (!path) return FAILED;
    return label ? `[File attached: ${path} (${label})]` : `[Image attached: ${path}]`;
  };

  for (const b of blocks) {
    if (b.type === "image") { out.push(await grab(fileUrl(b.image))); continue; }
    const rich = b[b.type]?.rich_text;
    if (!rich) continue;
    const prefix = b.type.startsWith("heading") ? "## " : b.type === "bulleted_list_item" ? "- " : "";
    out.push(prefix + plain(rich));
  }

  for (const f of files) {
    const url = fileUrl(f);
    const isImage = IMAGE_EXT.test(f.name || "") || IMAGE_EXT.test(url || "");
    out.push(await grab(url, isImage ? null : f.name || "file", f.name));
  }

  for (const c of comments) {
    // The pipeline's own comments are not part of the spec, with two exceptions that the next attempt must read:
    // the owner's answer to a held card, which scripts/notion.mjs release-card records for him ("OWNER-DECISION:
    // approved" or "changes — <his note>"), and the guidance triage-card leaves after a failed card's one triage.
    const own = c.created_by?.id === botId;
    if (own) {
      const day = String(c.created_time || "").slice(0, 10);
      const decision = plain(c.rich_text).match(/^OWNER-DECISION:\s*(.+)$/s);
      if (decision) out.push(`## Owner decision (${day})`, decision[1].trim());
      const guidance = plain(c.rich_text).match(/^TRIAGE-GUIDANCE:\s*(.+)$/s);
      if (guidance) out.push(`## Triage guidance (${day})`, guidance[1].trim());
      continue;
    }
    const who = c.created_by?.name || "owner";
    out.push(`## Comment (${who}, ${String(c.created_time || "").slice(0, 10)})`);
    const body = plain(c.rich_text);
    if (body) out.push(body);
    for (const a of c.attachments || []) {
      const isImage = a.category === "image";
      out.push(await grab(a.file?.url, isImage ? null : a.category || "file"));
    }
  }
  return out.join("\n");
}

/**
 * Stefan's answer to a held card, as data. Only the pipeline's own comments count (a card body or a person's comment
 * that merely contains the words is not an answer), and only an answer written after the card was last held: an old
 * "approved" says nothing about work that was held again since.
 * @param {object[]} comments Notion comments, any order
 * @param {string} botId the integration's user id
 * @returns {{ decision: "approved"|"changes", note: string, at: string } | null}
 */
export function ownerDecisionOf(comments, botId) {
  const own = (comments || []).filter((c) => c.created_by?.id === botId).map((c) => ({ at: String(c.created_time || ""), text: plain(c.rich_text) })).sort((a, b) => a.at.localeCompare(b.at));
  let answer = null;
  for (const c of own) {
    if (c.text.includes("🟡 held for the owner")) { answer = null; continue; }
    const m = c.text.match(/^OWNER-DECISION:\s*(approved|changes)\b\s*(?:—|-)?\s*([\s\S]*)$/);
    if (m) answer = { decision: m[1], note: m[2].trim(), at: c.at };
  }
  return answer;
}
