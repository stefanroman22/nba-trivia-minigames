import { useSyncExternalStore } from "react";
import { sendsNow, watchSends } from "../components/admin/socialApi";

const NONE = {};
/** What is on its way to Buffer, per platform of a post (its variant id). It goes on when its screen is closed. */
export const useSocialSends = () => useSyncExternalStore(watchSends, sendsNow, () => NONE as ReturnType<typeof sendsNow>);
