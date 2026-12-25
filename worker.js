var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var DEFAULT_USER = "cgt_evil";
var DEFAULT_PASS = "cgt_evil01";
var DEFAULT_SECRET = "cgtevil-worker-secret-2026";
var GITHUB_RAW_BASE = "https://raw.githubusercontent.com/cgtevil/-/main/";
var NEW_DEFAULT_VIDEO_URL = `${GITHUB_RAW_BASE}new_video.mp4`;
var LEGACY_OLD_VIDEO_URL = `${GITHUB_RAW_BASE}video.mp4`;
var TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;
var CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store"
};

function extractYouTubeId(rawValue) {
  const val = String(rawValue || "").trim();
  if (!val) return "";
  if (/^[a-zA-Z0-9_-]{11}$/.test(val)) return val;
  try {
    const u = new URL(val);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.split("/").filter(Boolean)[0] || "";
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : "";
    }
    if (u.hostname.includes("youtube.com")) {
      const v = u.searchParams.get("v") || "";
      if (/^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === "embed" || p === "shorts" || p === "live");
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1]))
