import { motion } from "framer-motion";
import defaultAvatar from "../../assets/default.png";
import AnimatedNumber from "../motion/AnimatedNumber";
import PlayerName from "./PlayerName";

type CardState = "idle" | "playing" | "finished" | "offline";

interface PlayerCardProps {
  name?: string;
  photo?: string | null;
  /** Label under the name ("You", "Opponent", "Friend"…). */
  side: string;
  /** What identifies the player (playerTag.ts): "#K7F3QD", or "Guest". */
  tag?: string | null;
  /** The match screen: the player's total ("740 pts") in the tag's place; the tag stays in the name's title. */
  points?: string | null;
  /** What you can do with this player, under their lines (FriendButton). */
  action?: React.ReactNode;
  /** Final score, shown only once the match resolves. */
  score?: number | null;
  /** Live status pill (in-match). Omit to hide. */
  state?: CardState;
  /** Highlight ring on the results screen. */
  result?: "win" | "tie" | null;
  /** Play time (m:ss) shown under the card on the results screen. */
  time?: string | null;
  delay?: number;
}

const STATUS_LABEL: Record<CardState, string> = {
  idle: "Ready", playing: "Playing", finished: "Finished", offline: "Reconnecting",
};

/** Compact player tile used in the VS intro and the results matchup. */
export default function PlayerCard({
  name, photo, side, tag = null, points = null, action = null, score = null, state, result = null, time = null, delay = 0,
}: PlayerCardProps) {
  const card = (
    <motion.div
      className={`om-pc${result ? ` is-${result}` : ""}`}
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="om-pc-avatar">
        <img
          src={photo || defaultAvatar.src}
          alt={name || "Player"}
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
        />
        {result === "win" && (
          <span className="om-pc-crown" aria-label="Winner">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M5 16l-2-9 5.5 4L12 5l3.5 6L21 7l-2 9H5zm0 2h14v2H5v-2z" /></svg>
          </span>
        )}
      </div>

      <span className="om-pc-name" title={tag ? `${name} ${tag}` : name}><PlayerName name={name || "Player"} /></span>
      {(points ?? tag) && <span className={`om-pc-tag tnum${points ? " is-points" : ""}`}>{points ?? tag}</span>}
      <span className="om-pc-side">{side}</span>

      {state && (
        <span className={`om-pc-status is-${state}`}>
          {state === "playing" && <span className="om-dots"><i /><i /><i /></span>}
          {STATUS_LABEL[state]}
        </span>
      )}

      {score != null && (
        <span className="om-pc-score tnum"><AnimatedNumber value={Number(score)} /></span>
      )}
      {action && <div className="om-pc-act">{action}</div>}
    </motion.div>
  );
  if (time == null) return card;
  return (
    <div className="om-pc-col">
      {card}
      <span className="om-pc-time tnum">{time}</span>
    </div>
  );
}
