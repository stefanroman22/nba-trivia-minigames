// utils/alerts.ts (or any common file)
import type { SweetAlertOptions } from "sweetalert2";
import { navHistory } from "./navHistory";

// sweetalert2 is dynamically imported: alerts only fire on user actions, so the
// library (~16KB gz) stays out of the startup bundle.
const getSwal = async () => (await import("sweetalert2")).default;
type SwalStatic = Awaited<ReturnType<typeof getSwal>>;

/** Longer than the popup's own fade: another alert that takes its place reports no end. */
const FADED_OUT_MS = 500;

/** Opens an alert that the browser's Back closes like Escape does (UI-25). `fadeFirst`: the answer comes when it has faded out. */
async function fire(Swal: SwalStatic, options: SweetAlertOptions, fadeFirst = false) {
  const closed = navHistory.registerOverlay(() => Swal.close());
  try {
    if (!fadeFirst) return await Swal.fire(options);
    let gone = () => {};
    const faded = new Promise<void>((resolve) => { gone = resolve; });
    const result = await Swal.fire({ ...options, didClose: gone });
    await Promise.race([faded, new Promise((resolve) => { window.setTimeout(resolve, FADED_OUT_MS); })]);
    return result;
  } finally {
    closed();
  }
}

/** The button only closes the alert, so it says "OK" (UI-40). */
export async function showErrorAlert(message: string, title: string = "Something went wrong", confirmButtonText: string = "OK") {
  const Swal = await getSwal();
  return fire(Swal, {
    icon: "error",
    title,
    html: `<p style="font-size: 0.95rem; margin-top: 0.5rem;">${message}</p>`,
    background: "#1c1c1e",
    color: "#f5f3ef",
    confirmButtonText,
    customClass: {
      popup: "swal2-custom-popup",
      confirmButton: "swal2-custom-button",
    },
    buttonsStyling: false,
    allowOutsideClick: false,
    allowEscapeKey: true,
    iconColor: "#ff4d4d",
  });
}

/** Yes/no question in the same popup style; resolves true when confirmed. Escape/Back/Stay = false.
 *  `returnFocus: false`: the button that asked does not get the focus back (a game typed on the page itself, Wordle,
 *  where Enter would press that button again). `online`: the small round buttons of the online screens, and
 *  the answer comes once the question has faded out: nothing moves behind it. */
export async function showConfirm(message: string, title: string, confirmButtonText: string, cancelButtonText = "Stay", returnFocus = true, online = false): Promise<boolean> {
  let Swal: SwalStatic;
  try {
    Swal = await getSwal();
  } catch {
    // The sweetalert2 chunk failed to load (offline, a stale deploy): still ask, with the browser's own dialog.
    return window.confirm(message);
  }
  const result = await fire(Swal, {
    icon: "question",
    title,
    // Plain text, never HTML: the copy may one day carry a username.
    text: message,
    background: "#1c1c1e",
    color: "#f5f3ef",
    confirmButtonText,
    cancelButtonText,
    showCancelButton: true,
    reverseButtons: true,
    focusCancel: true,
    returnFocus,
    customClass: {
      popup: `swal2-custom-popup${online ? " is-online" : ""}`,
      confirmButton: "swal2-custom-button",
      cancelButton: "swal2-custom-button swal2-custom-button--ghost",
    },
    buttonsStyling: false,
    allowOutsideClick: false,
    allowEscapeKey: true,
    iconColor: "#ff6a1a",
  }, online);
  return result.isConfirmed;
}
