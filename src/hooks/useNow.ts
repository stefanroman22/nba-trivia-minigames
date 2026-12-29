import { useEffect, useState } from "react";

/** The current time in ms, refreshed every minute (or `everyMs`), for "2 hours ago" and "too late" labels. */
export function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(t);
  }, [everyMs]);
  return now;
}
