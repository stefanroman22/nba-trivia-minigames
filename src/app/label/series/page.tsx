import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SeriesLabeler from "../../../views/SeriesLabeler";

// Owner tool for the dev site and local runs only: production answers 404 (and robots.ts keeps crawlers off every
// non-production build).
export const metadata: Metadata = {
  title: "Label playoff series",
  robots: { index: false, follow: false },
};

export default function SeriesLabelerPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <SeriesLabeler />;
}
