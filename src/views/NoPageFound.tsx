"use client";
import { useNavigate } from "../hooks/useNavigate";
import { motion } from "framer-motion";
import { Button } from "../components/ui";

// Two pages share this layout: an unknown address (app/not-found.tsx, a real 404) and the "Coming soon"
// tile's page (app/coming-soon). Each says only what is true of it.
const COPY = {
  "not-found": {
    chip: null,
    big: "404",
    title: "Page not found",
    body: "This page doesn\u2019t exist or has moved. Head back and pick a game.",
  },
  "coming-soon": {
    chip: "NEW GAME IN THE WORKS",
    big: "Soon",
    title: "Nothing here yet",
    body: "Our team is warming up on the sidelines, check back soon for new challenges.",
  },
} as const;

const NoPageFound = ({ variant = "not-found" }: { variant?: keyof typeof COPY }) => {
  const navigate = useNavigate();
  const copy = COPY[variant];

  return (
    <div
      style={{
        background: "var(--bg)",
        color: "var(--text)",
        minHeight: "70vh",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        padding: "3rem 1.5rem",
        textAlign: "center",
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 220, damping: 22 }}
        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, maxWidth: 460 }}
      >
        {copy.chip && (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 14px",
            borderRadius: 999,
            border: "1px solid var(--line2)",
            background: "var(--brand-soft)",
            color: "var(--brand)",
            fontSize: 11,
            letterSpacing: 1.5,
            fontWeight: 600,
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--brand)", boxShadow: "0 0 0 4px var(--brand-soft)" }} />
          {copy.chip}
        </span>
        )}

        <h1 className="font-display gradient-orange" style={{ fontSize: "clamp(3.5rem, 16vw, 6rem)", lineHeight: 1 }}>{copy.big}</h1>
        <h2 className="font-display" style={{ fontSize: "clamp(1.4rem, 6vw, 2rem)" }}>{copy.title}</h2>
        <p style={{ fontSize: "1rem", color: "var(--muted)", lineHeight: 1.55, maxWidth: "42ch" }}>
          {copy.body}
        </p>
        <Button size="lg" onClick={() => navigate("/")} style={{ marginTop: 8 }}>
          Back to games
        </Button>
      </motion.div>
    </div>
  );
};

export default NoPageFound;
