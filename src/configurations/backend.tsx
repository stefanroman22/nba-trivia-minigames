export const BACKEND_URL = process.env.VITE_BACKEND_URL ?? "";

// The photo-check (moderation) service's public health GET. Pinged when the file picker opens so its
// cold start overlaps with choosing a file; unset = no ping.
export const PHOTO_CHECK_URL = process.env.VITE_PHOTO_CHECK_URL ?? "";

// Backend origin without the trailing "/api" — used for non-/api routes
// like /trivia/*. Falls back to local dev if the env var is missing.
export const BACKEND_ORIGIN = (BACKEND_URL || "http://localhost:8000/api").replace(/\/api\/?$/, "");

// Google sign-in: public by design. The live site and the test site share this client (docs/TEST_SITE.md).
export const GOOGLE_CLIENT_ID =
  process.env.VITE_GOOGLE_CLIENT_ID || "504454176332-ut7po2glf32fv3dajltgnb5aho65er7i.apps.googleusercontent.com";
