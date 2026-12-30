import { useEffect, useRef, useState } from "react";
import copy from "copy-to-clipboard";
import { roomInviteUrl } from "../../utils/roomInvite";
import { shareLink } from "../../utils/shareResult";

const SAID_MS = 1800;

/** The two ways to get friends into the room on this page: its code, and a link to the page with the code in it. */
export function useRoomShare(code: number | null) {
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const linkTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => { window.clearTimeout(copyTimer.current); window.clearTimeout(linkTimer.current); }, []);

  const copyCode = () => {
    if (code === null) return;
    copy(String(code));
    setCopied(true);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), SAID_MS);
  };
  // Copied, and on a phone the share sheet opens too. The link alone, so it can also be pasted in a browser.
  const sendLink = async () => {
    if (code === null) return;
    const { copied: linkDone, closed } = shareLink(roomInviteUrl(window.location.pathname, code));
    if (!(await linkDone)) return;
    window.clearTimeout(linkTimer.current);
    setLinkCopied(true);
    await closed; // still says so when the player is back from the share sheet
    window.clearTimeout(linkTimer.current);
    linkTimer.current = window.setTimeout(() => setLinkCopied(false), SAID_MS);
  };
  return { copied, copyCode, linkCopied, sendLink };
}
