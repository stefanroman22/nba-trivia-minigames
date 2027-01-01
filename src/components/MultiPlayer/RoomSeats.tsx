import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer, type MpState } from "../../context/MultiplayerContext";
import { fadeIn } from "../../motion/variants";
import PlayerName from "./PlayerName";
import { GuestSeatName } from "./GuestName";
import { tagOf } from "./playerTag";
import defaultAvatar from "../../assets/default.png";
import "../../styles/FriendPlay.css";

/** Everyone in a room's lobby, then `empties` open seats. */
export default function RoomSeats({ lobby, empties }: { lobby: NonNullable<MpState["lobby"]>; empties: number }) {
  const { self } = useMultiplayer();
  return (
    <div className="fp-seats">
      <AnimatePresence initial={false} mode="popLayout">
      {lobby.members.map((m) => {
        const isMe = m.id === self?.id;
        return (
          <motion.div key={m.id || m.username} className="fp-seat" layout variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <img
              className="fp-seat-av"
              src={m.profile_photo || defaultAvatar.src}
              alt=""
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
            />
            <span className="fp-seat-col">
              {isMe && m.guest ? <GuestSeatName name={m.username} /> : (
                <span className="fp-seat-name" title={`${m.username} ${tagOf(m) ?? ""}`}>
                  <PlayerName name={m.username} />{isMe ? " (you)" : ""}
                </span>
              )}
              <span className="fp-seat-sub">
                <span className="fp-seat-id tnum">{tagOf(m)}</span>
                {m.isHost && <span className="fp-host-chip">HOST</span>}
              </span>
            </span>
            <span className={`fp-dot${m.online ? "" : " is-off"}`} aria-label={m.online ? "Online" : "Reconnecting"} />
          </motion.div>
        );
      })}
      {Array.from({ length: empties }).map((_, i) => (
        <motion.div key={`empty-${i}`} className="fp-seat is-empty" layout variants={fadeIn} initial="hidden" animate="visible" exit="exit">
          <span className="fp-seat-hole" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
          </span>
          <span className="fp-seat-wait">Waiting for a friend<span className="om-dots"><i /><i /><i /></span></span>
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}
