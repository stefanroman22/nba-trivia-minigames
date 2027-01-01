import { useEffect, useState } from "react";
import { useModal } from "../context/ModalContext";
import { readGuestPoints, SIGNUP_BONUS } from "../utils/guestPoints";
import Chevron from "./ui/Chevron";

const PERKS = [`${SIGNUP_BONUS} bonus points to start with`, "Rank progress & a streak on every device", "Add friends and compare points"];

/** Logged-out teaser on the home page, prompting sign-in. */
export default function GuestPanel() {
  const { open } = useModal();
  // What this tab actually scored as a guest (0 in a fresh or private window). Read after mount:
  // sessionStorage doesn't exist during server rendering.
  const [guestPoints, setGuestPoints] = useState(0);
  useEffect(() => setGuestPoints(readGuestPoints()), []);

  return (
    <div className="guest-panel">
      <div aria-hidden="true" className="guest-panel-glow" />
      <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 9 }}>
        <span className="guest-panel-eyebrow">PLAYING AS GUEST</span>
        <h2 className="font-display guest-panel-title">Save your points &amp; climb the ranks</h2>
        <p className="guest-panel-text">
          {guestPoints > 0 ? (
            <>
              You've scored <strong style={{ color: "var(--text)" }} className="tnum">{guestPoints.toLocaleString("en-US")} pts</strong> as a guest.
              Sign up now to keep them, claim a rank and build a streak.
            </>
          ) : (
            "Sign up to keep the points you score, claim a rank and build a streak."
          )}
        </p>
      </div>

      <div className="guest-panel-perks">
        {PERKS.map((perk) => (
          <div key={perk} style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span style={{ color: "var(--good)" }}>✓</span> {perk}
          </div>
        ))}
        <button type="button" className="ld-link" onClick={() => open("ladder")}>See all ranks <Chevron size={14} /></button>
      </div>

      <button className="guest-panel-cta" onClick={() => open("login")}>Log in / Sign up</button>
      <span className="guest-panel-note">You can keep playing without an account.</span>
    </div>
  );
}
