import type { ReactNode } from "react";

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  /** The title is the page's own heading: an h1, larger. */
  page?: boolean;
}

export default function SectionHeader({ title, subtitle, action, page = false }: SectionHeaderProps) {
  const Heading = page ? "h1" : "h2";
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
      <div>
        <Heading className="font-display" style={page ? { fontSize: "clamp(28px, 6vw, 40px)", lineHeight: 1.1 } : { fontSize: "clamp(22px, 3vw, 28px)" }}>{title}</Heading>
        {subtitle && <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
