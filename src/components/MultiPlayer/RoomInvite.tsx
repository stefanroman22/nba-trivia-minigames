import { MAX_ROOM_SIZE } from "../../utils/roomSizes";
import SwapText from "../motion/SwapText";
import { useRoomShare } from "./useRoomShare";

/** A room on Play online that has players but not all of its seats taken: its code, and the link for one more friend. */
export default function RoomInvite({ code, seated }: { code: number | null; seated: number }) {
  const { linkCopied, sendLink } = useRoomShare(code);
  if (seated >= MAX_ROOM_SIZE) return null;
  return (
    <p className="om-room">
      Room <strong className="tnum">{code}</strong>
      <button type="button" className="om-room-link" onClick={() => void sendLink()}>
        <SwapText reserveWidth={["Add a friend", "Link copied"]}>{linkCopied ? "Link copied" : "Add a friend"}</SwapText>
      </button>
    </p>
  );
}
