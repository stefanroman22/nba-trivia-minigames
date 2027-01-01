import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { GUEST_NAME_RULES, isGuestName } from "../../utils/guestIdentity";
import { fadeIn } from "../../motion/variants";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";

const NAME_MAX = 20;

/** The pencil after a guest's name. */
function EditName({ onClick, buttonRef }: { onClick: () => void; buttonRef?: (el: HTMLButtonElement | null) => void }) {
  return (
    <button ref={buttonRef} type="button" className="gn-edit" aria-label="Change your name" onClick={onClick}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
    </button>
  );
}

/** The name being changed. Saved with Save, Enter or by going on to something else, so a typed name always counts;
 *  Escape, or a name left empty, keeps the old one. `refused`: the game server said no to `name`, and why. */
function NameForm({ name, refused = null, onDone }: { name: string; refused?: string | null; onDone: (byKey: boolean) => void }) {
  const { setGuestName } = useMultiplayer();
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(refused);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.select(); }, []);

  // Save lights up once there is another name to save (an empty one only undoes a refused name); one that breaks the
  // rules says so while it is typed.
  const typed = draft.trim();
  const broken = typed !== "" && !isGuestName(typed);
  const changed = typed !== name && !broken && (typed !== "" || refused !== null);

  const save = async (byKey: boolean) => {
    if (saving) return;
    const next = draft.trim();
    if (next === "" && refused) await setGuestName(""); // back to the "Guest4821" they came with
    if (next === "" || (next === name && !refused)) return onDone(byKey);
    if (!isGuestName(next)) return setProblem(GUEST_NAME_RULES);
    if (next === name) return; // the refused name again: the reason stays
    setSaving(true);
    const no = await setGuestName(next);
    setSaving(false);
    setProblem(no);
    if (!no) onDone(byKey);
  };

  return (
    <form
      className="gn-seat"
      onSubmit={(e) => { e.preventDefault(); void save(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) void save(false); }}
    >
      <input
        ref={inputRef}
        className="gn-seat-input"
        name="guest-name"
        aria-label="Your name"
        value={draft}
        placeholder={name}
        maxLength={NAME_MAX}
        readOnly={saving}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={problem !== null || broken}
        onChange={(e) => { setDraft(e.target.value); setProblem(null); }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !refused) onDone(true);
          // Enter closes an unchanged name too; a form whose only button is disabled doesn't submit by itself.
          if (e.key === "Enter") { e.preventDefault(); void save(true); }
        }}
      />
      <button type="submit" className="gn-save" disabled={saving || !changed}>
        <SwapText reserveWidth={["Save", "Saving"]}>{saving ? "Saving" : "Save"}</SwapText>
      </button>
      {problem ? <span className="fp-err gn-seat-err" role="alert">{problem}</span>
        : broken && <span className="gn-seat-err gn-rule" role="status">{GUEST_NAME_RULES}</span>}
    </form>
  );
}

/** Who a visitor without an account plays as, in one line: "Playing as Guest4821", with a pencil for who wants another
 *  name. `locked`: a search is on or a room is opening, so the name can't change. */
export function GuestNameField({ locked, login = true }: { locked: boolean; login?: boolean }) {
  const { guest, guestNameProblem } = useMultiplayer();
  const { open } = useModal();
  const [editing, setEditing] = useState(false);
  // Done from the keyboard: the pencil takes the focus the field had.
  const refocus = useRef(false);
  const pencilRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && refocus.current) { refocus.current = false; el.focus({ preventScroll: true }); }
  }, []);
  if (!guest) return null;
  const name = guest.name || guest.fallback;
  if (!locked && (editing || guestNameProblem)) {
    return (
      <motion.div key="edit" className="gn" variants={fadeIn} initial="hidden" animate="visible">
        <NameForm name={name} refused={guestNameProblem} onDone={(byKey) => { refocus.current = byKey; setEditing(false); }} />
      </motion.div>
    );
  }
  return (
    <motion.div key="line" className="gn" variants={fadeIn} initial={false} animate="visible">
      <span className="gn-as">
        <span>Playing as <strong className="gn-name"><PlayerName name={name} /></strong></span>
        {!locked && <EditName buttonRef={pencilRef} onClick={() => setEditing(true)} />}
      </span>
      {login && <button type="button" className="gn-login" onClick={() => open("login")}>Log in</button>}
    </motion.div>
  );
}

/** A guest's own seat in the lobby: their name, changed in place until the host starts the game. */
export function GuestSeatName({ name }: { name: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <NameForm name={name} onDone={() => setEditing(false)} />;
  return (
    <span className="fp-seat-name">
      <PlayerName name={name} /> (you)
      <EditName onClick={() => setEditing(true)} />
    </span>
  );
}
