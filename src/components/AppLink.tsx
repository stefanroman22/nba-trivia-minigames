"use client";
import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { useNavigate } from "../hooks/useNavigate";

/** An in-app text link: a real <a href> (crawlable, a modified click opens a tab) whose plain click
 *  plays the page transition (UI-17). A link to another site is left to the browser.
 *  `confirm` is asked before a plain click leaves the page (useRoomGuard's confirmLeave). */
export default function AppLink({ href, confirm, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; confirm?: () => Promise<boolean> }) {
  const navigate = useNavigate();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (e.currentTarget.origin !== window.location.origin) return;
    e.preventDefault();
    if (confirm) void confirm().then((ok) => { if (ok) navigate(href); });
    else navigate(href);
  };
  return <a {...rest} href={href} onClick={onClick} />;
}
