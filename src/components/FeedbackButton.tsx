"use client";
import { useModal } from "../context/ModalContext";

/** Footer control that opens the feedback form, on every page (SiteFooter sits inside Providers, ModalHost too). */
export default function FeedbackButton() {
  const { open } = useModal();
  return (
    <button type="button" className="site-footer-feedback" onClick={() => open("feedback")}>
      Feedback
    </button>
  );
}
