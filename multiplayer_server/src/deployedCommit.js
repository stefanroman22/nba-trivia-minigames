// The commit this relay was deployed from, for /health. `railway up` uploads a folder, not a commit, so
// scripts/team/relay-deploy.mjs puts it in commit.txt next to package.json for the upload. No file (local, a hand-run
// `railway up`) or anything that is not a commit id: null, and /health leaves the field out.
const fs = require("fs");
const path = require("path");

function deployedCommit(file = process.env.RELAY_COMMIT_FILE || path.join(__dirname, "..", "commit.txt")) {
  try {
    const commit = fs.readFileSync(file, "utf8").trim();
    return /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

module.exports = { deployedCommit };
