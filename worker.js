const DEFAULT_USER = "cgt_evil";
const DEFAULT_PASS = "cgt_evil01";
const DEFAULT_SECRET = "cgtevil-worker-secret-2026";
const GITHUB_RAW_BASE = "https://raw.githubusercontent.com/cgtevil/-/main/";
const NEW_DEFAULT_VIDEO_URL = `${GITHUB_RAW_BASE}new_video.mp4`;
const LEGACY_OLD_VIDEO_URL = `${GITHUB_RAW_BASE}video.mp4`;
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

const CORS_HEADERS = {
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
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {}
  return "";
}

function sanitizeVideoUrl(rawUrl, fallback = NEW_DEFAULT_VIDEO_URL) {
  const clean = String(rawUrl || "").trim().slice(0, 400);
  if (!clean) return fallback;
  if (clean === LEGACY_OLD_VIDEO_URL) return NEW_DEFAULT_VIDEO_URL;

  if (!/^https?:\/\//i.test(clean) && !clean.startsWith("/")) {
    const relPath = clean.replace(/^(\.\/|blob\/main\/|raw\/main\/)/, "");
    if (/^[a-zA-Z0-9._/-]+\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(relPath)) {
      return `${GITHUB_RAW_BASE}${relPath}`;
    }
  }

  try {
    const u = new URL(clean);
    const parts = u.pathname.split("/").filter(Boolean);
    if (u.hostname === "github.com" && parts.length >= 5 && (parts[2] === "blob" || parts[2] === "raw")) {
      return `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${parts[3]}/${parts.slice(4).join("/")}`;
    }
    if (u.hostname === "media.githubusercontent.com" && parts.length >= 4) {
      const branch = parts[2] === "media" ? parts[3] : parts[2];
      const rest = parts[2] === "media" ? parts.slice(4) : parts.slice(3);
      if (rest.length > 0) {
        return `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${branch}/${rest.join("/")}`;
      }
    }
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.toString();
    }
  } catch {}
  return fallback;
}

function resolveMediaInput(sourceObj = {}, fallbackVideoUrl = NEW_DEFAULT_VIDEO_URL) {
  const rawYt =
    sourceObj.youtube_video_id ??
    sourceObj.youtubeVideoId ??
    sourceObj.youtube_url ??
    sourceObj.youtubeUrl ??
    "";
  const rawVideo =
    sourceObj.alert_video ??
    sourceObj.alertVideo ??
    sourceObj.video_url ??
    sourceObj.videoUrl ??
    sourceObj.video ??
    sourceObj.media_url ??
    "";

  const ytId = extractYouTubeId(rawYt) || extractYouTubeId(rawVideo);
  if (ytId) {
    return { youtube_video_id: ytId.slice(0, 30), video_url: "", has_explicit_media: true };
  }

  const trimmedVideo = String(rawVideo || "").trim();
  if (!trimmedVideo) {
    return { youtube_video_id: "", video_url: "", has_explicit_media: false };
  }

  const normalized = sanitizeVideoUrl(trimmedVideo, fallbackVideoUrl);
  const isDefault = normalized === NEW_DEFAULT_VIDEO_URL || normalized === LEGACY_OLD_VIDEO_URL;
  return {
    youtube_video_id: "",
    video_url: normalized,
    has_explicit_media: !isDefault
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS }
  });
}

function toBase64Url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64UrlToJson(b64Url) {
  const normalized = b64Url.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)));
}

async function signToken(payloadObj, secret) {
  const headerB64 = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = toBase64Url(JSON.stringify(payloadObj));
  const data = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sigBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return `${data}.${toBase64Url(new Uint8Array(sigBuffer))}`;
}

async function verifyToken(token, secret, expectedSub = DEFAULT_USER) {
  try {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const data = `${headerB64}.${payloadB64}`;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const normalizedSig = sigB64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (sigB64.length % 4)) % 4);
    const sigBinary = atob(normalizedSig);
    const sigBytes = new Uint8Array(sigBinary.length);
    for (let i = 0; i < sigBinary.length; i++) sigBytes[i] = sigBinary.charCodeAt(i);
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(data));
    if (!valid) return null;
    const payload = fromBase64UrlToJson(payloadB64);
    if (!payload || payload.sub !== expectedSub || Number(payload.exp) <= Math.floor(Date.now() / 1e3)) return null;
    return payload;
  } catch {
    return null;
  }
}

function getAuthSecret(env) { return env?.JWT_SECRET ? String(env.JWT_SECRET) : DEFAULT_SECRET; }
function getStreamerPassword(env) { return env?.STREAMER_PASS ? String(env.STREAMER_PASS) : DEFAULT_PASS; }

async function getVerifiedStreamerPayload(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return await verifyToken(token, getAuthSecret(env), DEFAULT_USER);
}

async function isAuthorizedStreamer(request, env) {
  return Boolean(await getVerifiedStreamerPayload(request, env));
}

async function ensureSchema(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS donations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_uid TEXT UNIQUE NOT NULL,
      streamer_username TEXT DEFAULT 'cgt_evil',
      device_id TEXT DEFAULT '',
      donor_name TEXT NOT NULL,
      amount INTEGER NOT NULL,
      message TEXT DEFAULT '',
      tracking_code TEXT DEFAULT '',
      sender_last_digits TEXT DEFAULT '',
      copied_code INTEGER DEFAULT 0,
      elapsed_seconds INTEGER DEFAULT 0,
      network TEXT DEFAULT 'libyana',
      tier_key TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      youtube_video_id TEXT DEFAULT '',
      review_status TEXT DEFAULT 'pending',
      alert_notified INTEGER DEFAULT 0,
      is_test INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      reviewed_at TEXT DEFAULT ''
    )
  `).run();

  const cols = await db.prepare("PRAGMA table_info(donations)").all();
  const existing = new Set((cols.results || []).map((c) => c.name));
  if (!existing.has("reviewed_at")) await db.prepare("ALTER TABLE donations ADD COLUMN reviewed_at TEXT DEFAULT ''").run();
  if (!existing.has("is_test")) await db.prepare("ALTER TABLE donations ADD COLUMN is_test INTEGER DEFAULT 0").run();
  if (!existing.has("tier_key")) await db.prepare("ALTER TABLE donations ADD COLUMN tier_key TEXT DEFAULT ''").run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS widget_audio_settings (
      streamer_username TEXT PRIMARY KEY,
      muted INTEGER DEFAULT 0,
      volume INTEGER DEFAULT 100,
      updated_at TEXT NOT NULL
    )
  `).run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS tiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tier_key TEXT UNIQUE NOT NULL,
      streamer_username TEXT DEFAULT 'cgt_evil',
      name TEXT NOT NULL,
      min_amount INTEGER NOT NULL,
      max_amount INTEGER,
      enabled INTEGER DEFAULT 1,
      video_url TEXT DEFAULT '',
      youtube_video_id TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();

  const tierCols = await db.prepare("PRAGMA table_info(tiers)").all();
  const existingTierCols = new Set((tierCols.results || []).map((c) => c.name));
  if (!existingTierCols.has("video_url")) await db.prepare("ALTER TABLE tiers ADD COLUMN video_url TEXT DEFAULT ''").run();
  if (!existingTierCols.has("youtube_video_id")) await db.prepare("ALTER TABLE tiers ADD COLUMN youtube_video_id TEXT DEFAULT ''").run();
  if (!existingTierCols.has("enabled")) await db.prepare("ALTER TABLE tiers ADD COLUMN enabled INTEGER DEFAULT 1").run();
}

function normalizeAudioSettings(raw) {
  if (!raw || typeof raw !== "object") return { muted: false, volume: 100 };
  const muted = typeof raw.muted === "boolean" ? raw.muted : Number(raw.muted) === 1;
  let volNum = Number(raw.volume);
  if (!Number.isFinite(volNum)) volNum = 100;
  else if (volNum > 0 && volNum <= 1) volNum = Math.round(volNum * 100);
  else volNum = Math.round(volNum);
  return { muted, volume: Math.max(0, Math.min(100, volNum)) };
}

function formatAudioPayload(audio) {
  return { audio, audio_settings: { muted: audio.muted, volume: audio.volume / 100 } };
}

async function getAudioSettingsForStreamer(db, streamerUsername) {
  const row = await db.prepare("SELECT muted, volume FROM widget_audio_settings WHERE streamer_username = ? LIMIT 1").bind(streamerUsername).first();
  if (!row) return { muted: false, volume: 100 };
  return { muted: Number(row.muted) === 1, volume: Math.max(0, Math.min(100, Number(row.volume ?? 100))) };
}

async function saveAudioSettingsForStreamer(db, streamerUsername, audioObj) {
  const normalized = normalizeAudioSettings(audioObj);
  const nowIso = new Date().toISOString();
  await db.prepare(`
    INSERT INTO widget_audio_settings (streamer_username, muted, volume, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(streamer_username) DO UPDATE SET
      muted = excluded.muted,
      volume = excluded.volume,
      updated_at = excluded.updated_at
  `).bind(streamerUsername, normalized.muted ? 1 : 0, normalized.volume, nowIso).run();
  return normalized;
}

function mapTierRow(row, fallbackUser = DEFAULT_USER) {
  const rawMax = row.max_amount === null || row.max_amount === undefined ? null : Number(row.max_amount);
  const maxAmount = rawMax !== null && Number.isFinite(rawMax) && rawMax > 0 ? rawMax : null;
  const ytId = extractYouTubeId(row.youtube_video_id);
  return {
    id: row.id,
    tier_key: row.tier_key,
    streamer_username: row.streamer_username || fallbackUser,
    name: row.name || "طبقة جديدة",
    min_amount: Number(row.min_amount) || 0,
    max_amount: maxAmount,
    enabled: row.enabled === 0 ? false : true,
    video_url: ytId ? "" : sanitizeVideoUrl(row.video_url),
    youtube_video_id: ytId,
    sort_order: Number(row.sort_order) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function getTiersForStreamer(db, streamerUsername) {
  const rows = await db.prepare(`
    SELECT * FROM tiers
    WHERE streamer_username = ?
    ORDER BY min_amount DESC, sort_order ASC, id ASC
  `).bind(streamerUsername).all();
  return (rows.results || []).map((r) => mapTierRow(r, streamerUsername));
}

async function resolveTierMediaForAmount(db, streamerUsername, amount, body = {}) {
  const explicitMedia = resolveMediaInput(body, NEW_DEFAULT_VIDEO_URL);
  const requestedTierKey = String(body.tier_key || body.tierKey || "").trim();
  const tiers = (await getTiersForStreamer(db, streamerUsername)).filter((t) => t.enabled !== false);

  if (requestedTierKey) {
    const byKey = tiers.find((t) => t.tier_key === requestedTierKey || String(t.id) === requestedTierKey);
    if (byKey) {
      const ytId = extractYouTubeId(byKey.youtube_video_id);
      return {
        matched: true,
        tier_key: byKey.tier_key,
        layer_name: byKey.name,
        video_url: ytId ? "" : sanitizeVideoUrl(byKey.video_url),
        youtube_video_id: ytId
      };
    }
  }

  const numericAmt = Number(amount) || 0;
  const boundedTiers = tiers.filter((t) => t.max_amount !== null && Number(t.max_amount) > 0);
  const openTiers = tiers.filter((t) => !(t.max_amount !== null && Number(t.max_amount) > 0));

  const matched =
    boundedTiers.find((t) => numericAmt >= (Number(t.min_amount) || 0) && numericAmt <= Number(t.max_amount)) ||
    openTiers.find((t) => numericAmt >= (Number(t.min_amount) || 0));

  if (matched) {
    const ytId = extractYouTubeId(matched.youtube_video_id);
    return {
      matched: true,
      tier_key: matched.tier_key,
      layer_name: matched.name,
      video_url: ytId ? "" : sanitizeVideoUrl(matched.video_url),
      youtube_video_id: ytId
    };
  }

  if (explicitMedia.has_explicit_media) {
    return {
      matched: true,
      tier_key: requestedTierKey || "custom_media",
      layer_name: "مقطع مخصص",
      video_url: explicitMedia.youtube_video_id ? "" : explicitMedia.video_url,
      youtube_video_id: explicitMedia.youtube_video_id
    };
  }

  return {
    matched: false,
    tier_key: "",
    layer_name: "المقطع الجديد",
    video_url: NEW_DEFAULT_VIDEO_URL,
    youtube_video_id: ""
  };
}

function mapDonationRow(row, fallbackUser = DEFAULT_USER, audioSettings = null) {
  const isTest = Number(row.is_test) === 1;
  const resolvedAudio = audioSettings ? normalizeAudioSettings(audioSettings) : null;
  const ytId = extractYouTubeId(row.youtube_video_id);
  const videoUrl = ytId ? "" : sanitizeVideoUrl(row.video_url);
  return {
    id: row.id,
    alert_uid: row.alert_uid,
    streamer_username: row.streamer_username || fallbackUser,
    device_id: row.device_id || "",
    donor_name: row.donor_name || "داعم",
    amount: Number(row.amount) || 0,
    message: row.message || "",
    tracking_code: row.tracking_code || "",
    sender_last_digits: row.sender_last_digits || "",
    copied_code: Number(row.copied_code) || 0,
    elapsed_seconds: Number(row.elapsed_seconds) || 0,
    network: row.network === "almadar" ? "almadar" : "libyana",
    tier_key: row.tier_key || "",
    video_url: videoUrl,
    alert_video: videoUrl,
    youtube_video_id: ytId,
    review_status: row.review_status || "pending",
    alert_notified: Number(row.alert_notified) || 0,
    is_manual_test: isTest,
    ...(resolvedAudio ? { audio_settings: { muted: resolvedAudio.muted, volume: resolvedAudio.volume / 100 }, muted: resolvedAudio.muted, volume: resolvedAudio.volume / 100 } : {}),
    created_at: row.created_at,
    reviewed_at: row.reviewed_at || ""
  };
}

function parseIdList(rawArray) {
  if (!Array.isArray(rawArray)) return [];
  return [...new Set(rawArray.map((x) => String(x || "").trim()).filter(Boolean))];
}

async function getDonationByUidOrId(db, streamerUsername, uidOrId) {
  return await db.prepare(`
    SELECT * FROM donations
    WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
    LIMIT 1
  `).bind(streamerUsername, uidOrId, uidOrId).first();
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const expectedUser = DEFAULT_USER;

    try {
      if (path === "/api/auth/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (String(body.username || "").trim() !== expectedUser || String(body.password || "") !== getStreamerPassword(env)) {
          return jsonResponse({ ok: false, error: "اسم المستخدم أو رمز الدخول غير صحيح" }, 401);
        }
        const nowSec = Math.floor(Date.now() / 1e3);
        const expSec = nowSec + TOKEN_TTL_SECONDS;
        const token = await signToken({ sub: expectedUser, role: "streamer", iat: nowSec, exp: expSec }, getAuthSecret(env));
        return jsonResponse({ ok: true, token, username: expectedUser, expires_at: expSec * 1e3 });
      }

      if (path === "/api/auth/verify" && method === "GET") {
        const payload = await getVerifiedStreamerPayload(request, env);
        if (!payload) return jsonResponse({ ok: false, authenticated: false }, 401);
        return jsonResponse({ ok: true, authenticated: true, username: payload.sub, expires_at: Number(payload.exp) * 1e3 });
      }

      if (path === "/api/health" && method === "GET") {
        return jsonResponse({
          ok: true,
          service: "cgtevil-donations-api",
          user: expectedUser,
          github_raw_base: GITHUB_RAW_BASE,
          default_video_url: NEW_DEFAULT_VIDEO_URL,
          hasDb: Boolean(env.DB),
          timestamp: new Date().toISOString()
        });
      }

      if (!env.DB) return jsonResponse({ ok: false, error: "قاعدة البيانات D1 غير مرتبطة" }, 500);
      await ensureSchema(env.DB);

      if (path === "/api/tiers" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const items = await getTiersForStreamer(env.DB, requestedStreamer);
        return jsonResponse({ ok: true, items, tiers: items });
      }

      if ((path === "/api/tiers" && (method === "POST" || method === "PUT" || method === "PATCH"))) {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || body.streamer || expectedUser).trim() || expectedUser;
        const nowIso = new Date().toISOString();

        const incomingList = Array.isArray(body.tiers) ? body.tiers : Array.isArray(body.items) ? body.items : null;
        if (incomingList) {
          await env.DB.prepare("DELETE FROM tiers WHERE streamer_username = ?").bind(targetStreamer).run();
          for (let i = 0; i < incomingList.length; i++) {
            const t = incomingList[i] || {};
            const name = String(t.name || `طبقة جديدة ${i + 1}`).trim().slice(0, 60);
            const minAmount = Math.max(0, Math.round(Number(t.min_amount ?? t.min ?? 0) || 0));
            const rawMax = t.max_amount ?? t.max;
            const parsedMax = rawMax === null || rawMax === undefined || rawMax === "" ? null : Number(rawMax);
            const maxAmount = parsedMax !== null && Number.isFinite(parsedMax) && parsedMax > 0
              ? Math.max(minAmount, Math.round(parsedMax))
              : null;
            const enabled = t.enabled === false || Number(t.enabled) === 0 ? 0 : 1;
            const media = resolveMediaInput(t, NEW_DEFAULT_VIDEO_URL);
            const sortOrder = Number.isFinite(Number(t.sort_order)) ? Math.round(Number(t.sort_order)) : i;
            const tierKey = String(t.tier_key || t.id || `tier_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`).trim().slice(0, 100);
            await env.DB.prepare(`
              INSERT INTO tiers (tier_key, streamer_username, name, min_amount, max_amount, enabled, video_url, youtube_video_id, sort_order, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(tierKey, targetStreamer, name, minAmount, maxAmount, enabled, media.video_url, media.youtube_video_id, sortOrder, nowIso, nowIso).run();
          }
          const items = await getTiersForStreamer(env.DB, targetStreamer);
          return jsonResponse({ ok: true, items, tiers: items }, 201);
        }
        return jsonResponse({ ok: false, error: "صيغة الطبقات غير صالحة" }, 400);
      }

      const tierDeleteMatch = path.match(/^\/api\/tiers\/([^/]+)$/);
      if (tierDeleteMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const targetStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const targetId = decodeURIComponent(tierDeleteMatch[1]);
        await env.DB.prepare("DELETE FROM tiers WHERE streamer_username = ? AND (CAST(id AS TEXT) = ? OR tier_key = ?)").bind(targetStreamer, targetId, targetId).run();
        const items = await getTiersForStreamer(env.DB, targetStreamer);
        return jsonResponse({ ok: true, deleted: targetId, items, tiers: items });
      }

      if (path === "/api/widget/audio" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const audio = await getAudioSettingsForStreamer(env.DB, requestedStreamer);
        return jsonResponse({ ok: true, streamer_username: requestedStreamer, ...formatAudioPayload(audio) });
      }

      if (path === "/api/widget/audio" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || body.streamer || expectedUser).trim() || expectedUser;
        const saved = await saveAudioSettingsForStreamer(env.DB, targetStreamer, body.audio || body.audio_settings || body);
        return jsonResponse({ ok: true, streamer_username: targetStreamer, ...formatAudioPayload(saved) });
      }

      if (path === "/api/alerts/test" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || body.streamer || expectedUser).trim() || expectedUser;
        let audio = await getAudioSettingsForStreamer(env.DB, targetStreamer);
        const incomingAudioRaw = body.audio_settings || body.audio || (typeof body.muted !== "undefined" || typeof body.volume !== "undefined" ? { muted: body.muted, volume: body.volume } : null);
        if (incomingAudioRaw) audio = await saveAudioSettingsForStreamer(env.DB, targetStreamer, incomingAudioRaw);

        const donorName = String(body.donor_name || "داعم تجريبي").trim().slice(0, 40) || "داعم تجريبي";
        const amount = Number.isFinite(Number(body.amount)) && Number(body.amount) > 0 ? Math.min(999999, Math.round(Number(body.amount))) : 25;
        const message = String(body.message || "اختبار تنبيه بمقطع جديد!").trim().slice(0, 140);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const alertUid = String(body.alert_uid || body.id || `test_alert_${Date.now()}`).trim().slice(0, 100);
        const resolvedMedia = await resolveTierMediaForAmount(env.DB, targetStreamer, amount, body);
        const youtubeVideoId = String(resolvedMedia.youtube_video_id || "").trim().slice(0, 30);
        const videoUrl = youtubeVideoId ? "" : sanitizeVideoUrl(resolvedMedia.video_url);
        const createdAt = new Date().toISOString();

        await env.DB.prepare(`
          INSERT OR REPLACE INTO donations (
            alert_uid, streamer_username, device_id, donor_name, amount, message,
            tracking_code, sender_last_digits, copied_code, elapsed_seconds,
            network, tier_key, video_url, youtube_video_id, review_status, alert_notified, is_test, created_at, reviewed_at
          ) VALUES (?, ?, '', ?, ?, ?, '', '', 0, 0, ?, ?, ?, ?, 'approved', 0, 1, ?, ?)
        `).bind(alertUid, targetStreamer, donorName, amount, message, network, resolvedMedia.tier_key || "", videoUrl, youtubeVideoId, createdAt, createdAt).run();

        const created = await getDonationByUidOrId(env.DB, targetStreamer, alertUid);
        const mapped = created ? mapDonationRow(created, targetStreamer, audio) : null;
        if (mapped) { mapped.layer_name = resolvedMedia.layer_name; mapped.tier_key = resolvedMedia.tier_key; }
        return jsonResponse({ ok: true, item: mapped, ...formatAudioPayload(audio) }, 201);
      }

      if (path === "/api/alerts/pending-dispatch" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const audio = await getAudioSettingsForStreamer(env.DB, requestedStreamer);
        const rows = await env.DB.prepare(`
          SELECT * FROM donations
          WHERE streamer_username = ? AND review_status = 'approved' AND COALESCE(alert_notified, 0) = 0
          ORDER BY id ASC LIMIT 25
        `).bind(requestedStreamer).all();
        const items = (rows.results || []).map((r) => mapDonationRow(r, requestedStreamer, audio));
        return jsonResponse({ ok: true, items, alert: items[0] || null, ...formatAudioPayload(audio) });
      }

      if (path === "/api/alerts/ack" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || body.streamer || url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const keys = parseIdList([...(body.ids || []), ...(body.alert_uids || [])]);
        if (keys.length > 0) {
          const ph = keys.map(() => "?").join(",");
          await env.DB.prepare(`UPDATE donations SET alert_notified = 1 WHERE streamer_username = ? AND (alert_uid IN (${ph}) OR CAST(id AS TEXT) IN (${ph}))`).bind(targetStreamer, ...keys, ...keys).run();
        }
        return jsonResponse({ ok: true, acknowledged: keys });
      }

      if (path === "/api/public/top-supporters" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const rows = await env.DB.prepare(`
          SELECT * FROM donations
          WHERE streamer_username = ? AND COALESCE(is_test, 0) = 0 AND review_status = 'approved'
          ORDER BY amount DESC, id DESC LIMIT 100
        `).bind(requestedStreamer).all();
        return jsonResponse({ ok: true, items: (rows.results || []).map((r) => mapDonationRow(r, requestedStreamer)) });
      }

      if (path === "/api/donations" && method === "GET") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const targetStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const rows = await env.DB.prepare("SELECT * FROM donations WHERE streamer_username = ? ORDER BY id DESC LIMIT 200").bind(targetStreamer).all();
        return jsonResponse({ ok: true, items: (rows.results || []).map((r) => mapDonationRow(r, targetStreamer)) });
      }

      if (path === "/api/donations" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || body.streamer || expectedUser).trim() || expectedUser;
        const donorName = String(body.donor_name || "").trim().slice(0, 40);
        const amount = Number(body.amount);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const maxAmount = network === "almadar" ? 20 : 50;
        if (!donorName) return jsonResponse({ ok: false, error: "اسم الداعم مطلوب" }, 400);
        if (!Number.isInteger(amount) || amount < 3 || amount > maxAmount) {
          return jsonResponse({ ok: false, error: `المبلغ يجب أن يكون بين 3 و ${maxAmount} د.ل` }, 400);
        }
        const alertUid = String(body.alert_uid || body.id || `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).trim().slice(0, 100);
        const message = String(body.message || "دعم مباشر للبث!").trim().slice(0, 140);
        const trackingCode = String(body.tracking_code || "").trim().slice(0, 20);
        const senderLastDigits = String(body.sender_last_digits || "").replace(/\D/g, "").slice(0, 4);
        const copiedCode = body.copied_code ? 1 : 0;
        const elapsedSeconds = Math.max(0, Math.min(3600, Math.round(Number(body.elapsed_seconds) || 0)));
        const deviceId = String(body.device_id || "").trim().slice(0, 80);
        const resolvedMedia = await resolveTierMediaForAmount(env.DB, targetStreamer, amount, body);
        const youtubeVideoId = String(resolvedMedia.youtube_video_id || "").trim().slice(0, 30);
        const videoUrl = youtubeVideoId ? "" : sanitizeVideoUrl(resolvedMedia.video_url);
        const createdAt = body.created_at ? String(body.created_at).slice(0, 40) : new Date().toISOString();

        await env.DB.prepare(`
          INSERT OR IGNORE INTO donations (
            alert_uid, streamer_username, device_id, donor_name, amount, message,
            tracking_code, sender_last_digits, copied_code, elapsed_seconds,
            network, tier_key, video_url, youtube_video_id, review_status, alert_notified, is_test, created_at, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?, '')
        `).bind(alertUid, targetStreamer, deviceId, donorName, amount, message, trackingCode, senderLastDigits, copiedCode, elapsedSeconds, network, resolvedMedia.tier_key || "", videoUrl, youtubeVideoId, createdAt).run();

        const created = await getDonationByUidOrId(env.DB, targetStreamer, alertUid);
        return jsonResponse({ ok: true, item: created ? mapDonationRow(created, targetStreamer) : null }, 201);
      }

      const reviewMatch = path.match(/^\/api\/donations\/([^/]+)\/(approve|reject)$/);
      if (reviewMatch && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const uid = decodeURIComponent(reviewMatch[1]);
        const nextStatus = reviewMatch[2] === "approve" ? "approved" : "rejected";
        const nowIso = new Date().toISOString();

        if (nextStatus === "approved") {
          const existingRow = await getDonationByUidOrId(env.DB, expectedUser, uid);
          if (existingRow) {
            const resolved = await resolveTierMediaForAmount(env.DB, expectedUser, existingRow.amount, { tier_key: existingRow.tier_key });
            const ytId = String(resolved.youtube_video_id || "").trim().slice(0, 30);
            const vUrl = ytId ? "" : sanitizeVideoUrl(resolved.video_url);
            await env.DB.prepare(`
              UPDATE donations
              SET review_status = ?, alert_notified = 0, reviewed_at = ?, tier_key = ?, video_url = ?, youtube_video_id = ?
              WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
            `).bind(nextStatus, nowIso, resolved.tier_key || "", vUrl, ytId, expectedUser, uid, uid).run();
          }
        } else {
          await env.DB.prepare(`
            UPDATE donations SET review_status = ?, alert_notified = 0, reviewed_at = ?
            WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
          `).bind(nextStatus, nowIso, expectedUser, uid, uid).run();
        }

        const updated = await getDonationByUidOrId(env.DB, expectedUser, uid);
        return jsonResponse({ ok: true, item: updated ? mapDonationRow(updated, expectedUser) : null });
      }

      if (path === "/api/donations/clear" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const body = await request.json().catch(() => ({}));
        const uids = parseIdList(body.alert_uids || []);
        if (uids.length > 0) {
          const ph = uids.map(() => "?").join(",");
          await env.DB.prepare(`DELETE FROM donations WHERE streamer_username = ? AND (alert_uid IN (${ph}) OR CAST(id AS TEXT) IN (${ph}))`).bind(expectedUser, ...uids, ...uids).run();
        }
        return jsonResponse({ ok: true, cleared: uids.length });
      }

      const delMatch = path.match(/^\/api\/donations\/([^/]+)$/);
      if (delMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        const uid = decodeURIComponent(delMatch[1]);
        await env.DB.prepare(`
          DELETE FROM donations
          WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
        `).bind(expectedUser, uid, uid).run();
        return jsonResponse({ ok: true, deleted: uid });
      }

      return jsonResponse({ ok: false, error: "المسار غير موجود" }, 404);
    } catch (err) {
      return jsonResponse({ ok: false, error: err?.message || "خطأ داخلي في الخادم" }, 500);
    }
  }
};
