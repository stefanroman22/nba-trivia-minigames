import { ONLINE_PATH } from "../utils/challenge";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { SITE_NAME, SITE_TAGLINE } from "../configurations/site";
import { useNavigate } from "../hooks/useNavigate";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useBackToClose } from "../hooks/useBackToClose";
import { useLoginReveal } from "../hooks/useLoginReveal";
import { useAuthStatus } from "../hooks/useAuthStatus";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { backdropFade, fadeIn, reducedFade, slideInLeft, staggerContainer } from "../motion/variants";
import { AnimatePresence, motion } from "framer-motion";
import { useSelector } from "react-redux";
import logo from "../assets/basketballLogo.webp";
import defaultAvatar from "../assets/default.png";
import type { RootState } from "../store";
import { scrollToSection } from "../utils/ScrolllToSection";
import { useModal, type ModalKind, type ModalPayload } from "../context/ModalContext";
import { useRoomGuard } from "../hooks/useRoomGuard";
import Button from "./ui/Button";
import { useLogout } from "../hooks/useLogout";
import "../styles/Navigation.css";

interface NavigationProps {
  type?: "full" | "back";
}

const initials = (name?: string) =>
  (name || "You").trim().split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "YS";

/** Round user avatar — profile photo when available, initials as fallback. */
// Let the browser handle ctrl/cmd/shift/middle-click (open in new tab/window) on real links.
const isModifiedClick = (e: MouseEvent<HTMLElement>) => e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0;

function UserAvatar({ photo, name, size = 28 }: { photo?: string | null; name?: string; size?: number }) {
  if (photo) {
    return (
      <span className="nav3-avatar nav3-avatar--photo" style={{ width: size, height: size }}>
        <img
          src={photo}
          alt=""
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
        />
      </span>
    );
  }
  return (
    <span className="nav3-avatar" style={{ width: size, height: size }}>{initials(name)}</span>
  );
}

/** Avatar + username + #id chip — the same identity summary on desktop; avatar-only on mobile. */
type ChipUser = { username: string; id: string | number; profile_photo?: string | null; points?: number };

function UserChip({ user, onClick, reveal, expanded }: { user: ChipUser; onClick: () => void; reveal: ReturnType<typeof useLoginReveal>; expanded: boolean }) {
  return (
    <motion.button
      onClick={onClick}
      className="nav3-user"
      aria-label={`${user.username} #${user.id}`}
      aria-haspopup="menu"
      aria-expanded={expanded}
      data-focus-fallback
      {...reveal}
    >
      <UserAvatar photo={user.profile_photo} name={user.username} />
      <span className="nav3-user-meta hide-md">
        <span style={{ fontSize: 12, fontWeight: 700 }}>{user.username}</span>
        <span className="tnum" style={{ fontSize: 11, fontWeight: 600, color: "var(--muted)" }}>#{user.id}</span>
      </span>
    </motion.button>
  );
}

/** The header's profile chip opens this menu: who you are at a glance, Profile settings, Log out.
 *  Closes on an outside press, Escape, or picking an item. */
function ProfileMenu({ user, reveal, onSettings, onLogout }: { user: ChipUser; reveal: ReturnType<typeof useLoginReveal>; onSettings: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };

  return (
    <div className="nav3-menu-wrap" ref={wrapRef}>
      <UserChip user={user} onClick={() => setOpen((v) => !v)} reveal={reveal} expanded={open} />
      <AnimatePresence>
        {open && (
          <motion.div
            className="nav3-menu"
            role="menu"
            aria-label="Profile"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="nav3-menu-head">
              <UserAvatar photo={user.profile_photo} name={user.username} size={38} />
              <div className="nav3-menu-who">
                <span className="nav3-menu-name">{user.username}</span>
                <span className="tnum nav3-menu-id">#{user.id}</span>
              </div>
              {user.points != null && <span className="tnum nav3-menu-pts">{user.points.toLocaleString("en-US")} pts</span>}
            </div>
            <button type="button" role="menuitem" className="nav3-menu-item" onClick={pick(onSettings)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a7 7 0 0 1 14 0v1" /></svg>
              Profile settings
            </button>
            <button type="button" role="menuitem" className="nav3-menu-item nav3-menu-item--muted" onClick={pick(onLogout)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
              Log out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The mark and the name, linking home: in the bar and at the top of the phone menu. */
function Brand({ onHome }: { onHome: () => void }) {
  return (
    <a
      href="/"
      className="nav3-brand"
      onClick={(e) => { if (isModifiedClick(e)) return; e.preventDefault(); onHome(); }}
    >
      <img src={logo.src} alt={SITE_NAME} className="nav3-logo" width={38} height={38} />
      <div className="nav3-brand-text">
        <span className="font-display nav3-name">{SITE_NAME.toUpperCase()}</span>
        <span className="nav3-tag">{SITE_TAGLINE}</span>
      </div>
    </a>
  );
}

// The phone menu's links fade in one after the other while the panel slides in; they leave with the panel, not before it.
const LINK_IN = { hidden: fadeIn.hidden, visible: fadeIn.visible };

function Navigation({ type = "full" }: NavigationProps) {
  const navigate = useNavigate();
  const { user } = useSelector((state: RootState) => state.user);
  // The chip fades in on a fresh login only (never on a cold load of an existing session).
  const reveal = useLoginReveal();
  const authStatus = useAuthStatus();
  const { open } = useModal();
  const { confirmLeave, confirmLogin } = useRoomGuard();
  const { requestLogOut } = useLogout();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const reduce = useReducedMotionSafe();
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  // A dialog over the whole page: focus moves in, Tab wraps, Escape closes, the page stays still, focus ends on the hamburger.
  useFocusTrap(drawerRef, closeDrawer, { active: drawer });
  useBackToClose(drawer, closeDrawer);
  // Past 900px the hamburger is hidden (.show-md): there is nothing to go back to, so the menu closes.
  useEffect(() => {
    if (!drawer) return;
    const mq = window.matchMedia("(max-width: 900px)");
    const onChange = () => { if (!mq.matches) closeDrawer(); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [drawer, closeDrawer]);

  const goHome = async () => {
    setDrawer(false);
    if (pathname !== "/" && !(await confirmLeave())) return; // asks only when it leaves a room or match
    navigate("/");
  };

  // Scroll to a home section; from a game page, route home with the section
  // as a hash: the page opens there (utils/navHistory, honoring .games-section's
  // scroll-margin-top) instead of racing a fixed delay against the route load.
  const go = async (section: string) => {
    setDrawer(false);
    if (type === "full") {
      scrollToSection(section);
    } else {
      if (!(await confirmLeave())) return;
      navigate(`/#${section}`);
    }
  };

  // Open an overlay (also closes the mobile drawer if it's open).
  const openModal = (kind: ModalKind, payload?: ModalPayload) => {
    setDrawer(false);
    open(kind, payload);
  };

  // Logging in ends the room or match a visitor is in: that is asked first.
  const openLogin = async (payload?: ModalPayload) => {
    setDrawer(false);
    if (await confirmLogin()) open("login", payload);
  };

  // Route to a page (closes the mobile drawer if it's open).
  // Asks the same leave question as the logo and the Games link while in a room or match.
  const goPage = async (path: string) => {
    setDrawer(false);
    if (!(await confirmLeave())) return;
    navigate(path);
  };

  const logOut = () => {
    setDrawer(false);
    requestLogOut();
  };

  // Real links (crawlable, a modified click opens a tab) that ask the room question like the other pages.
  const pageLink = (path: string) => ({
    href: path,
    "aria-current": pathname === path ? ("page" as const) : undefined,
    onClick: (e: MouseEvent<HTMLElement>) => { if (isModifiedClick(e)) return; e.preventDefault(); void goPage(path); },
  });

  const navLinks = (
    <>
      <button type="button" onClick={() => go("games-grid")} className="nav-link">Games</button>
      <a {...pageLink(ONLINE_PATH)} className="nav-link">Online</a>
      <a {...pageLink("/leaderboard")} className="nav-link">Leaderboard</a>
      <button type="button" onClick={() => openModal("ladder")} className="nav-link">Ranks</button>
      <button type="button" onClick={() => openModal("feedback")} className="nav-link">Feedback</button>
      {user?.is_admin && (
        <button type="button" onClick={() => goPage("/admin")} className="nav-link nav-link--admin">Admin</button>
      )}
    </>
  );

  return (
    <nav className="nav3">
      <div className="nav3-left">
        {/* Mobile only: the hamburger comes first, before the brand. */}
        <button onClick={() => setDrawer(true)} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={drawer} aria-controls="nav-drawer" className="nav-icon-btn show-md">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 6h18" /><path d="M3 12h18" /><path d="M3 18h18" /></svg>
        </button>
        <Brand onHome={goHome} />
      </div>

      {/* Desktop links */}
      <div className="nav3-links hide-md">{navLinks}</div>

      {/* Desktop right */}
      <div className="nav3-right hide-md">
        {user ? (
          <ProfileMenu user={user} reveal={reveal} onSettings={() => goPage("/profile")} onLogout={requestLogOut} />
        ) : (
          <Button size="lg" onClick={() => openLogin()}>Sign In</Button>
        )}
      </div>

      {/* Mobile, far right: a player's avatar-only chip (meta hidden ≤900px via hide-md), a guest's Sign up.
          Nothing while the session is unknown or being restored, so a returning player never sees Sign up. */}
      <div className="nav3-mobile-right show-md">
        {user && <ProfileMenu user={user} reveal={reveal} onSettings={() => goPage("/profile")} onLogout={logOut} />}
        <AnimatePresence mode="popLayout" initial={false}>
          {authStatus === "guest" && (
            <Button key="signup" size="sm" variants={reveal.variants} initial="hidden" animate="visible" exit="exit" onClick={() => openLogin({ mode: "signup" })}>Sign up</Button>
          )}
        </AnimatePresence>
      </div>

      {/* Phone menu, over the whole page. In <body>: the page transition transforms this nav's ancestors, and a fixed box
          inside a transformed one is placed and clipped by it. Rendered once the browser is known (no portal in server HTML). */}
      {authStatus !== "unknown" && createPortal(
        <AnimatePresence>
          {drawer && (
            <motion.div key="backdrop" className="drawer-backdrop" onClick={closeDrawer} variants={reduce ? reducedFade : backdropFade} initial="hidden" animate="visible" exit="exit" />
          )}
          {drawer && (
            <motion.div
              key="panel"
              ref={drawerRef}
              id="nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              tabIndex={-1}
              className="drawer-panel"
              variants={reduce ? reducedFade : slideInLeft}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              <div className="drawer-top">
                <Brand onHome={goHome} />
                <button type="button" className="drawer-close" aria-label="Close menu" data-autofocus onClick={closeDrawer}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
                </button>
              </div>
              <motion.div className="drawer-body" variants={staggerContainer}>
                <motion.button type="button" variants={LINK_IN} onClick={() => go("games-grid")} className="drawer-link">Games</motion.button>
                <motion.a variants={LINK_IN} {...pageLink(ONLINE_PATH)} className="drawer-link">Online</motion.a>
                <motion.a variants={LINK_IN} {...pageLink("/leaderboard")} className="drawer-link">Leaderboard</motion.a>
                <motion.button type="button" variants={LINK_IN} onClick={() => openModal("ladder")} className="drawer-link">Ranks</motion.button>
                <motion.button type="button" variants={LINK_IN} onClick={() => openModal("feedback")} className="drawer-link">Feedback</motion.button>
                {user && <motion.button type="button" variants={LINK_IN} onClick={() => goPage("/profile")} className="drawer-link">Profile settings</motion.button>}
                {user?.is_admin && <motion.button type="button" variants={LINK_IN} onClick={() => goPage("/admin")} className="drawer-link">Admin</motion.button>}
              </motion.div>
              <div className="drawer-foot">
                <button type="button" className="drawer-auth" onClick={user ? logOut : () => openLogin()}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></svg>
                  {user ? "Log out" : "Log in / Sign up"}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </nav>
  );
}

export default Navigation;
