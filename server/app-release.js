const fs = require("fs");
const path = require("path");

// The Android app offered for download and as an in-app update
const APP_RELEASE_DIR = path.join(__dirname, "app-release");
const APP_APK = path.join(APP_RELEASE_DIR, "bravestream.apk");

/** version.json plus the APK's size, or null when no release is published. */
function readAppRelease() {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(APP_RELEASE_DIR, "version.json"), "utf8"));
    const { size } = fs.statSync(APP_APK);
    return { ...info, size, apkUrl: "/download/bravestream.apk" };
  } catch {
    return null;
  }
}

module.exports = { APP_APK, readAppRelease };
