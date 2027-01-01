import type { MultiplayerInfoContext } from "../../context/ModalContext";

/** One way to play, explained in at most three plain points. */
interface InfoSection { title: string; points: readonly [string, string?, string?] }

const SECTIONS = {
  oneVsOne: {
    title: "Play online",
    points: [
      "Opens Play online with this game ready. Press Play 1v1 there to look for an opponent: someone within one rank of you if one is waiting, otherwise anyone. If nobody is waiting, a bot plays you.",
      "You both get the same questions. The higher score wins; on a tie, the faster time wins.",
      "With an account, your points are added to your profile. After a game you can ask for a rematch, another game, or a series of 3, 5 or 10.",
    ],
  },
  friends: {
    title: "Play with a friend",
    points: [
      "Generate a code to open a private room for up to 4 players, or enter a friend's code. The room opens on Play online.",
      "The host picks the game, starts it once everyone is in, and can switch games at any time.",
      "Just for fun: private rooms never add points to profiles.",
    ],
  },
  generate: {
    title: "Generate a code",
    points: [
      "You're the host. The room opens on Play online with this game, for up to 4 players (fewer if the game allows fewer).",
      "Send your friends the invite link, or the 6-digit code to type; either gives them a seat.",
      "You start the game once everyone is in. Private rooms don't add points to profiles.",
    ],
  },
  enter: {
    title: "Enter a code",
    points: [
      "Type the 6-digit code a friend shared to join their room.",
      "The room opens on Play online. Wait there until the host starts the game.",
      "You can leave the room at any time.",
    ],
  },
} satisfies Record<string, InfoSection>;

type SectionId = keyof typeof SECTIONS;

/** What the Multiplayer card's (i) explains, per screen it was pressed on. */
const CONTEXTS: Record<MultiplayerInfoContext, { title: string; sections: SectionId[] }> = {
  choice: { title: "Multiplayer", sections: ["oneVsOne", "friends"] },
  friendMenu: { title: "Play with a friend", sections: ["generate", "enter"] },
  friendEnter: { title: "Join a friend's room", sections: ["enter"] },
};

// eslint-disable-next-line react-refresh/only-export-components
export const multiplayerInfoTitle = (context: MultiplayerInfoContext = "choice") => CONTEXTS[context].title;

/** "How multiplayer works", tailored to where the player is: numbered points per way to play
 *  (a heading above each one only when the screen offers more than one). Mirrors InstructionsModal. */
export default function MultiplayerInfoModal({ context = "choice", onClose }: { context?: MultiplayerInfoContext; onClose: () => void }) {
  const { sections } = CONTEXTS[context];
  const many = sections.length > 1;

  return (
    <div className="instr-stack">
      {sections.map((id) => {
        const s: InfoSection = SECTIONS[id];
        return (
          <section key={id} className="instr-section" aria-label={s.title}>
            {many && <h4 className="instr-head">{s.title}</h4>}
            <div className="instr-rules">
              {s.points.map((t, i) => t && (
                <div key={i} className="instr-rule">
                  <span className="instr-rule-n">{i + 1}</span>
                  <p className="instr-rule-t">{t}</p>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      <button className="modal-primary-btn" style={{ height: 46 }} onClick={onClose}>
        Got it
      </button>
    </div>
  );
}
