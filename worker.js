var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");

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

function normalizeNetwork(raw) {
  const s = String(raw || "").toLowerCase().trim();
  return s === "almadar" || s === "madar" ? "almadar" : "libyana";
}
__name(normalizeNetwork, "normalizeNetwork");
__name2(normalizeNetwork, "normalizeNetwork");

function isLegacyVideoUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return false;
  if (s === LEGACY_OLD_VIDEO_URL) return true;
  return /(?:^|\/)video\.mp4(?:\?.*)?$/i.test(s) && s.includes("cgtevil");
}
__name(isLegacyVideoUrl, "isLegacyVideoUrl");
__name2(isLegacyVideoUrl, "isLegacyVideoUrl");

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
      const markerIdx = parts.findIndex(
        (p) => p === "embed" || p === "shorts" || p === "live" || p === "v"
      );

      if (
        markerIdx !== -1 &&
        parts[markerIdx + 1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])
      ) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
  }

  return "";
}
__name(extractYouTubeId, "extractYouTubeId");
__name2(extractYouTubeId, "extractYouTubeId");

function extractDefaultVideoCandidate(obj = {}) {
  if (!obj || typeof obj !== "object") return "";

  const nestedAudio =
    obj.audio && typeof obj.audio === "object" ? obj.audio : null;

  const nestedAudioSettings =
    obj.audio_settings && typeof obj.audio_settings === "object"
      ? obj.audio_settings
      : null;

  return (
    obj.default_video_url ??
    obj.defaultVideoUrl ??
    obj.default_alert_video ??
    obj.defaultAlertVideo ??
    nestedAudio?.default_video_url ??
    nestedAudio?.defaultVideoUrl ??
    nestedAudioSettings?.default_video_url ??
    nestedAudioSettings?.defaultVideoUrl ??
    ""
  );
}
__name(extractDefaultVideoCandidate, "extractDefaultVideoCandidate");
__name2(extractDefaultVideoCandidate, "extractDefaultVideoCandidate");

function sanitizeVideoUrl(
  rawUrl,
  fallback = NEW_DEFAULT_VIDEO_URL,
  allowLegacyReplace = true
) {
  const clean = String(rawUrl || "").trim().slice(0, 400);
  const safeFallback =
    fallback && !isLegacyVideoUrl(fallback)
      ? fallback
      : NEW_DEFAULT_VIDEO_URL;

  if (!clean) return safeFallback;
  if (allowLegacyReplace && isLegacyVideoUrl(clean)) return safeFallback;

  if (!/^https?:\/\//i.test(clean) && !clean.startsWith("/")) {
    const relPath = clean.replace(
      /^(\.\/|blob\/main\/|raw\/main\/|refs\/heads\/main\/)/,
      ""
    );

    if (/^[a-zA-Z0-9._/-]+\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(relPath)) {
      const resolved = `${GITHUB_RAW_BASE}${relPath}`;
      return allowLegacyReplace && isLegacyVideoUrl(resolved)
        ? safeFallback
        : resolved;
    }
  }

  try {
    const u = new URL(clean);
    const parts = u.pathname.split("/").filter(Boolean);

    if (
      u.hostname === "github.com" &&
      parts.length >= 5 &&
      (parts[2] === "blob" || parts[2] === "raw")
    ) {
      const branch =
        parts[3] === "refs" && parts[4] === "heads"
          ? parts[5]
          : parts[3];

      const rest =
        parts[3] === "refs" && parts[4] === "heads"
          ? parts.slice(6)
          : parts.slice(4);

      if (branch && rest.length > 0) {
        const rawUrlOut =
          `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${branch}/${rest.join("/")}`;

        return allowLegacyReplace && isLegacyVideoUrl(rawUrlOut)
          ? safeFallback
          : rawUrlOut;
      }
    }

    if (u.protocol === "https:" || u.protocol === "http:") {
      const out = u.toString();
      return allowLegacyReplace && isLegacyVideoUrl(out)
        ? safeFallback
        : out;
    }
  } catch {
  }

  return safeFallback;
}
__name(sanitizeVideoUrl, "sanitizeVideoUrl");
__name2(sanitizeVideoUrl, "sanitizeVideoUrl");

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}
__name(jsonResponse, "jsonResponse");
__name2(jsonResponse, "jsonResponse");

function toBase64Url(input) {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;

  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
__name(toBase64Url, "toBase64Url");
__name2(toBase64Url, "toBase64Url");

function fromBase64UrlToJson(b64Url) {
  const normalized = b64Url.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(
    atob(normalized + "=".repeat((4 - normalized.length % 4) % 4))
  );
}
__name(fromBase64UrlToJson, "fromBase64UrlToJson");
__name2(fromBase64UrlToJson, "fromBase64UrlToJson");

async function signToken(payloadObj, secret) {
  const headerB64 = toBase64Url(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  );

  const payloadB64 = toBase64Url(JSON.stringify(payloadObj));
  const data = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data)
  );

  return `${data}.${toBase64Url(new Uint8Array(sigBuffer))}`;
}
__name(signToken, "signToken");
__name2(signToken, "signToken");

async function verifyToken(token, secret, expectedSub = DEFAULT_USER) {
  try {
    if (!token || typeof token !== "string") return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = parts;
    const data = `${headerB64}.${payloadB64}`;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const normalizedSig =
      sigB64.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - sigB64.length % 4) % 4);

    const sigBinary = atob(normalizedSig);
    const sigBytes = new Uint8Array(sigBinary.length);

    for (let i = 0; i < sigBinary.length; i++) {
      sigBytes[i] = sigBinary.charCodeAt(i);
    }

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes,
      new TextEncoder().encode(data)
    );

    if (!valid) return null;

    const payload = fromBase64UrlToJson(payloadB64);

    if (
      !payload ||
      payload.sub !== expectedSub ||
      Number(payload.exp) <= Math.floor(Date.now() / 1e3)
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
__name(verifyToken, "verifyToken");
__name2(verifyToken, "verifyToken");

function getAuthSecret(env) {
  return env?.JWT_SECRET
    ? String(env.JWT_SECRET)
    : DEFAULT_SECRET;
}
__name(getAuthSecret, "getAuthSecret");
__name2(getAuthSecret, "getAuthSecret");

function getStreamerPassword(env) {
  return env?.STREAMER_PASS
    ? String(env.STREAMER_PASS)
    : DEFAULT_PASS;
}
__name(getStreamerPassword, "getStreamerPassword");
__name2(getStreamerPassword, "getStreamerPassword");

async function getVerifiedStreamerPayload(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  return await verifyToken(token, getAuthSecret(env), DEFAULT_USER);
}
__name(getVerifiedStreamerPayload, "getVerifiedStreamerPayload");
__name2(getVerifiedStreamerPayload, "getVerifiedStreamerPayload");

async function isAuthorizedStreamer(request, env) {
  return Boolean(await getVerifiedStreamerPayload(request, env));
}
__name(isAuthorizedStreamer, "isAuthorizedStreamer");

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

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS widget_audio_settings (
      streamer_username TEXT PRIMARY KEY,
      muted INTEGER DEFAULT 0,
      volume INTEGER DEFAULT 100,
      default_video_url TEXT DEFAULT '',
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
}
__name(ensureSchema, "ensureSchema");

function normalizeAudioSettings(raw) {
  if (!raw || typeof raw !== "object") {
    return { muted: false, volume: 100 };
  }

  const muted =
    typeof raw.muted === "boolean"
      ? raw.muted
      : Number(raw.muted) === 1;

  let volNum = Number(raw.volume);

  if (!Number.isFinite(volNum)) {
    volNum = 100;
  } else if (volNum > 0 && volNum <= 1) {
    volNum = Math.round(volNum * 100);
  } else {
    volNum = Math.round(volNum);
  }

  return {
    muted,
    volume: Math.max(0, Math.min(100, volNum))
  };
}
__name(normalizeAudioSettings, "normalizeAudioSettings");

function formatAudioPayload(
  audio,
  defaultVideoUrl = NEW_DEFAULT_VIDEO_URL
) {
  const cleanVideo = sanitizeVideoUrl(
    defaultVideoUrl,
    NEW_DEFAULT_VIDEO_URL,
    true
  );

  return {
    ok: true,
    default_video_url: cleanVideo,
    audio: {
      ...audio,
      default_video_url: cleanVideo
    },
    audio_settings: {
      muted: audio.muted,
      volume: audio.volume / 100,
      default_video_url: cleanVideo
    }
  };
}
__name(formatAudioPayload, "formatAudioPayload");

async function getWidgetSettingsForStreamer(db, streamerUsername) {
  const row = await db.prepare(
    "SELECT muted, volume, default_video_url FROM widget_audio_settings WHERE streamer_username = ? LIMIT 1"
  ).bind(streamerUsername).first();

  if (!row) {
    return {
      muted: false,
      volume: 100,
      default_video_url: NEW_DEFAULT_VIDEO_URL
    };
  }

  return {
    muted: Number(row.muted) === 1,
    volume: Math.max(0, Math.min(100, Number(row.volume ?? 100))),
    default_video_url: sanitizeVideoUrl(
      row.default_video_url,
      NEW_DEFAULT_VIDEO_URL,
      true
    )
  };
}
__name(getWidgetSettingsForStreamer, "getWidgetSettingsForStreamer");

async function saveWidgetSettingsForStreamer(
  db,
  streamerUsername,
  payloadObj = {},
  currentSettings = null
) {
  const current =
    currentSettings ||
    await getWidgetSettingsForStreamer(db, streamerUsername);

  const normalized = normalizeAudioSettings({
    ...current,
    ...payloadObj
  });

  const rawCandidate = String(
    extractDefaultVideoCandidate(payloadObj) || ""
  ).trim();

  const defaultVideoUrl = rawCandidate
    ? sanitizeVideoUrl(rawCandidate, NEW_DEFAULT_VIDEO_URL, true)
    : sanitizeVideoUrl(
        current.default_video_url,
        NEW_DEFAULT_VIDEO_URL,
        true
      );

  const nowIso = new Date().toISOString();

  await db.prepare(`
      INSERT INTO widget_audio_settings
        (streamer_username, muted, volume, default_video_url, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(streamer_username) DO UPDATE SET
        muted = excluded.muted,
        volume = excluded.volume,
        default_video_url = excluded.default_video_url,
        updated_at = excluded.updated_at
    `).bind(
      streamerUsername,
      normalized.muted ? 1 : 0,
      normalized.volume,
      defaultVideoUrl,
      nowIso
    ).run();

  return {
    ...normalized,
    default_video_url: defaultVideoUrl
  };
}
__name(saveWidgetSettingsForStreamer, "saveWidgetSettingsForStreamer");

function mapTierRow(
  row,
  fallbackUser = DEFAULT_USER,
  fallbackVideo = NEW_DEFAULT_VIDEO_URL
) {
  const rawMax =
    row.max_amount === null || row.max_amount === undefined
      ? null
      : Number(row.max_amount);

  const maxAmount =
    rawMax !== null && Number.isFinite(rawMax) && rawMax > 0
      ? rawMax
      : null;

  const ytId = extractYouTubeId(row.youtube_video_id);
  const storedVideo = String(row.video_url || "").trim();

  return {
    id: row.id,
    tier_key: row.tier_key,
    streamer_username: row.streamer_username || fallbackUser,
    name: row.name || "طبقة جديدة",
    min_amount: Number(row.min_amount) || 0,
    max_amount: maxAmount,
    enabled: row.enabled === 0 ? false : true,
    video_url: ytId
      ? ""
      : storedVideo
        ? sanitizeVideoUrl(storedVideo, fallbackVideo, true)
        : fallbackVideo,
    youtube_video_id: ytId,
    sort_order: Number(row.sort_order) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}
__name(mapTierRow, "mapTierRow");

async function getTiersForStreamer(
  db,
  streamerUsername,
  fallbackVideo = NEW_DEFAULT_VIDEO_URL
) {
  const rows = await db.prepare(`
      SELECT * FROM tiers
      WHERE streamer_username = ?
      ORDER BY min_amount DESC, sort_order ASC, id ASC
    `).bind(streamerUsername).all();

  return (rows.results || []).map(
    (r) => mapTierRow(r, streamerUsername, fallbackVideo)
  );
}
__name(getTiersForStreamer, "getTiersForStreamer");

function resolveTierForAmount(tiers = [], amount = 0, tierKey = "") {
  const enabledTiers = tiers.filter((t) => t.enabled !== false);

  if (tierKey) {
    const byKey = enabledTiers.find(
      (t) => t.tier_key === tierKey
    );

    if (byKey) return byKey;
  }

  const amt = Number(amount) || 0;

  return enabledTiers.find(
    (t) =>
      amt >= Number(t.min_amount || 0) &&
      (t.max_amount === null || amt <= Number(t.max_amount))
  ) || null;
}
__name(resolveTierForAmount, "resolveTierForAmount");

function mapDonationRow(
  row,
  fallbackUser = DEFAULT_USER,
  widgetSettings = null,
  tiers = []
) {
  const isTest = Number(row.is_test) === 1;

  const fallbackVideo =
    widgetSettings?.default_video_url || NEW_DEFAULT_VIDEO_URL;

  const resolvedAudio = widgetSettings
    ? normalizeAudioSettings(widgetSettings)
    : null;

  const matchedTier = resolveTierForAmount(
    tiers,
    row.amount,
    row.tier_key
  );

  const ytId =
    extractYouTubeId(row.youtube_video_id) ||
    (matchedTier?.youtube_video_id || "");

  const storedVideo = String(row.video_url || "").trim();
  const tierVideo = String(matchedTier?.video_url || "").trim();

  const candidateVideo =
    storedVideo && !isLegacyVideoUrl(storedVideo)
      ? storedVideo
      : tierVideo || fallbackVideo;

  const videoUrl = ytId
    ? ""
    : sanitizeVideoUrl(candidateVideo, fallbackVideo, true);

  return {
    id: row.id,
    db_id: row.id,
    alert_uid: row.alert_uid,
    streamer_username: row.streamer_username || fallbackUser,
    donor_name: row.donor_name || "داعم",
    amount: Number(row.amount) || 0,
    message: row.message || "",
    tracking_code: row.tracking_code || "",
    sender_last_digits: row.sender_last_digits || "",
    network: normalizeNetwork(row.network),
    tier_key: row.tier_key || matchedTier?.tier_key || "",
    video_url: videoUrl,
    alert_video: videoUrl,
    youtube_video_id: ytId,
    review_status: row.review_status || "pending",
    alert_notified: Number(row.alert_notified) || 0,
    is_manual_test: isTest,

    ...(resolvedAudio
      ? {
          audio_settings: {
            muted: resolvedAudio.muted,
            volume: resolvedAudio.volume / 100,
            default_video_url: fallbackVideo
          },
          muted: resolvedAudio.muted,
          volume: resolvedAudio.volume / 100
        }
      : {}),

    created_at: row.created_at,
    reviewed_at: row.reviewed_at || ""
  };
}
__name(mapDonationRow, "mapDonationRow");

var worker_default = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const expectedUser = DEFAULT_USER;

    try {
      if (path === "/api/auth/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));

        if (
          String(body.username || "").trim() !== expectedUser ||
          String(body.password || "") !== getStreamerPassword(env)
        ) {
          return jsonResponse(
            {
              ok: false,
              error: "اسم المستخدم أو رمز الدخول غير صحيح"
            },
            401
          );
        }

        const nowSec = Math.floor(Date.now() / 1e3);
        const expSec = nowSec + TOKEN_TTL_SECONDS;

        const token = await signToken(
          {
            sub: expectedUser,
            role: "streamer",
            iat: nowSec,
            exp: expSec
          },
          getAuthSecret(env)
        );

        return jsonResponse({
          ok: true,
          token,
          username: expectedUser,
          expires_at: expSec * 1e3
        });
      }

      if (path === "/api/health" && method === "GET") {
        return jsonResponse({
          ok: true,
          service: "cgtevil-donations-api",
          hasDb: Boolean(env.DB)
        });
      }

      if (!env.DB) {
        return jsonResponse(
          {
            ok: false,
            error: "قاعدة البيانات D1 غير مرتبطة"
          },
          500
        );
      }

      await ensureSchema(env.DB);

      if (path === "/api/public/top-supporters" && method === "GET") {
        const streamer =
          String(url.searchParams.get("streamer") || expectedUser).trim() ||
          expectedUser;

        const rows = await env.DB.prepare(`
            SELECT
              donor_name,
              SUM(amount) AS amount,
              MAX(created_at) AS created_at,
              'approved' AS review_status
            FROM donations
            WHERE streamer_username = ?
              AND review_status = 'approved'
              AND is_test = 0
            GROUP BY donor_name
            ORDER BY amount DESC, created_at DESC
            LIMIT 20
          `).bind(streamer).all();

        return jsonResponse({
          ok: true,
          items: rows.results || []
        });
      }

      if (path === "/api/donations" && method === "GET") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const streamer =
          String(url.searchParams.get("streamer") || expectedUser).trim() ||
          expectedUser;

        const [settings, tiers, rows] = await Promise.all([
          getWidgetSettingsForStreamer(env.DB, streamer),
          getTiersForStreamer(env.DB, streamer),
          env.DB.prepare(
            "SELECT * FROM donations WHERE streamer_username = ? ORDER BY id DESC LIMIT 200"
          ).bind(streamer).all()
        ]);

        return jsonResponse({
          ok: true,
          items: (rows.results || []).map(
            (r) => mapDonationRow(r, streamer, settings, tiers)
          )
        });
      }

      if (path === "/api/donations" && method === "POST") {
        const body = await request.json().catch(() => ({}));

        const streamer =
          String(
            body.streamer_username || body.streamer || expectedUser
          ).trim() || expectedUser;

        const donorName = String(body.donor_name || "")
          .trim()
          .slice(0, 40);

        const amount = Math.round(Number(body.amount) || 0);

        if (!donorName || amount <= 0) {
          return jsonResponse(
            {
              ok: false,
              error: "بيانات الدعم غير مكتملة"
            },
            400
          );
        }

        const [settings, tiers] = await Promise.all([
          getWidgetSettingsForStreamer(env.DB, streamer),
          getTiersForStreamer(env.DB, streamer)
        ]);

        const matchedTier = resolveTierForAmount(
          tiers,
          amount,
          String(body.tier_key || "").trim()
        );

        const alertUid = String(
          body.alert_uid ||
          body.id ||
          `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        ).slice(0, 100);

        const ytId =
          extractYouTubeId(body.youtube_video_id) ||
          matchedTier?.youtube_video_id ||
          "";

        const rawVideo =
          String(body.video_url || "").trim() ||
          matchedTier?.video_url ||
          settings.default_video_url;

        const videoUrl = ytId
          ? ""
          : sanitizeVideoUrl(
              rawVideo,
              settings.default_video_url,
              true
            );

        const nowIso = new Date().toISOString();

        await env.DB.prepare(`
            INSERT OR IGNORE INTO donations (
              alert_uid,
              streamer_username,
              device_id,
              donor_name,
              amount,
              message,
              tracking_code,
              sender_last_digits,
              copied_code,
              elapsed_seconds,
              network,
              tier_key,
              video_url,
              youtube_video_id,
              review_status,
              alert_notified,
              is_test,
              created_at,
              reviewed_at
            )
            VALUES (
              ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?,
              'pending', 0, 0, ?, ''
            )
          `).bind(
            alertUid,
            streamer,
            String(body.device_id || "").slice(0, 80),
            donorName,
            amount,
            String(body.message || "").slice(0, 160),
            String(body.tracking_code || "").slice(0, 24),
            String(body.sender_last_digits || "")
              .replace(/\D/g, "")
              .slice(0, 4),
            body.copied_code ? 1 : 0,
            normalizeNetwork(body.network),
            String(body.tier_key || matchedTier?.tier_key || ""),
            videoUrl,
            ytId,
            nowIso
          ).run();

        const created = await env.DB.prepare(
          "SELECT * FROM donations WHERE alert_uid = ? LIMIT 1"
        ).bind(alertUid).first();

        return jsonResponse(
          {
            ok: true,
            item: created
              ? mapDonationRow(created, streamer, settings, tiers)
              : null
          },
          201
        );
      }

      const reviewMatch = path.match(
        /^\/api\/donations\/([^/]+)\/(approve|reject)$/
      );

      if (reviewMatch && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const uidOrId = decodeURIComponent(reviewMatch[1]);

        const action =
          reviewMatch[2] === "reject" ? "rejected" : "approved";

        const existing = await env.DB.prepare(
          "SELECT * FROM donations WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?) LIMIT 1"
        ).bind(expectedUser, uidOrId, uidOrId).first();

        if (!existing) {
          return jsonResponse(
            {
              ok: false,
              error: "الطلب غير موجود"
            },
            404
          );
        }

        await env.DB.prepare(
          "UPDATE donations SET review_status = ?, reviewed_at = ?, alert_notified = CASE WHEN ? = 'approved' THEN 0 ELSE alert_notified END WHERE id = ?"
        ).bind(
          action,
          new Date().toISOString(),
          action,
          existing.id
        ).run();

        const [updated, settings, tiers] = await Promise.all([
          env.DB.prepare(
            "SELECT * FROM donations WHERE id = ? LIMIT 1"
          ).bind(existing.id).first(),
          getWidgetSettingsForStreamer(env.DB, expectedUser),
          getTiersForStreamer(env.DB, expectedUser)
        ]);

        return jsonResponse({
          ok: true,
          item: updated
            ? mapDonationRow(updated, expectedUser, settings, tiers)
            : null
        });
      }

      const delMatch = path.match(/^\/api\/donations\/([^/]+)$/);

      if (delMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const uidOrId = decodeURIComponent(delMatch[1]);

        await env.DB.prepare(
          "DELETE FROM donations WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)"
        ).bind(expectedUser, uidOrId, uidOrId).run();

        return jsonResponse({
          ok: true,
          deleted: uidOrId
        });
      }

      if (path === "/api/donations/clear" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const body = await request.json().catch(() => ({}));
        const uids = Array.isArray(body.alert_uids)
          ? body.alert_uids
          : [];

        const stmts = uids.map(
          (u) =>
            env.DB.prepare(
              "DELETE FROM donations WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)"
            ).bind(expectedUser, String(u), String(u))
        );

        if (stmts.length) {
          await env.DB.batch(stmts);
        }

        return jsonResponse({
          ok: true,
          cleared: uids
        });
      }

      if (path === "/api/tiers" && method === "GET") {
        const streamer =
          String(url.searchParams.get("streamer") || expectedUser).trim() ||
          expectedUser;

        const settings = await getWidgetSettingsForStreamer(
          env.DB,
          streamer
        );

        const items = await getTiersForStreamer(
          env.DB,
          streamer,
          settings.default_video_url
        );

        return jsonResponse({
          ok: true,
          items,
          tiers: items,
          default_video_url: settings.default_video_url
        });
      }

      if (
        path === "/api/tiers" &&
        (
          method === "POST" ||
          method === "PUT" ||
          method === "PATCH"
        )
      ) {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const body = await request.json().catch(() => ({}));

        const streamer =
          String(
            body.streamer_username || body.streamer || expectedUser
          ).trim() || expectedUser;

        const currentSettings = await getWidgetSettingsForStreamer(
          env.DB,
          streamer
        );

        const candidateDefaultVideo =
          extractDefaultVideoCandidate(body);

        const nextDefaultVideo = candidateDefaultVideo
          ? (
              await saveWidgetSettingsForStreamer(
                env.DB,
                streamer,
                {
                  ...currentSettings,
                  default_video_url: candidateDefaultVideo
                },
                currentSettings
              )
            ).default_video_url
          : currentSettings.default_video_url;

        const list = Array.isArray(body.tiers)
          ? body.tiers
          : Array.isArray(body.items)
            ? body.items
            : null;

        if (list) {
          const nowIso = new Date().toISOString();

          const stmts = [
            env.DB.prepare(
              "DELETE FROM tiers WHERE streamer_username = ?"
            ).bind(streamer)
          ];

          list.forEach((t, idx) => {
            const key = String(
              t.tier_key || t.id || `layer_${idx + 1}`
            ).slice(0, 80);

            const minAmt = Math.max(
              1,
              Math.round(Number(t.min_amount ?? t.minAmount ?? 1) || 1)
            );

            const rawMax = t.max_amount ?? t.maxAmount;

            const maxAmt =
              rawMax !== null &&
              rawMax !== undefined &&
              rawMax !== "" &&
              Number(rawMax) > 0
                ? Math.max(minAmt, Math.round(Number(rawMax)))
                : null;

            const ytId = extractYouTubeId(
              t.youtube_video_id ?? t.youtubeVideoId ?? ""
            );

            const rawTierVideo = String(
              t.video_url ?? t.videoUrl ?? ""
            ).trim();

            const vid = ytId
              ? ""
              : sanitizeVideoUrl(
                  rawTierVideo || nextDefaultVideo,
                  nextDefaultVideo,
                  true
                );

            stmts.push(
              env.DB.prepare(`
                  INSERT INTO tiers (
                    tier_key,
                    streamer_username,
                    name,
                    min_amount,
                    max_amount,
                    enabled,
                    video_url,
                    youtube_video_id,
                    sort_order,
                    created_at,
                    updated_at
                  )
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `).bind(
                key,
                streamer,
                String(t.name || `طبقة ${idx + 1}`).slice(0, 40),
                minAmt,
                maxAmt,
                t.enabled === false || Number(t.enabled) === 0 ? 0 : 1,
                vid,
                ytId,
                idx,
                nowIso,
                nowIso
              )
            );
          });

          await env.DB.batch(stmts);
        }

        const items = await getTiersForStreamer(
          env.DB,
          streamer,
          nextDefaultVideo
        );

        return jsonResponse({
          ok: true,
          items,
          tiers: items,
          default_video_url: nextDefaultVideo
        });
      }

      const tierDelMatch = path.match(/^\/api\/tiers\/([^/]+)$/);

      if (tierDelMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const key = decodeURIComponent(tierDelMatch[1]);

        await env.DB.prepare(
          "DELETE FROM tiers WHERE streamer_username = ? AND (tier_key = ? OR CAST(id AS TEXT) = ?)"
        ).bind(expectedUser, key, key).run();

        return jsonResponse({
          ok: true,
          deleted: key
        });
      }

      if (path === "/api/widget/audio" && method === "GET") {
        const streamer =
          String(url.searchParams.get("streamer") || expectedUser).trim() ||
          expectedUser;

        const settings = await getWidgetSettingsForStreamer(
          env.DB,
          streamer
        );

        return jsonResponse(
          formatAudioPayload(settings, settings.default_video_url)
        );
      }

      if (
        path === "/api/widget/audio" &&
        (
          method === "POST" ||
          method === "PUT" ||
          method === "PATCH"
        )
      ) {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const body = await request.json().catch(() => ({}));

        const streamer =
          String(
            body.streamer_username || body.streamer || expectedUser
          ).trim() || expectedUser;

        const saved = await saveWidgetSettingsForStreamer(
          env.DB,
          streamer,
          body
        );

        return jsonResponse(
          formatAudioPayload(saved, saved.default_video_url)
        );
      }

      if (path === "/api/alerts/pending-dispatch" && method === "GET") {
        const streamer =
          String(url.searchParams.get("streamer") || expectedUser).trim() ||
          expectedUser;

        const [settings, tiers, rows] = await Promise.all([
          getWidgetSettingsForStreamer(env.DB, streamer),
          getTiersForStreamer(env.DB, streamer),
          env.DB.prepare(
            "SELECT * FROM donations WHERE streamer_username = ? AND review_status = 'approved' AND alert_notified = 0 ORDER BY id ASC LIMIT 10"
          ).bind(streamer).all()
        ]);

        const items = (rows.results || []).map(
          (r) => mapDonationRow(r, streamer, settings, tiers)
        );

        return jsonResponse({
          ok: true,
          items,
          ...formatAudioPayload(settings, settings.default_video_url)
        });
      }

      if (path === "/api/alerts/ack" && method === "POST") {
        const body = await request.json().catch(() => ({}));

        const keys = [
          ...new Set(
            [...body.ids || [], ...body.alert_uids || []]
              .map((x) => String(x || "").trim())
              .filter(Boolean)
          )
        ];

        const isAuthed = await isAuthorizedStreamer(request, env);

        if (keys.length) {
          if (isAuthed) {
            const stmts = keys.map(
              (k) =>
                env.DB.prepare(
                  "UPDATE donations SET alert_notified = 1 WHERE alert_uid = ? OR CAST(id AS TEXT) = ?"
                ).bind(k, k)
            );

            await env.DB.batch(stmts);
          } else {
            const safeKeys = keys.filter(
              (k) =>
                !k.startsWith("test_") &&
                !k.startsWith("default_preview_") &&
                !k.startsWith("layer_preview_")
            );

            if (safeKeys.length) {
              const stmts = safeKeys.map(
                (k) =>
                  env.DB.prepare(
                    "UPDATE donations SET alert_notified = 1 WHERE review_status = 'approved' AND (alert_uid = ? OR CAST(id AS TEXT) = ?)"
                  ).bind(k, k)
              );

              await env.DB.batch(stmts);
            }
          }
        }

        return jsonResponse({
          ok: true,
          acked: keys
        });
      }

      // Modified test endpoint:
      // Saves the test alert in D1 so TikTok Live Studio
      // can receive it through /api/alerts/pending-dispatch.
      if (path === "/api/alerts/test" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse(
            {
              ok: false,
              error: "غير مصرح لك بالوصول"
            },
            401
          );
        }

        const body = await request.json().catch(() => ({}));

        const streamer =
          String(
            body.streamer_username || body.streamer || expectedUser
          ).trim() || expectedUser;

        const [settings, tiers] = await Promise.all([
          getWidgetSettingsForStreamer(env.DB, streamer),
          getTiersForStreamer(env.DB, streamer)
        ]);

        const amount = Math.max(
          1,
          Math.round(Number(body.amount) || 25)
        );

        const matchedTier = resolveTierForAmount(
          tiers,
          amount,
          String(body.tier_key || "").trim()
        );

        const ytId =
          extractYouTubeId(body.youtube_video_id) ||
          matchedTier?.youtube_video_id ||
          "";

        const rawVideo =
          String(body.video_url || "").trim() ||
          matchedTier?.video_url ||
          settings.default_video_url;

        const videoUrl = ytId
          ? ""
          : sanitizeVideoUrl(
              rawVideo,
              settings.default_video_url,
              true
            );

        const audio = normalizeAudioSettings(
          body.audio_settings || settings
        );

        // Unique test alert ID.
        const alertUid =
          `widget_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        const donorName = String(
          body.donor_name || "داعم تجريبي"
        ).slice(0, 40);

        const message = String(
          body.message || "اختبار تنبيه دعم مباشر!"
        ).slice(0, 160);

        const nowIso = new Date().toISOString();

        // Save test alert in D1 as approved and waiting for dispatch.
        await env.DB.prepare(`
          INSERT INTO donations (
            alert_uid,
            streamer_username,
            device_id,
            donor_name,
            amount,
            message,
            tracking_code,
            sender_last_digits,
            copied_code,
            elapsed_seconds,
            network,
            tier_key,
            video_url,
            youtube_video_id,
            review_status,
            alert_notified,
            is_test,
            created_at,
            reviewed_at
          )
          VALUES (
            ?, ?, '', ?, ?, ?, '', '', 0, 0,
            ?, ?, ?, ?, 'approved', 0, 1, ?, ''
          )
        `).bind(
          alertUid,
          streamer,
          donorName,
          amount,
          message,
          normalizeNetwork(body.network),
          String(body.tier_key || matchedTier?.tier_key || ""),
          videoUrl,
          ytId,
          nowIso
        ).run();

        const created = await env.DB.prepare(
          "SELECT * FROM donations WHERE alert_uid = ? LIMIT 1"
        ).bind(alertUid).first();

        const payload = created
          ? mapDonationRow(created, streamer, settings, tiers)
          : {
              id: alertUid,
              db_id: 0,
              alert_uid: alertUid,
              streamer_username: streamer,
              donor_name: donorName,
              amount,
              message,
              network: normalizeNetwork(body.network),
              tier_key: String(
                body.tier_key || matchedTier?.tier_key || ""
              ),
              video_url: videoUrl,
              youtube_video_id: ytId,
              review_status: "approved",
              alert_notified: 0,
              is_manual_test: true,
              audio_settings: {
                muted: audio.muted,
                volume: audio.volume / 100,
                default_video_url: settings.default_video_url
              },
              muted: audio.muted,
              volume: audio.volume / 100,
              created_at: nowIso
            };

        return jsonResponse({
          ok: true,
          item: payload,
          alert: payload
        });
      }

      return jsonResponse(
        {
          ok: false,
          error: "المسار غير موجود"
        },
        404
      );

    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          error: err?.message || "خطأ داخلي في الخادم"
        },
        500
      );
    }
  }
};

export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
