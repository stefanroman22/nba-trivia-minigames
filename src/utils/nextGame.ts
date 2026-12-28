/** The one game offered when a daily game (Wordle, LeContexto) ends: rounds without a daily limit, and the game most
 *  players do well in, so a hard daily is followed by an easy win. */
export const NEXT_GAME_ID = "series-winner";

// "Next" was pressed: the page it opens starts this game by itself, so the way there is one press. In memory only: a
// reload or a link opened later shows the idle card as always.
let startId: string | null = null;

export const requestStart = (gameId: string) => { startId = gameId; };
/** Reading does not spend it (React may render twice before the page is in); clearStart does. */
export const startRequested = (gameId?: string) => startId !== null && startId === gameId;
export const clearStart = () => { startId = null; };
