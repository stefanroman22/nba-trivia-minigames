"use client";
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useNavigate } from '../../hooks/useNavigate';
import { games } from '../../utils/GameUtils';
import { RANDOM_CARD } from '../../utils/randomGame';
import Navigation from '../../components/Navigation';
import GameArea from '../../components/GameArea';
import AdSlot from "../../components/ads/AdSlot";

/** A game's own page (and the random game's): the whole game area, with How to play (children) and the ad slot under it. */
function MiniGame({ children }: { children?: ReactNode }) {
  const navigate = useNavigate();
  const pathname = usePathname();
  // Every game is routed at its urlPath, so the URL alone resolves the game —
  // deep-links and reloads included.
  const gameId = pathname === RANDOM_CARD.urlPath ? RANDOM_CARD.id : games.find(g => g.urlPath === pathname)?.id;

  // Arrival from a shared result (`?s=<game>`, src/utils/shareResult.ts): drop the marker from the address
  // bar without a reload, so a URL copied from here stays clean. Only `s` goes; other params and the hash
  // stay. No storage, cookie or request. Next's native-History integration does the rest: `null` data lets
  // its patched replaceState copy the router's own history state and sync usePathname/useSearchParams
  // (passing history.state, which carries `__NA`, would skip that sync and leave the router on `?s=`). The
  // patch is installed by the app router's effect, which runs after this child's on mount: hence the tick.
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (!params.has("s")) return;
        params.delete("s");
        const rest = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
      } catch {
        // History API refused (sandboxed frame): the marker just stays in the address bar.
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="app-shell">
      <Navigation type="back" />

      <main className="page game-page">
        <GameArea gameId={gameId} onPickGame={(g) => navigate(g.urlPath, { state: { id: g.id } })}>{children}</GameArea>
        {/* Ad slot (renders nothing while ads are off), RULE 10.1: below the whole game area (stage with its
            end-of-game panel, rail, Multiplayer card), never inside the stage; AdSlot owns the 150 px clearance. */}
        <AdSlot placement="game" />
      </main>
    </div>
  );
}

export default MiniGame;
