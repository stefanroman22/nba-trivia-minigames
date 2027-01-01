import { useState } from "react";
import "../../styles/Series.css";

/** A line that runs out at `until` (a moment on this device's clock). */
export default function CountdownBar({ until }: { until: number }) {
  const [ms] = useState(() => Math.max(0, until - Date.now()));
  return <span className="sb-bar" aria-hidden="true"><i style={{ animationDuration: `${ms}ms` }} /></span>;
}
