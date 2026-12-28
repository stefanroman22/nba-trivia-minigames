import { useEffect, useRef, useState } from "react";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { GUEST_NAME_RULES, isGuestName } from "../../utils/guestIdentity";
import { Field } from "../ui";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";
import defaultAvatar from "../../assets/default.png";
import "../../styles/GuestName.css";

const NAME_MAX = 20;

/** Who a visitor without an account plays as: the standard photo and a name they can type. Left empty, they
 *  play under the name in the placeholder ("Guest4821"). `locked`: a search is on or a room is opening.
 *  `quiet`: no "Log in" line under it (home has its own sign-up card); a wrong name is still explained. */
export function GuestNameField({ locked, quiet = false }: { locked: boolean; quiet?: boolean }) {
  const { guest, setGuestName } = useMultiplayer();
  const { open } = useModal();
  const [left, setLeft] = useState(false);
  if (!guest) return null;
  const wrong = left && guest.name !== "" && !isGuestName(guest.name);
  return (
    <div className="gn">
      <img className="gn-photo" src={defaultAvatar.src} alt="" />
      <div className="gn-col">
        <label className="gn-label" htmlFor="guest-name">Your name</label>
        <Field
          id="guest-name"
          name="guest-name"
          className="gn-input"
          value={guest.name}
          placeholder={guest.fallback}
          maxLength={NAME_MAX}
          disabled={locked}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-invalid={wrong}
          aria-describedby="guest-name-note"
          onFocus={() => setLeft(false)}
          onBlur={() => setLeft(true)}
          onChange={(e) => void setGuestName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
      </div>
      {(!quiet || wrong) && (
      <p id="guest-name-note" className={`gn-note${wrong ? " is-wrong" : ""}`} role={wrong ? "alert" : undefined}>
        <SwapText swapKey={wrong ? "wrong" : "guest"}>
          {wrong ? GUEST_NAME_RULES : (
            <>You play as a guest. <button type="button" className="gn-login" onClick={() => open("login")}>Log in</button> to keep your points.</>
          )}
        </SwapText>
      </p>
      )}
    </div>
  );
}

/** A guest's own seat in the lobby: their name, changed in place until the host starts the game. */
export function GuestSeatName({ name }: { name: string }) {
  const { setGuestName } = useMultiplayer();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editing = draft !== null;
  useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);

  const save = async () => {
    if (draft === null || saving) return;
    const next = draft.trim();
    if (next === name || next === "") { setDraft(null); setProblem(null); return; }
    if (!isGuestName(next)) { setProblem(GUEST_NAME_RULES); return; }
    setSaving(true);
    const refused = await setGuestName(next);
    setSaving(false);
    setProblem(refused);
    if (!refused) setDraft(null);
  };

  if (!editing) {
    return (
      <span className="fp-seat-name">
        <PlayerName name={name} /> (you)
        <button type="button" className="gn-edit" aria-label="Change your name" onClick={() => setDraft(name)}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
        </button>
      </span>
    );
  }
  return (
    <form className="gn-seat" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input
        ref={inputRef}
        className="gn-seat-input"
        name="guest-name"
        aria-label="Your name"
        value={draft}
        maxLength={NAME_MAX}
        readOnly={saving}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={problem !== null}
        onChange={(e) => { setDraft(e.target.value); setProblem(null); }}
        onKeyDown={(e) => { if (e.key === "Escape") { setDraft(null); setProblem(null); } }}
      />
      <button type="submit" className="gn-save" disabled={saving}>
        <SwapText reserveWidth={["Save", "Saving"]}>{saving ? "Saving" : "Save"}</SwapText>
      </button>
      {problem && <span className="fp-err gn-seat-err" role="alert">{problem}</span>}
    </form>
  );
}
