// The test site's entry (Vercel project relay-test, docs/TEST_SITE.md). Vercel runs the server it is handed; the live
// server (Railway) starts src/index.js itself and never loads this file.
module.exports = require("../src/index.js");
