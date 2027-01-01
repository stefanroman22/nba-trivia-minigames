import { useState } from "react";
import "../../styles/Series.css";

/** A line that runs out at `until` (a moment on this device's clock), read once: a new moment is a new key. `waits`: it only stands there, full. */
export default function CountdownBar({ until, waits = false }: { until: number; waits?: boolean }) {
  const [ms] = useState(() => Math.max(0, until - Date.now()));
  return <span className="sb-bar" aria-hidden="true"><i style={waits ? { animation: "none" } : { animationDuration: `${ms}ms` }} /></span>;
}
