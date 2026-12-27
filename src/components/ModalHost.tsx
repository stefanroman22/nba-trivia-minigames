import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useDispatch, useSelector } from "react-redux";
import Modal from "./ui/Modal";
import { useModal, type ConfirmLogoutPayload, type FeedbackPayload, type GamePickerPayload, type InstructionsPayload, type LeaderboardPayload, type LoginPayload, type ModalKind, type MultiplayerInfoPayload, type RankUpPayload, type ReportQuestionPayload } from "../context/ModalContext";
import type { RootState } from "../store";
import { clearRankUp } from "../store/userSlice";
import { useMultiplayer } from "../context/MultiplayerContext";
import { useBackToClose } from "../hooks/useBackToClose";
import type { LeaderboardScope } from "../hooks/useLeaderboard";
import type { AuthPhase } from "./LogInSignUp";
import InstructionsModal from "./modals/InstructionsModal";
import MultiplayerInfoModal, { multiplayerInfoTitle } from "./modals/MultiplayerInfoModal";
import GamePickerModal from "./modals/GamePickerModal";
import ConfirmLogoutModal from "./modals/ConfirmLogoutModal";
import { preloadable, whenIdle } from "../utils/preloadable";
import { showErrorAlert } from "../utils/Alerts";

// Lazy: it bundles every game's review view, which only a game page in a match ever opens.
const AnswerReviewModal = lazy(() => import("./modals/AnswerReviewModal"));

// The heavier modal bodies (the auth form with Google sign-in and its icons, feedback, report, the
// leaderboard, the ladder, rank-up) are their own chunks, out of the first-paint bundle. They are fetched
// once the page is idle or at the first press/key, and a modal whose body is not in yet opens the moment
// it is (never as an empty shell). The small ones above stay in the main bundle.
const LogInSignUp = preloadable(() => import("./LogInSignUp"));
const FeedbackModal = preloadable(() => import("./modals/FeedbackModal"));
const LeaderboardModal = preloadable(() => import("./modals/LeaderboardModal"));
const ReportQuestionModal = preloadable(() => import("./modals/ReportQuestionModal"));
const RankUpModal = preloadable(() => import("./modals/RankUpModal"));
const LadderModal = preloadable(() => import("./modals/LadderModal"));

const SPLIT_CONTENT: Partial<Record<ModalKind, { preload: () => Promise<void>; isLoaded: () => boolean }>> = {
  login: LogInSignUp,
  feedback: FeedbackModal,
  leaderboard: LeaderboardModal,
  reportQuestion: ReportQuestionModal,
  rankUp: RankUpModal,
  ladder: LadderModal,
};
const CHUNK_FAILED_TITLE = "Couldn't load that";
const CHUNK_FAILED_MESSAGE = "Couldn't load that. Check your connection and try again.";
const preloadModalContents = () => {
  for (const c of Object.values(SPLIT_CONTENT)) c?.preload().catch(() => undefined);
};

/**
 * Single overlay host (mounted once in App). The active modal is keyed so
 * <AnimatePresence> animates it in and out.
 */
export default function ModalHost() {
  const { kind, payload, open, close } = useModal();
  const [authMode, setAuthMode] = useState<LoginPayload["mode"]>("login");
  // Also while its body is still loading: Back then drops it.
  useBackToClose(kind !== null, close);

  // Fetch the split modal bodies after first paint: when the browser goes idle, or at the first press or
  // key (which may be the one opening a modal), whichever comes first.
  useEffect(() => {
    const events = ["pointerdown", "keydown"] as const;
    let cancelIdle = () => {};
    const stop = () => {
      cancelIdle();
      for (const e of events) document.removeEventListener(e, run, true);
    };
    function run() {
      stop();
      preloadModalContents();
    }
    cancelIdle = whenIdle(run, 3000);
    for (const e of events) document.addEventListener(e, run, true);
    return stop;
  }, []);

  // A split body not in yet (an open before the preload landed): the modal waits for it, then opens with
  // its content, so it never shows an empty shell that then jumps to size. The effect always follows the
  // preload promise (even when the chunk is already in): a chunk that lands between this render and the
  // effect still ticks a re-render, so a loaded body can never leave the modal unmounted. A body that
  // fails to load (offline, a stale deploy) closes the modal and says so once.
  const split = kind ? SPLIT_CONTENT[kind] : undefined;
  const contentReady = !split || split.isLoaded();
  const [, setLoadedTick] = useState(0);
  // The rank-up whose body failed to load: not reopened on its own (it would fail again, and tell the
  // player again, every 1.2 s). It stays in the store, and shows once the player has used another modal.
  const failedRankUp = useRef<unknown>(null);
  useEffect(() => {
    if (!split) return;
    let live = true;
    split.preload().then(
      () => { if (live) setLoadedTick((n) => n + 1); },
      () => {
        if (!live) return;
        if (kind === "rankUp") failedRankUp.current = payload;
        close();
        showErrorAlert(CHUNK_FAILED_MESSAGE, CHUNK_FAILED_TITLE, "OK").catch(() => undefined);
      },
    );
    return () => { live = false; };
  }, [split, kind, payload, close]);

  // The game picker belongs to the room phase it was opened in (lobby, a live round, results): once
  // the room moves on (back to the lobby, a restart, the match ended), its pick would go nowhere, so
  // close it. Finishing your own round mid-pick (playing -> waiting) is still the same live round.
  const { mp } = useMultiplayer();
  const rawPhase = mp.phase;
  const phase = rawPhase === "waiting" ? "playing" : rawPhase;
  const pickerPhase = useRef<string | null>(null);
  useEffect(() => {
    if (kind !== "gamePicker") { pickerPhase.current = null; return; }
    if (pickerPhase.current === null) pickerPhase.current = phase;
    else if (pickerPhase.current !== phase) close();
  }, [kind, phase, close]);

  // The answer review belongs to the round you finished: once a new round starts (a restart, the
  // host switching games, back to the lobby) the store drops it, and the modal closes with it.
  useEffect(() => {
    if (kind === "answerReview" && !mp.review) close();
  }, [kind, mp.review, close]);

  // A promotion waits in the store until nothing else is open, then shows once (a beat after the
  // game's own result so the score lands first). It leaves the store only once its modal has actually
  // mounted: a body that failed to load keeps it for the next time nothing is open.
  const pendingRankUp = useSelector((s: RootState) => s.user.pendingRankUp);
  const reduxDispatch = useDispatch();
  useEffect(() => {
    if (kind !== null && kind !== "rankUp") failedRankUp.current = null;
    if (!pendingRankUp || kind !== null || failedRankUp.current === pendingRankUp) return;
    const id = window.setTimeout(() => open("rankUp", pendingRankUp), 1200);
    return () => window.clearTimeout(id);
  }, [pendingRankUp, kind, open]);
  useEffect(() => {
    if (kind === "rankUp" && contentReady && pendingRankUp && payload === pendingRankUp) reduxDispatch(clearRankUp());
  }, [kind, contentReady, payload, pendingRankUp, reduxDispatch]);

  // Each time the leaderboard or login modal opens, start on the scope / tab the opener asked for.
  // Adjusted during render (not in an effect) so the first frame already has the
  // right title and content — no Global -> Friends or Log in -> Sign up swap on open.
  const [leaderboardScope, setLeaderboardScope] = useState<LeaderboardScope>("global");
  // The auth form's phase: "success" turns the shell into its success takeover. Reset with the kind
  // (the exiting modal keeps the props it last rendered with, so its takeover exit still plays).
  const [authPhase, setAuthPhase] = useState<AuthPhase>("idle");
  const [prevKind, setPrevKind] = useState(kind);
  if (kind !== prevKind) {
    setPrevKind(kind);
    setAuthPhase("idle");
    if (kind === "leaderboard") setLeaderboardScope((payload as LeaderboardPayload | undefined)?.scope ?? "global");
    if (kind === "login") setAuthMode((payload as LoginPayload | undefined)?.mode ?? "login");
  }

  let title = "";
  let wide = false;
  let takeover = false;
  let content: React.ReactNode = null;

  if (kind === "login") {
    title = authPhase === "name" ? "Pick your username" : authMode === "signup" ? "Create account" : "Welcome back";
    takeover = authPhase === "success";
    content = <LogInSignUp mode={authMode} onModeChange={setAuthMode} onClose={close} onPhaseChange={setAuthPhase} />;
  } else if (kind === "feedback") {
    const p = payload as FeedbackPayload | undefined;
    title = p?.preset === "appeal" ? "Appeal a ban" : "Share feedback";
    content = <FeedbackModal onClose={close} preset={p?.preset} publicId={p?.publicId} />;
  } else if (kind === "leaderboard") {
    title = leaderboardScope === "friends" ? "Friends leaderboard" : leaderboardScope === "weekly" ? "This week" : "Global Top 100";
    wide = true;
    content = <LeaderboardModal scope={leaderboardScope} onScopeChange={setLeaderboardScope} />;
  } else if (kind === "instructions") {
    title = "How to play";
    const p = payload as InstructionsPayload | undefined;
    content = p?.game ? <InstructionsModal game={p.game} onPlay={p.onPlay} onClose={close} /> : null;
  } else if (kind === "multiplayerInfo") {
    const context = (payload as MultiplayerInfoPayload | undefined)?.context;
    title = multiplayerInfoTitle(context);
    content = <MultiplayerInfoModal context={context} onClose={close} />;
  } else if (kind === "gamePicker") {
    const p = payload as GamePickerPayload | undefined;
    title = p?.title ?? "Change game";
    wide = true;
    content = p?.onPick ? <GamePickerModal currentId={p.currentId} seated={p.seated} onPick={p.onPick} onClose={close} /> : null;
  } else if (kind === "reportQuestion") {
    const p = payload as ReportQuestionPayload | undefined;
    title = "Report a problem";
    content = p?.rounds.length ? <ReportQuestionModal game={p.game} rounds={p.rounds} onClose={close} /> : null;
  } else if (kind === "answerReview") {
    title = "Answers";
    wide = true;
    content = <Suspense fallback={null}><AnswerReviewModal /></Suspense>;
  } else if (kind === "rankUp") {
    const p = payload as RankUpPayload | undefined;
    title = "Rank up!";
    content = p ? <RankUpModal from={p.from} to={p.to} division={p.division} onClose={close} onLadder={() => open("ladder")} /> : null;
  } else if (kind === "ladder") {
    title = "The ladder";
    wide = true;
    content = <LadderModal onClose={close} />;
  } else if (kind === "confirmLogout") {
    const p = payload as ConfirmLogoutPayload | undefined;
    title = "Log out?";
    content = p?.onConfirm ? <ConfirmLogoutModal onConfirm={p.onConfirm} onClose={close} /> : null;
  }

  return (
    <AnimatePresence>
      {kind && contentReady && (
        <Modal key={kind} title={title} onClose={close} wide={wide} takeover={takeover}>
          {content}
        </Modal>
      )}
    </AnimatePresence>
  );
}
