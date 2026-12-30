import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { Button } from "../ui";
import Play1v1Button from "./Play1v1Button";
import { useQuickMatch } from "./useQuickMatch";
import { useAuthStatus } from "../../hooks/useAuthStatus";
import type { Game } from "../../types/types";

/** The home page's way into a live match: Play 1v1 looks for an opponent at once, on Play online.
 *  Always on easy: it is most visitors' first match. */
export default function MatchPitch({ game, titleId }: { game?: Game; titleId: string }) {
  const { guest, guestRefused } = useMultiplayer();
  const { open } = useModal();
  const match = useQuickMatch(game, "easy");
  const auth = useAuthStatus();
  const refused = guest !== null && guestRefused;

  return (
    <div className="pitch">
      <div className="pitch-head">
        <p className="pitch-eyebrow">Live 1v1{auth !== "player" && <span className="pitch-guests">, no account needed</span>}</p>
        <h2 id={titleId} className="font-display pitch-title">Go head to head</h2>
      </div>

      <div className="pitch-actions">
        {refused
          ? <Button size="lg" onClick={() => open("login")}>Log in to play online</Button>
          : <Play1v1Button match={match} size="lg" />}
        <Button size="lg" variant="secondary" href="/all-games">See all games</Button>
      </div>
    </div>
  );
}
