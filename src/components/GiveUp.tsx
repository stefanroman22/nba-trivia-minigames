/** "Give up" under the answer row (EndSequence's `quiet`), the same in every game. `cx-giveup` is the name the UI checks know. */
export default function GiveUp({ onClick, over }: { onClick: () => void; over: boolean }) {
  return (
    <button type="button" className="gf-giveup cx-giveup" onClick={onClick} aria-disabled={over || undefined}>
      Give up
    </button>
  );
}
