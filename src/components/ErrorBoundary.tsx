import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui";
import SwapText from "./motion/SwapText";

/**
 * App-level crash net. React has no hook equivalent — a class with
 * getDerivedStateFromError is still the React 19 pattern — so this stays the
 * one class component in the app.
 *
 * Without it, any render-time throw (a game renderer handed a malformed
 * multiplayer payload, say) unmounts the whole tree and leaves a white screen.
 * "Back to games" reloads at "/" rather than clearing the error in place: after
 * a crash the store/socket state that caused it is still there, so a fresh
 * document is the only reliably clean recovery.
 *
 * `inline` is the game stage's variant (MiniGame, OnlineMatch): a renderer that throws is replaced by
 * a short notice inside the stage, and the shell's own leave control under it leads out, so one
 * broken game never takes the page with it.
 */
interface Props {
  children: ReactNode;
  /** Inside the game stage: a compact notice instead of the full-page screen. */
  inline?: boolean;
  /** Inline only: adds a "Try again" button. It runs this (a chunk's preload, say) and clears the notice
   *  once it resolves; a rejection keeps the notice up, so the player can press again. */
  onRetry?: () => Promise<unknown>;
  /** Told once when something inside throws. */
  onCrash?: () => void;
}

interface State {
  hasError: boolean;
  /** `onRetry` is running. */
  retrying: boolean;
  /** The last `onRetry` rejected. */
  retryFailed: boolean;
}

/** The full-page crash screen: shared by this boundary and the App Router's `app/error.tsx`. */
export function CrashScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="alert"
      style={{
        background: "var(--bg)",
        color: "var(--text)",
        minHeight: "70vh",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        alignItems: "center",
        gap: 14,
        padding: "3rem 1.5rem",
        textAlign: "center",
      }}
    >
      <h2 className="font-display" style={{ fontSize: "clamp(1.4rem, 6vw, 2rem)" }}>
        Something broke
      </h2>
      <p style={{ fontSize: "1rem", color: "var(--muted)", lineHeight: 1.55, maxWidth: "42ch" }}>
        That&rsquo;s on us. The play broke down, but nothing you&rsquo;ve earned is lost.
      </p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center", marginTop: 8 }}>
        {onRetry && (
          <Button variant="secondary" size="lg" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button size="lg" onClick={() => window.location.assign("/")}>
          Back to games
        </Button>
      </div>
    </div>
  );
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, retrying: false, retryFailed: false };

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  retry = async () => {
    if (this.state.retrying || !this.props.onRetry) return;
    this.setState({ retrying: true });
    try {
      await this.props.onRetry();
      this.setState({ hasError: false, retrying: false, retryFailed: false });
    } catch {
      this.setState({ retrying: false, retryFailed: true });
    }
  };

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled UI error:", error, info.componentStack);
    this.props.onCrash?.();
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    if (!this.props.inline) return <CrashScreen />;

    return (
      <div
        role="alert"
        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, width: "100%", textAlign: "center" }}
      >
        <p className="font-display" style={{ fontSize: 19, margin: 0 }}>Something broke</p>
        <p style={{ fontSize: 14, color: "var(--muted)", lineHeight: 1.5, maxWidth: "36ch", margin: 0 }}>
          <SwapText>
            {this.state.retryFailed ? "Still couldn’t load it. Check your connection and try again." : "That’s on us. Nothing you’ve earned is lost."}
          </SwapText>
        </p>
        {this.props.onRetry && (
          <Button variant="secondary" onClick={this.retry} disabled={this.state.retrying}>
            Try again
          </Button>
        )}
      </div>
    );
  }
}
