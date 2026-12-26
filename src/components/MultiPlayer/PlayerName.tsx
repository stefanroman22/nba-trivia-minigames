import { Fragment } from "react";

/** A user name whose line may break where its words meet (Basketball_|Fanatic20, Triple|Double|Machine), so a narrow
 *  card or row shows all of it without cutting a word in two. The parent sets the font and lets the text wrap. */
export default function PlayerName({ name }: { name: string }) {
  const parts = name.replace(/_+(?=[^_])|[a-z0-9](?=[A-Z])/g, "$&\n").split("\n");
  return parts.map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}
