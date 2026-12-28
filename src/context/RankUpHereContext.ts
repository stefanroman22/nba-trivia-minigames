import { createContext } from "react";

/** False inside a game area whose run did not earn the rank up in the store: home shows two areas (GameArea `embedded`),
 *  and only the result that earned it says so (RankUpLine). */
export const RankUpHereContext = createContext(true);
