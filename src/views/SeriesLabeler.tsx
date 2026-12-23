"use client";
/**
 * Owner tool (dev site and local only, app/label/series): label playoff series Easy / Medium / Hard, one card at a
 * time or from the full list. A series without a pick shows the level of the rule (utils/seriesDifficulty.ts), the
 * ones it is least sure about first. Picks stay in this browser; "Copy picks" gives the text to paste into the chat.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Field, Select } from "../components/ui";
import TeamBadge from "../components/ui/TeamBadge";
import SegmentedTabs from "../components/motion/SegmentedTabs";
import SwapText from "../components/motion/SwapText";
import { fetchWholePool } from "../utils/pool";
import { isUnsure, seriesDifficulty } from "../utils/seriesDifficulty";
import { LEVELS, decadeOf, loadPicks, offerOrder, picksText, savePicks, type SeriesPicks } from "../utils/seriesLabels";
import type { Difficulty, PlayoffSeries } from "../types/types";
import "../styles/SeriesLabeler.css";

const PAGE_SIZE = 40;
const ROUNDS = ["First Round", "Conference Semifinals", "Conference Finals", "NBA Finals", "Division Round Robin"];
const KEYS: Record<string, Difficulty> = { "1": "easy", "2": "medium", "3": "hard" };
type Show = "all" | "mine" | "unsure" | Difficulty;

const resultOf = (s: PlayoffSeries) => {
  const [w, l] = s.winner === s.team_a ? [s.team_a_wins, s.team_b_wins] : [s.team_b_wins, s.team_a_wins];
  return `${s.winner} won ${w}-${l}`;
};

export default function SeriesLabeler() {
  const [rows, setRows] = useState<PlayoffSeries[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<SeriesPicks>({});
  const [stored, setStored] = useState(true);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [showResult, setShowResult] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "manual">("");
  const [show, setShow] = useState<Show>("all");
  const [decade, setDecade] = useState("");
  const [round, setRound] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    fetchWholePool("playoff").then((res) => {
      if (!live) return;
      if (!res.success || !res.data) return setError("The series could not be loaded. Reload the page to try again.");
      const ordered = offerOrder(res.data as PlayoffSeries[]);
      const saved = loadPicks();
      setPicks(saved);
      setRows(ordered);
      setCurrentId(ordered.find((r) => !saved[r.match_id])?.match_id ?? null);
    });
    return () => { live = false; };
  }, []);

  const current = rows.find((r) => r.match_id === currentId) ?? null;
  // Your pick, or the rule's level where you made none.
  const counts = useMemo(() => {
    const c = { easy: 0, medium: 0, hard: 0 };
    for (const r of rows) c[picks[r.match_id]?.level ?? seriesDifficulty(r)] += 1;
    return c;
  }, [rows, picks]);
  const total = Object.keys(picks).length;
  const unsure = useMemo(() => rows.filter(isUnsure), [rows]);
  const checked = unsure.filter((r) => picks[r.match_id]).length;
  const changed = rows.filter((r) => picks[r.match_id] && picks[r.match_id].level !== seriesDifficulty(r)).length;
  const done = unsure.length > 0 && checked === unsure.length;

  const write = (next: SeriesPicks) => {
    setPicks(next);
    setStored(savePicks(next));
    setCopied("");
  };
  const open = (id: string | null, nextPicks = picks) => {
    setCurrentId(id);
    setNote((id && nextPicks[id]?.note) || "");
  };
  /** The next series in the offered order without a pick (skipped ones come back once nothing else is left). */
  const nextOpen = (from: PlayoffSeries, nextPicks: SeriesPicks, skip: Set<string>) => {
    const i = rows.indexOf(from);
    const rest = [...rows.slice(i + 1), ...rows.slice(0, i)].filter((r) => !nextPicks[r.match_id]);
    return (rest.find((r) => !skip.has(r.match_id)) ?? rest[0])?.match_id ?? null;
  };

  const pick = (level: Difficulty) => {
    if (!current) return;
    const text = note.trim();
    const next = { ...picks, [current.match_id]: text ? { level, note: text } : { level } };
    write(next);
    setTrail((t) => [...t, current.match_id]);
    open(nextOpen(current, next, skipped), next);
  };
  const skip = () => {
    if (!current) return;
    const s = new Set(skipped).add(current.match_id);
    setSkipped(s);
    setTrail((t) => [...t, current.match_id]);
    open(nextOpen(current, picks, s));
  };
  const back = () => {
    const id = trail[trail.length - 1];
    if (!id) return;
    setTrail((t) => t.slice(0, -1));
    open(id);
  };

  const setLevel = (s: PlayoffSeries, level: Difficulty) => {
    const next = { ...picks };
    if (next[s.match_id]?.level === level) delete next[s.match_id];
    else next[s.match_id] = { ...next[s.match_id], level };
    write(next);
    if (s.match_id === currentId && next[s.match_id]) open(nextOpen(s, next, skipped), next);
    else if (!currentId) open(s.match_id, next);
  };

  // 1 / 2 / 3 label the card, wherever the focus is except in a text box or a picker.
  const pickRef = useRef(pick);
  useEffect(() => { pickRef.current = pick; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [role=combobox], [role=listbox]")) return;
      const level = KEYS[e.key];
      if (level) pickRef.current(level);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(picksText(picks));
      setCopied("ok");
    } catch {
      setCopied("manual");
    }
  };

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => {
        const own = picks[r.match_id]?.level;
        if (show === "mine" && !own) return false;
        if (show === "unsure" && !isUnsure(r)) return false;
        if ((show === "easy" || show === "medium" || show === "hard") && (own ?? seriesDifficulty(r)) !== show) return false;
        if (decade && decadeOf(r.season) !== decade) return false;
        if (round && r.round !== round) return false;
        return !q || `${r.season} ${r.team_a} ${r.team_b}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.season.localeCompare(a.season) || ROUNDS.indexOf(b.round) - ROUNDS.indexOf(a.round) || a.match_id.localeCompare(b.match_id));
  }, [rows, picks, show, decade, round, query]);

  const decades = useMemo(() => [...new Set(rows.map((r) => decadeOf(r.season)))].sort().reverse(), [rows]);
  const tabs: { key: Show; label: string }[] = [
    { key: "all", label: `All ${rows.length}` },
    { key: "unsure", label: `Not sure ${unsure.length}` },
    { key: "mine", label: `Yours ${total}` },
    ...LEVELS.map((l) => ({ key: l.key as Show, label: `${l.label} ${counts[l.key]}` })),
  ];

  return (
    <main className="sl">
      <header className="sl-head">
        <h1 className="font-display sl-title">How hard is this series?</h1>
        <p className="sl-lead">Players see the season, the round and the two teams, then pick the winner. Every series now has a level from your rule. Change the ones that feel wrong to you.</p>
      </header>

      <section className="sl-progress" aria-label="Your picks">
        <div className="sl-progress-row">
          <span className="tnum" aria-live="polite">{counts.easy} easy · {counts.medium} medium · {counts.hard} hard</span>
          <Button size="sm" variant={done ? "primary" : "secondary"} disabled={!total} onClick={copy}>
            <SwapText swapKey={copied} reserveWidth={["Copy picks", "Copied"]}>{copied === "ok" ? "Copied" : "Copy picks"}</SwapText>
          </Button>
        </div>
        <div className="sl-track"><div className="sl-fill" style={{ transform: `scaleX(${unsure.length ? checked / unsure.length : 0})` }} /></div>
        <p className="sl-hint">
          {!stored
            ? "This browser is not saving your picks. Copy them before you close the page."
            : copied === "ok"
              ? "Paste them into the chat."
              : done
                ? "All the doubtful ones are checked. Copy your picks and paste them into the chat."
                : `${checked} of ${unsure.length} doubtful series checked. You differ from the rule on ${changed}. Picks are saved in this browser.`}
        </p>
        {copied === "manual" && (
          <textarea className="field sl-manual" readOnly rows={6} value={picksText(picks)} onFocus={(e) => e.currentTarget.select()} aria-label="Your picks, select and copy" />
        )}
      </section>

      {error && <p className="sl-empty" role="alert">{error}</p>}
      {!error && !rows.length && <p className="sl-empty">Loading series…</p>}

      {rows.length > 0 && (
        <section className="sl-card" ref={cardRef} aria-label="Series to label">
          {current ? (
            <>
              <p className="sl-eyebrow"><SwapText>{`${current.round} · ${current.season}`}</SwapText></p>
              <div className="sl-teams">
                {[
                  { name: current.team_a, abbr: current.team_a_abbreviation },
                  { name: current.team_b, abbr: current.team_b_abbreviation },
                ].map((t, i) => (
                  <div key={i} className="sl-team">
                    <TeamBadge name={t.name} abbr={t.abbr} size={54} shape="tile" surface="card" decorative />
                    <span className="font-display sl-team-name"><SwapText>{t.name}</SwapText></span>
                  </div>
                ))}
              </div>
              <button type="button" className="sl-link sl-result" aria-pressed={showResult} onClick={() => setShowResult((v) => !v)}>
                <SwapText swapKey={showResult ? current.match_id : "hidden"}>{showResult ? `${resultOf(current)} · hide` : "Show result"}</SwapText>
              </button>
              <Field value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? (optional, helps me find the pattern)" aria-label="Why this level, optional" maxLength={200} />
              <p className="sl-rule"><SwapText>{`${picks[current.match_id] ? "You picked" : "The rule says"} ${picks[current.match_id]?.level ?? seriesDifficulty(current)}${isUnsure(current) && !picks[current.match_id] ? ", but it is not sure" : ""}`}</SwapText></p>
              <div className="sl-levels">
                {LEVELS.map((l) => (
                  <Button key={l.key} variant="secondary" className={`sl-level sl-level--${l.key}${picks[current.match_id]?.level === l.key ? " is-on" : ""}`} onClick={() => pick(l.key)}>
                    {l.label}
                  </Button>
                ))}
              </div>
              <div className="sl-nav">
                <button type="button" className="sl-link" disabled={!trail.length} onClick={back}>Back</button>
                <span className="sl-keys">Keys: 1 easy, 2 medium, 3 hard</span>
                <button type="button" className="sl-link" onClick={skip}>Skip</button>
              </div>
            </>
          ) : (
            <p className="sl-empty">You picked every series. Copy your picks and paste them into the chat.</p>
          )}
        </section>
      )}

      {rows.length > 0 && (
        <section className="sl-browse" aria-labelledby="sl-browse-title">
          <h2 id="sl-browse-title" className="font-display sl-subtitle">All series</h2>
          <SegmentedTabs options={tabs} value={show} onChange={(k) => { setShow(k); setLimit(PAGE_SIZE); }} className="sl-tabs" itemClassName="sl-tab" thumbRadius={8} aria-label="Show series" />
          <div className="sl-filters">
            <Field value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} placeholder="Team or season" aria-label="Search by team or season" />
            <Select value={decade} onChange={(v) => { setDecade(v); setLimit(PAGE_SIZE); }} options={[{ value: "", label: "All decades" }, ...decades.map((d) => ({ value: d, label: d }))]} aria-label="Decade" />
            <Select value={round} onChange={(v) => { setRound(v); setLimit(PAGE_SIZE); }} options={[{ value: "", label: "All rounds" }, ...ROUNDS.map((r) => ({ value: r, label: r }))]} aria-label="Round" />
          </div>
          <p className="sl-hint">Filled: your pick. Outlined: the rule. Tap your pick again to go back to the rule.</p>
          <ul className="sl-list">
            {list.slice(0, limit).map((s) => (
              <li key={s.match_id} className={`sl-row${s.match_id === currentId ? " is-current" : ""}`}>
                <button type="button" className="sl-row-open" onClick={() => { open(s.match_id); cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
                  <span className="sl-row-meta tnum">{s.season} · {s.round}</span>
                  <span className="sl-row-teams">{s.team_a} vs {s.team_b}</span>
                </button>
                <div className="sl-row-levels" role="group" aria-label={`Level of ${s.team_a} vs ${s.team_b}, ${s.season}`}>
                  {LEVELS.map((l) => {
                    const own = picks[s.match_id]?.level;
                    const on = own === l.key;
                    const byRule = !own && seriesDifficulty(s) === l.key;
                    return (
                      <button key={l.key} type="button" aria-pressed={on} aria-label={byRule ? `${l.label}, by the rule` : l.label} className={`sl-mini sl-level--${l.key}${on ? " is-on" : byRule ? " is-rule" : ""}`} onClick={() => setLevel(s, l.key)}>
                        {l.label[0]}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          {!list.length && <p className="sl-empty">No series match these filters.</p>}
          {list.length > limit && (
            <Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show more ({list.length - limit} left)</Button>
          )}
        </section>
      )}
    </main>
  );
}
