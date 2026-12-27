"use client";
import { useRef, useState } from "react";
import copy from "copy-to-clipboard";
import { useDispatch, useSelector } from "react-redux";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { AppDispatch, RootState } from "../store";
import { logout, updateUsername } from "../store/userSlice";
import { apiFetch } from "../utils/Api";
import { isBanPayload } from "../utils/ban";
import { showErrorAlert } from "../utils/Alerts";
import { nameNoteSlot, USERNAME_FORMAT, useNameVerdict } from "../utils/nameCheck";
import { usernameRules } from "../utils/usernameRules";
import { BACKEND_URL } from "../configurations/backend";
import { rankLabel } from "../utils/ranks";
import { useModal } from "../context/ModalContext";
import { useProfilePhoto } from "../hooks/useProfilePhoto";
import { useLogout } from "../hooks/useLogout";
import Navigation from "../components/Navigation";
import SwapText from "../components/motion/SwapText";
import AutoHeight from "../components/motion/AutoHeight";
import PasswordRules from "../components/PasswordRules";
import { Button } from "../components/ui";
import { errorIn, fadeIn, reducedFade } from "../motion/variants";
import defaultAvatar from "../assets/default.png";
import "../styles/ProfileSettings.css";

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];

/**
 * Profile settings (/profile): everything about the account that doesn't belong on the landing
 * card — username, photo, email, the GDPR export and erasure, and log out. Reached from the
 * header's profile menu. The landing card keeps only the at-a-glance identity and stats.
 */
export default function ProfileSettings() {
  const dispatch = useDispatch<AppDispatch>();
  const { user, authChecked } = useSelector((state: RootState) => state.user);
  const { open } = useModal();
  const { uploadingPhoto, removingPhoto, handlePhotoUpload, handleRemovePhoto, warmPhotoCheck } = useProfilePhoto();
  const { loggingOut, requestLogOut } = useLogout();
  const reduce = useReducedMotion();
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // ---- Username ----
  const [isEditing, setIsEditing] = useState(false);
  const [tempUsername, setTempUsername] = useState(user?.username || "");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const savedTimer = useRef<number | null>(null);
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  // The live checklist opens once they type a new name (same pattern as the sign-up password).
  const nameChanged = isEditing && tempUsername !== (user?.username || "");
  const nameVerdict = useNameVerdict(tempUsername, nameChanged);

  // A wrong or refused name, said under the field (UI-40); `id` replays the entrance for the same message.
  const [nameError, setNameError] = useState<{ id: number; message: string } | null>(null);
  const nameErrorSeq = useRef(0);
  const refuseName = (message: string) => {
    setNameError({ id: ++nameErrorSeq.current, message });
    usernameInputRef.current?.focus();
  };

  const handleSave = async () => {
    if (!USERNAME_FORMAT.test(tempUsername)) {
      refuseName("Use 3 to 20 letters, numbers or underscores.");
      return;
    }
    setNameError(null);
    if (user?.username === tempUsername) {
      setIsEditing(false);
      return;
    }
    // Optimistic: reflect the new name instantly, revert if the backend rejects it.
    const previousUsername = user?.username || "";
    dispatch(updateUsername(tempUsername));
    setIsEditing(false);
    setSaveState("saving");
    // The refused name stays in the field, so the error is about what the player sees.
    const revert = (message: string) => {
      dispatch(updateUsername(previousUsername));
      setSaveState("idle");
      setIsEditing(true);
      refuseName(message);
    };
    try {
      const response = await apiFetch(`${BACKEND_URL}/update-profile/`, {
        method: "POST",
        body: JSON.stringify({ username: tempUsername }),
      });
      const data = await response.json();
      // The third strike bans the account: the ban screen takes over, nothing to revert.
      if (response.status === 403 && isBanPayload(data)) {
        setSaveState("idle");
        return;
      }
      if (data.error) {
        revert(data.error);
      } else {
        setSaveState("saved");
        if (savedTimer.current) window.clearTimeout(savedTimer.current);
        savedTimer.current = window.setTimeout(() => setSaveState("idle"), 1600);
      }
    } catch {
      revert("Couldn't reach the server. Try again.");
    }
  };

  // ---- Player ID ----
  const [idCopied, setIdCopied] = useState(false);
  const idCopyTimer = useRef<number | null>(null);
  const copyPlayerId = () => {
    if (!user?.id) return;
    copy(String(user.id));
    setIdCopied(true);
    if (idCopyTimer.current) window.clearTimeout(idCopyTimer.current);
    idCopyTimer.current = window.setTimeout(() => setIdCopied(false), 1600);
  };

  // ---- Your data: download everything we hold, or delete the account (GDPR export / erasure) ----
  const [showDelete, setShowDelete] = useState(false);
  const [deleteName, setDeleteName] = useState("");
  const [deleteWord, setDeleteWord] = useState("");
  // The username exactly (case-sensitive) and the word delete in any case, both trimmed.
  const deleteConfirmed = !!user && deleteName.trim() === user.username && deleteWord.trim().toLowerCase() === "delete";
  const [deleteBusy, setDeleteBusy] = useState(false);
  // `id` keys the alert, so the same message again still replays its entrance.
  const [deleteError, setDeleteErrorState] = useState<{ id: number; message: string } | null>(null);
  const deleteErrorSeq = useRef(0);
  const setDeleteError = (message: string) => setDeleteErrorState(message ? { id: ++deleteErrorSeq.current, message } : null);

  const [exporting, setExporting] = useState(false);
  const exportBusy = useRef(false); // a ref: a double tap lands before the re-render disables the button
  const handleExport = async () => {
    if (exportBusy.current) return;
    exportBusy.current = true;
    setExporting(true);
    try {
      const res = await apiFetch(`${BACKEND_URL}/account/export/`);
      if (!res.ok) throw new Error(`export ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "swish-quest-my-data.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Data export failed:", err);
      showErrorAlert("We couldn't prepare your data. Please try again in a moment.", "Download failed");
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (deleteBusy || !deleteConfirmed) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const res = await apiFetch(`${BACKEND_URL}/account/delete/`, {
        method: "POST",
        // `confirm: "DELETE"` is for a backend from before 2026-10-19 (the production one until it is
        // promoted): the current backend ignores it, the old one then deletes a Google-only account.
        body: JSON.stringify({ confirm_username: deleteName.trim(), confirm_text: deleteWord.trim(), confirm: "DELETE" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // That old backend also wants the password, which this form no longer asks for.
        const oldBackend = typeof data.error === "string" && /password/i.test(data.error);
        setDeleteError(oldBackend
          ? "Account deletion will be available after the next server update."
          : data.error || "We couldn't delete your account. Please try again.");
        return;
      }
      localStorage.removeItem("accessToken");
      localStorage.removeItem("refreshToken");
      dispatch(logout());
    } catch (err) {
      console.error("Account deletion failed:", err);
      setDeleteError("Unable to contact the server. Please try again later.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const body = () => {
    if (!user && !authChecked) {
      return <div className="ps-loading"><span className="loader" /></div>;
    }
    if (!user) {
      return (
        <section className="ps-card ps-empty">
          <h1 className="font-display ps-title">Profile settings</h1>
          <p className="ps-muted">Log in to see and manage your profile.</p>
          <Button onClick={() => open("login")}>Log in / Sign up</Button>
        </section>
      );
    }
    return (
      <motion.div
        className="ps-stack"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE }}
      >
        {/* Identity + stats at a glance */}
        <section className="ps-card ps-hero">
          <div className="ps-avatar">
            <AnimatePresence mode="wait" initial={false}>
              <motion.img
                key={user.profile_photo || "default"}
                src={user.profile_photo || defaultAvatar.src}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
                alt=""
                variants={fadeIn}
                initial="hidden"
                animate="visible"
                exit="exit"
              />
            </AnimatePresence>
            <AnimatePresence>
              {uploadingPhoto && <motion.span key="busy" className="ps-avatar-busy" variants={fadeIn} initial="hidden" animate="visible" exit="exit"><span className="loader" style={{ width: 22, height: 22, borderWidth: 3 }} /></motion.span>}
            </AnimatePresence>
          </div>
          <div className="ps-hero-meta">
            <h1 className="font-display ps-title"><SwapText className="ps-title-name">{user.username}</SwapText></h1>
            <span className="ps-muted tnum">#{user.id}</span>
          </div>
          <div className="ps-hero-stats">
            <span className="ps-stat"><span className="ps-stat-lbl">Points</span><span className="font-display tnum ps-stat-num is-brand">{user.points?.toLocaleString("en-US")}</span></span>
            <span className="ps-stat"><span className="ps-stat-lbl">Rank</span><span className="font-display ps-stat-num">{rankLabel(user.rank, user.rank_progress?.division)}</span></span>
          </div>
        </section>

        {/* Account */}
        <section className="ps-card">
          <h2 className="ps-h2">Account</h2>
          <div className="ps-row">
            <div className="ps-row-main">
              <label className="ps-label" htmlFor="ps-username">Username</label>
              <input
                id="ps-username"
                ref={usernameInputRef}
                type="text"
                name="username"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={20}
                readOnly={!isEditing}
                value={isEditing ? tempUsername : user.username || ""}
                aria-invalid={!!nameError || undefined}
                aria-describedby={nameError ? "ps-username-error" : undefined}
                onChange={(e) => { setTempUsername(e.target.value); setNameError(null); }}
                onKeyDown={(e) => { if (e.key === "Enter" && isEditing) void handleSave(); }}
                className={`ps-input${isEditing ? " is-editing" : ""}`}
              />
            </div>
            <button
              className="ps-link-btn"
              disabled={saveState === "saving"}
              onClick={() => {
                if (isEditing) void handleSave();
                else {
                  setTempUsername(user.username || "");
                  setIsEditing(true);
                  requestAnimationFrame(() => usernameInputRef.current?.focus());
                }
              }}
            >
              <SwapText swapKey={isEditing ? "confirm" : saveState} reserveWidth={["Change", "Save", "Saving…", "Saved"]}>
                {isEditing ? "Save" : saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : "Change"}
              </SwapText>
            </button>
          </div>
          <div className="ps-name-error">
            <AnimatePresence initial={false}>
              {nameError && (
                <motion.div key="name-error" className="auth-error-clip" variants={reduce ? reducedFade : nameNoteSlot} initial="hidden" animate="visible" exit={reduce ? "exit" : "hidden"}>
                  <motion.p key={nameError.id} id="ps-username-error" role="alert" className="auth-error auth-error-msg" variants={reduce ? reducedFade : errorIn} initial="hidden" animate="visible">
                    {nameError.message}
                  </motion.p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="ps-note-slot" role="status" aria-live="polite">
            <PasswordRules show={nameChanged && !nameError} rules={usernameRules(tempUsername, nameVerdict)} label="Username requirements" />
          </div>

          <div className="ps-row">
            <div className="ps-row-main">
              <span className="ps-label">Player ID</span>
              <span className="ps-value tnum">#{user.id}</span>
            </div>
            <button className="ps-link-btn" onClick={copyPlayerId}><SwapText>{idCopied ? "Copied!" : "Copy"}</SwapText></button>
          </div>

          <div className="ps-row">
            <div className="ps-row-main">
              <span className="ps-label">Email</span>
              <span className="ps-value ps-muted">{user.email}</span>
            </div>
          </div>

          <div className="ps-row">
            <div className="ps-row-main">
              <span className="ps-label">Profile photo</span>
              <AutoHeight>
                <span className="ps-value ps-muted" role="status">
                  <SwapText>{uploadingPhoto ? "Uploading…" : user.profile_photo ? "Shown to other players" : "No photo"}</SwapText>
                </span>
              </AutoHeight>
            </div>
            <div className="ps-row-actions">
              {/* Remove comes and goes on the left, so Change never moves. */}
              <AnimatePresence initial={false}>
                {user.profile_photo && (
                  /* The fade is on the wrapper: its inline opacity would beat the button's own disabled look. */
                  <motion.span key="remove" className="ps-row-fade" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    <button type="button" className="ps-link-btn ps-link-btn--muted" disabled={removingPhoto || uploadingPhoto} aria-busy={removingPhoto || undefined} onClick={handleRemovePhoto}>
                      <SwapText swapKey={removingPhoto ? "removing" : "remove"} reserveWidth={["Remove", "Removing…"]}>{removingPhoto ? "Removing…" : "Remove"}</SwapText>
                    </button>
                  </motion.span>
                )}
              </AnimatePresence>
              <button type="button" className="ps-link-btn" disabled={uploadingPhoto || removingPhoto} aria-busy={uploadingPhoto || undefined} onClick={() => photoInputRef.current?.click()}>Change</button>
              <input ref={photoInputRef} id="ps-photo" type="file" accept="image/*" style={{ display: "none" }} onClick={warmPhotoCheck} onChange={handlePhotoUpload} />
            </div>
          </div>
        </section>

        {/* Your data */}
        <section className="ps-card">
          <h2 className="ps-h2">Your data</h2>
          <div className="ps-row">
            <div className="ps-row-main">
              <span className="ps-value">Download my data</span>
              <span className="ps-muted ps-small">A copy of everything we hold about your account (JSON).</span>
            </div>
            <button className="ps-link-btn" disabled={exporting} aria-busy={exporting || undefined} onClick={handleExport}>
              <SwapText swapKey={exporting ? "busy" : "idle"} reserveWidth={["Download", "Preparing…"]}>{exporting ? "Preparing…" : "Download"}</SwapText>
            </button>
          </div>
          <div className="ps-row">
            <div className="ps-row-main">
              <span className="ps-value">Delete account</span>
              <span className="ps-muted ps-small">Permanently removes your account, points, friends and game history.</span>
            </div>
            <button className="ps-link-btn ps-link-btn--danger" onClick={() => setShowDelete((v) => !v)} aria-expanded={showDelete}>
              <SwapText>{showDelete ? "Cancel" : "Delete"}</SwapText>
            </button>
          </div>
          <AnimatePresence initial={false}>
            {showDelete && (
              <motion.div
                key="ps-delete"
                className="ps-delete"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.28, ease: EASE }}
              >
                <div className="ps-delete-inner">
                  <p className="ps-muted ps-small">This can&apos;t be undone.</p>
                  <label className="ps-delete-field">
                    <span className="ps-label">Type your username: <strong className="ps-delete-hint">{user.username}</strong></span>
                    <input
                      className="modal-input"
                      name="confirm_username"
                      placeholder={user.username}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={deleteName}
                      onChange={(e) => setDeleteName(e.target.value)}
                    />
                  </label>
                  <label className="ps-delete-field">
                    <span className="ps-label">Type <strong className="ps-delete-hint">delete</strong> to confirm</span>
                    <input
                      className="modal-input"
                      name="confirm_text"
                      placeholder="delete"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={deleteWord}
                      onChange={(e) => setDeleteWord(e.target.value)}
                    />
                  </label>
                  <div className="auth-error-slot">
                    <AnimatePresence initial={false}>
                      {deleteError && (
                        <motion.div key="delete-error" className="auth-error-clip" variants={reduce ? reducedFade : nameNoteSlot} initial="hidden" animate="visible" exit={reduce ? "exit" : "hidden"}>
                          <motion.p key={deleteError.id} role="alert" className="auth-error auth-error-msg" variants={reduce ? reducedFade : errorIn} initial="hidden" animate="visible">
                            {deleteError.message}
                          </motion.p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <Button variant="danger" disabled={!deleteConfirmed || deleteBusy} onClick={handleDelete}>
                    <SwapText reserveWidth={["Delete my account", "Deleting…"]}>{deleteBusy ? "Deleting…" : "Delete my account"}</SwapText>
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        <div className="ps-logout">
          <Button variant="secondary" disabled={loggingOut} onClick={requestLogOut}><SwapText reserveWidth={["Log out", "Logging out…"]}>{loggingOut ? "Logging out…" : "Log out"}</SwapText></Button>
        </div>
      </motion.div>
    );
  };

  return (
    <div className="app-shell">
      <Navigation type="back" />
      <main className="page ps-page">{body()}</main>
    </div>
  );
}
