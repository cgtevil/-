const DEFAULT_USER = "cgt_evil";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

function toBase64Url(input) {
  const bytes = typeof input === "string"
    ? new TextEncoder().encode(input)
    : input;

  let binary = "";

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64UrlToJson(b64Url) {
  const normalized = b64Url
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = normalized +
    "=".repeat((4 - (normalized.length % 4)) % 4);

  return JSON.parse(atob(padded));
}

async function signToken(payloadObj, secret) {
  const headerB64 = toBase64Url(
    JSON.stringify({ alg: "HS256", typ: "JWT" })
  );

  const payloadB64 = toBase64Url(
    JSON.stringify(payloadObj)
  );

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

  const sigB64 = toBase64Url(
    new Uint8Array(sigBuffer)
  );

  return `${data}.${sigB64}`;
}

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
      "=".repeat((4 - (sigB64.length % 4)) % 4);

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
      Number(payload.exp) <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

async function getVerifiedStreamerPayload(request, env) {
  const authHeader = request.headers.get("Authorization") || "";

  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const secret = String(env.JWT_SECRET || "");
  const expectedUser = String(
    env.STREAMER_USER || DEFAULT_USER
  ).trim();

  if (!secret || secret.length < 32) return null;

  return await verifyToken(token, secret, expectedUser);
}

async function isAuthorizedStreamer(request, env) {
  const payload = await getVerifiedStreamerPayload(request, env);
  return Boolean(payload);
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
      video_url TEXT DEFAULT '',
      youtube_video_id TEXT DEFAULT '',
      review_status TEXT DEFAULT 'pending',
      alert_notified INTEGER DEFAULT 0,
      is_test INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      reviewed_at TEXT DEFAULT ''
    )
  `).run();

  const cols = await db.prepare(
    "PRAGMA table_info(donations)"
  ).all();

  const existing = new Set(
    (cols.results || []).map((c) => c.name)
  );

  if (!existing.has("reviewed_at")) {
    await db.prepare(
      "ALTER TABLE donations ADD COLUMN reviewed_at TEXT DEFAULT ''"
    ).run();
  }

  if (!existing.has("is_test")) {
    await db.prepare(
      "ALTER TABLE donations ADD COLUMN is_test INTEGER DEFAULT 0"
    ).run();
  }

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
      max_amount INTEGER NOT NULL,
      sort_order INTEGER DEFAULT 0,
      video_url TEXT DEFAULT '',
      youtube_video_id TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();

  const tierCols = await db.prepare(
    "PRAGMA table_info(tiers)"
  ).all();

  const existingTierCols = new Set(
    (tierCols.results || []).map((c) => c.name)
  );

  if (!existingTierCols.has("video_url")) {
    await db.prepare(
      "ALTER TABLE tiers ADD COLUMN video_url TEXT DEFAULT ''"
    ).run();
  }

  if (!existingTierCols.has("youtube_video_id")) {
    await db.prepare(
      "ALTER TABLE tiers ADD COLUMN youtube_video_id TEXT DEFAULT ''"
    ).run();
  }
}

function normalizeAudioSettings(raw) {
  if (!raw || typeof raw !== "object") {
    return { muted: false, volume: 100 };
  }

  const muted = typeof raw.muted === "boolean"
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

  const volume = Math.max(0, Math.min(100, volNum));

  return { muted, volume };
}

function formatAudioPayload(audio) {
  return {
    audio,
    audio_settings: {
      muted: audio.muted,
      volume: audio.volume / 100
    }
  };
}

async function getAudioSettingsForStreamer(db, streamerUsername) {
  const row = await db
    .prepare(`
      SELECT muted, volume
      FROM widget_audio_settings
      WHERE streamer_username = ?
      LIMIT 1
    `)
    .bind(streamerUsername)
    .first();

  if (!row) {
    return { muted: false, volume: 100 };
  }

  return {
    muted: Number(row.muted) === 1,
    volume: Math.max(
      0,
      Math.min(100, Number(row.volume ?? 100))
    )
  };
}

async function saveAudioSettingsForStreamer(
  db,
  streamerUsername,
  audioObj
) {
  const normalized = normalizeAudioSettings(audioObj);
  const nowIso = new Date().toISOString();

  await db.prepare(`
    INSERT INTO widget_audio_settings
      (streamer_username, muted, volume, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(streamer_username) DO UPDATE SET
      muted = excluded.muted,
      volume = excluded.volume,
      updated_at = excluded.updated_at
  `).bind(
    streamerUsername,
    normalized.muted ? 1 : 0,
    normalized.volume,
    nowIso
  ).run();

  return normalized;
}

function mapDonationRow(
  row,
  fallbackUser = DEFAULT_USER,
  audioSettings = null
) {
  const isTest = Number(row.is_test) === 1;

  const resolvedAudio = audioSettings
    ? normalizeAudioSettings(audioSettings)
    : null;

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
    video_url: row.video_url || "",
    youtube_video_id: row.youtube_video_id || "",
    review_status: row.review_status || "pending",
    alert_notified: Number(row.alert_notified) || 0,
    is_manual_test: isTest,
    ...(resolvedAudio
      ? {
          audio_settings: {
            muted: resolvedAudio.muted,
            volume: resolvedAudio.volume / 100
          },
          muted: resolvedAudio.muted,
          volume: resolvedAudio.volume / 100
        }
      : {}),
    created_at: row.created_at,
    reviewed_at: row.reviewed_at || ""
  };
}

function mapTierRow(row, fallbackUser = DEFAULT_USER) {
  return {
    id: row.id,
    tier_key: row.tier_key,
    streamer_username: row.streamer_username || fallbackUser,
    name: row.name || "طبقة",
    min_amount: Number(row.min_amount) || 0,
    max_amount: Number(row.max_amount) || 0,
    sort_order: Number(row.sort_order) || 0,
    video_url: row.video_url || "",
    youtube_video_id: row.youtube_video_id || "",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function parseIdList(rawArray) {
  if (!Array.isArray(rawArray)) return [];

  return [
    ...new Set(
      rawArray
        .map((x) => String(x || "").trim())
        .filter(Boolean)
    )
  ];
}

async function getDonationByUidOrId(
  db,
  streamerUsername,
  uidOrId
) {
  return await db.prepare(`
    SELECT * FROM donations
    WHERE streamer_username = ?
      AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
    LIMIT 1
  `).bind(
    streamerUsername,
    uidOrId,
    uidOrId
  ).first();
}
