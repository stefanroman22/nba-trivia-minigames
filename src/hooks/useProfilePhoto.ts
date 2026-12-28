import { useRef, useState, type ChangeEvent } from "react";
import { useDispatch } from "react-redux";
import type { AppDispatch } from "../store";
import { updateProfilePhoto } from "../store/userSlice";
import { apiFetch } from "../utils/Api";
import { isBanPayload } from "../utils/ban";
import { showErrorAlert } from "../utils/Alerts";
import { PhotoPrepError, prepareProfilePhoto } from "../utils/imagePrep";
import { BACKEND_URL, PHOTO_CHECK_URL } from "../configurations/backend";

let lastPhotoCheckWarm = 0;

/** Wake the photo-check service (its model loads on a cold start) while the user picks a file. */
function warmPhotoCheck() {
  if (!PHOTO_CHECK_URL || Date.now() - lastPhotoCheckWarm < 60_000) return;
  lastPhotoCheckWarm = Date.now();
  // A simple no-cors GET: the response is opaque and ignored, it only has to reach the function.
  fetch(PHOTO_CHECK_URL, { mode: "no-cors", cache: "no-store" }).catch(() => {});
}

/** Change / remove the profile photo. Shared by the landing profile card and the Profile settings page. */
export function useProfilePhoto() {
  const dispatch = useDispatch<AppDispatch>();
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  // One photo action at a time. A ref, not the states: a double tap lands before the re-render.
  const busy = useRef(false);

  const sendPhoto = async (photo: Blob) => {
    const formData = new FormData();
    formData.append("profile_photo", photo, "photo.jpg");

    const response = await apiFetch(`${BACKEND_URL}/update-profile/`, {
      method: "POST",
      body: formData,
    });
    const data = await response.json().catch(() => null);
    if (response.ok && typeof data?.user?.profile_photo === "string") {
      // The server's normalized photo, not a local preview: what /me/ will return after reload.
      dispatch(updateProfilePhoto(data.user.profile_photo));
    } else if (response.status === 403 && isBanPayload(data)) {
      // apiFetch already reported the ban.
      return;
    } else if (data?.code === "photo_rejected") {
      showErrorAlert(data.error, "Photo not allowed");
    } else if (data?.code === "moderation_unavailable") {
      showErrorAlert(data.error, "Try again later");
    } else if (response.status === 429) {
      // The hourly upload limit: neither the connection nor "try again now" would be right advice.
      showErrorAlert("You've uploaded a lot of photos just now. Please try again in an hour.", "Your photo wasn't saved");
    } else {
      showErrorAlert(data?.error || "Check your connection and try again.", "Your photo wasn't saved");
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // first, also for a pick that is dropped below: the same file must fire a change again
    if (!file || busy.current) return;

    busy.current = true;
    setUploadingPhoto(true);
    try {
      let photo: Blob;
      try {
        photo = await prepareProfilePhoto(file);
      } catch (err) {
        showErrorAlert(err instanceof PhotoPrepError ? err.message : "Check your connection and try again.", "Your photo wasn't saved");
        return;
      }
      await sendPhoto(photo);
    } finally {
      busy.current = false;
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (busy.current) return;
    busy.current = true;
    setRemovingPhoto(true);
    try {
      const res = await apiFetch(`${BACKEND_URL}/account/remove-photo/`, { method: "POST" });
      if (!res.ok) throw new Error(`remove-photo ${res.status}`);
      dispatch(updateProfilePhoto(null));
    } catch (err) {
      console.error("Photo removal failed:", err);
      showErrorAlert("We couldn't remove your photo. Please try again.", "Something went wrong");
    } finally {
      busy.current = false;
      setRemovingPhoto(false);
    }
  };

  return { uploadingPhoto, removingPhoto, handlePhotoUpload, handleRemovePhoto, warmPhotoCheck };
}
