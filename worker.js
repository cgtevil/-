var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

var DEFAULT_USER = "cgt_evil";
var DEFAULT_PASS = "cgt_evil01";
var DEFAULT_SECRET = "cgtevil-worker-secret-2026";

// ضع هنا رابط المقطع الجديد الذي تريد عرضه بدلاً من المقطع الافتراضي القديم
var NEW_DEFAULT_VIDEO_URL = "https://raw.githubusercontent.com/cgtevil/-/main/new_video.mp4";
var DEFAULT_VIDEO_URL = NEW_DEFAULT_VIDEO_URL;

var TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

var CORS_HEADERS = {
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
__name(jsonResponse, "jsonResponse");

function toBase64Url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
__name(toBase64Url, "toBase64Url");

function fromBase64UrlToJson(b64Url) {
  const normalized = b64Url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(atob(padded));
}
__name(fromBase64UrlToJson, "fromBase64UrlToJson");

async function signToken(payloadObj, secret) {
  const headerB64 = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = toBase64Url(JSON.stringify(payloadObj));
  const data = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
  return `${data}.${sigB64}`;
}
__name(signToken, "signToken");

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
    const normalizedSig = sigB64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (sigB64.length % 4)) % 4);
    const sigBinary = atob(normalizedSig);
    const sigBytes = new Uint8Array(sigBinary.length);
    for (let i = 0; i < sigBinary.length; i++) {
      sigBytes[i] = sigBinary.charCodeAt(i);
    }
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(data));
    if (!valid) return null;
    const payload = fromBase64UrlToJson(payloadB64);
    if (!payload || payload.sub !== expectedSub || Number(payload.exp) <= Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
__name(verifyToken, "verifyToken");

function getAuthSecret(env) {
  return (env && env.JWT_SECRET) ? String(env.JWT_SECRET) : DEFAULT_SECRET;
}
__name(getAuthSecret, "getAuthSecret");

function getStreamerPassword(env) {
  return (env && env.STREAMER_PASS) ? String(env.STREAMER_PASS) : DEFAULT_PASS;
}
__name(getStreamerPassword, "getStreamerPassword");

async function getVerifiedStreamerPayload(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  return await verifyToken(token, getAuthSecret(env), DEFAULT_USER);
}
__name(getVerifiedStreamerPayload, "getVerifiedStreamerPayload");

async function isAuthorizedStreamer(request, env) {
  const payload = await getVerifiedStreamerPayload(request, env);
  return Boolean(payload);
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
  if (!existing.has("reviewed_at")) {
    await db.prepare("ALTER TABLE donations ADD COLUMN reviewed_at TEXT DEFAULT ''").run();
  }
  if (!existing.has("is_test")) {
    await db.prepare("ALTER TABLE donations ADD COLUMN is_test INTEGER DEFAULT 0").run();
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
      video_url TEXT DEFAULT '',
      youtube_video_id TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();

  const tierCols = await db.prepare("PRAGMA table_info(tiers)").all();
  const existingTierCols = new Set((tierCols.results || []).map((c) => c.name));
  if (!existingTierCols.has("video_url")) {
    await db.prepare("ALTER TABLE tiers ADD COLUMN video_url TEXT DEFAULT ''").run();
  }
  if (!existingTierCols.has("youtube_video_id")) {
    await db.prepare("ALTER TABLE tiers ADD COLUMN youtube_video_id TEXT DEFAULT ''").run();
  }
}
__name(ensureSchema, "ensureSchema");

function normalizeAudioSettings(raw) {
  if (!raw || typeof raw !== "object") {
    return { muted: false, volume: 100 };
  }
  const muted = typeof raw.muted === "boolean" ? raw.muted : Number(raw.muted) === 1;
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
__name(normalizeAudioSettings, "normalizeAudioSettings");

function formatAudioPayload(audio) {
  return {
    audio,
    audio_settings: {
      muted: audio.muted,
      volume: audio.volume / 100
    }
  };
}
__name(formatAudioPayload, "formatAudioPayload");

async function getAudioSettingsForStreamer(db, streamerUsername) {
  const row = await db.prepare(
    "SELECT muted, volume FROM widget_audio_settings WHERE streamer_username = ? LIMIT 1"
  ).bind(streamerUsername).first();
  if (!row) {
    return { muted: false, volume: 100 };
  }
  return {
    muted: Number(row.muted) === 1,
    volume: Math.max(0, Math.min(100, Number(row.volume ?? 100)))
  };
}
__name(getAudioSettingsForStreamer, "getAudioSettingsForStreamer");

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
__name(saveAudioSettingsForStreamer, "saveAudioSettingsForStreamer");

function mapTierRow(row, fallbackUser = DEFAULT_USER) {
  return {
    id: row.id,
    tier_key: row.tier_key,
    streamer_username: row.streamer_username || fallbackUser,
    name: row.name || "طبقة جديدة",
    min_amount: Number(row.min_amount) || 0,
    max_amount: Number(row.max_amount) || 0,
    video_url: row.video_url || NEW_DEFAULT_VIDEO_URL,
    youtube_video_id: row.youtube_video_id || "",
    sort_order: Number(row.sort_order) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}
__name(mapTierRow, "mapTierRow");

async function getTiersForStreamer(db, streamerUsername) {
  const rows = await db.prepare(`
    SELECT * FROM tiers
    WHERE streamer_username = ?
    ORDER BY min_amount DESC, sort_order ASC, id ASC
  `).bind(streamerUsername).all();
  return (rows.results || []).map((r) => mapTierRow(r, streamerUsername));
}
__name(getTiersForStreamer, "getTiersForStreamer");

async function resolveTierMediaForAmount(db, streamerUsername, amount, explicitVideoUrl = "", explicitYtId = "") {
  const cleanExplicitVideo = String(explicitVideoUrl || "").trim();
  const cleanExplicitYt = String(explicitYtId || "").trim();

  // إذا تم إرسال مقطع جديد صريح في الطلب، نعتمده مباشرة
  if (cleanExplicitYt || cleanExplicitVideo) {
    return {
      matched: true,
      tier_key: "custom_media",
      layer_name: "مقطع جديد مخصص",
      video_url: cleanExplicitVideo || NEW_DEFAULT_VIDEO_URL,
      youtube_video_id: cleanExplicitYt
    };
  }

  const numericAmt = Number(amount) || 0;
  const tiers = await getTiersForStreamer(db, streamerUsername);
  const matched = tiers.find((t) => {
    const minVal = Number(t.min_amount) || 0;
    const maxVal = Number(t.max_amount) > 0 ? Number(t.max_amount) : Infinity;
    return numericAmt >= minVal && numericAmt <= maxVal;
  });

  if (matched) {
    const tierYt = String(matched.youtube_video_id || "").trim();
    const tierVideo = String(matched.video_url || "").trim();
    return {
      matched: true,
      tier_key: matched.tier_key,
      layer_name: matched.name,
      video_url: tierYt ? "" : (tierVideo || NEW_DEFAULT_VIDEO_URL),
      youtube_video_id: tierYt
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
__name(resolveTierMediaForAmount, "resolveTierMediaForAmount");

function mapDonationRow(row, fallbackUser = DEFAULT_USER, audioSettings = null) {
  const isTest = Number(row.is_test) === 1;
  const resolvedAudio = audioSettings ? normalizeAudioSettings(audioSettings) : null;
  const ytId = String(row.youtube_video_id || "").trim();
  const resolvedVideoUrl = ytId ? "" : (String(row.video_url || "").trim() || NEW_DEFAULT_VIDEO_URL);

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
    video_url: resolvedVideoUrl,
    youtube_video_id: ytId,
    review_status: row.review_status || "pending",
    alert_notified: Number(row.alert_notified) || 0,
    is_manual_test: isTest,
    ...(resolvedAudio ? {
      audio_settings: {
        muted: resolvedAudio.muted,
        volume: resolvedAudio.volume / 100
      },
      muted: resolvedAudio.muted,
      volume: resolvedAudio.volume / 100
    } : {}),
    created_at: row.created_at,
    reviewed_at: row.reviewed_at || ""
  };
}
__name(mapDonationRow, "mapDonationRow");

function parseIdList(rawArray) {
  if (!Array.isArray(rawArray)) return [];
  return [...new Set(rawArray.map((x) => String(x || "").trim()).filter(Boolean))];
}
__name(parseIdList, "parseIdList");

async function getDonationByUidOrId(db, streamerUsername, uidOrId) {
  return await db.prepare(`
    SELECT * FROM donations
    WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
    LIMIT 1
  `).bind(streamerUsername, uidOrId, uidOrId).first();
}
__name(getDonationByUidOrId, "getDonationByUidOrId");

var worker_default = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const expectedUser = DEFAULT_USER;

    try {
      if (path === "/api/auth/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const expectedPass = getStreamerPassword(env);

        if (username !== expectedUser || password !== expectedPass) {
          return jsonResponse(
            { ok: false, error: "اسم المستخدم أو رمز الدخول غير صحيح" },
            401
          );
        }

        const nowSec = Math.floor(Date.now() / 1e3);
        const expSec = nowSec + TOKEN_TTL_SECONDS;
        const token = await signToken(
          { sub: expectedUser, role: "streamer", iat: nowSec, exp: expSec },
          getAuthSecret(env)
        );

        return jsonResponse({
          ok: true,
          token,
          username: expectedUser,
          expires_at: expSec * 1e3
        });
      }

      if (path === "/api/auth/verify" && method === "GET") {
        const payload = await getVerifiedStreamerPayload(request, env);
        if (!payload) {
          return jsonResponse({ ok: false, authenticated: false }, 401);
        }
        return jsonResponse({
          ok: true,
          authenticated: true,
          username: payload.sub,
          expires_at: Number(payload.exp) * 1e3
        });
      }

      if (path === "/api/health" && method === "GET") {
        return jsonResponse({
          ok: true,
          service: "cgtevil-donations-api",
          user: expectedUser,
          default_video_url: NEW_DEFAULT_VIDEO_URL,
          hasDb: Boolean(env.DB),
          timestamp: new Date().toISOString()
        });
      }

      if (!env.DB) {
        return jsonResponse(
          { ok: false, error: "قاعدة البيانات D1 (Binding: DB) غير مرتبطة بالـ Worker" },
          500
        );
      }

      await ensureSchema(env.DB);

      // --- Tiers ---
      if (path === "/api/tiers" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const items = await getTiersForStreamer(env.DB, requestedStreamer);
        return jsonResponse({ ok: true, items, tiers: items });
      }

      if (path === "/api/tiers" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || expectedUser).trim() || expectedUser;
        const nowIso = new Date().toISOString();

        if (Array.isArray(body.tiers)) {
          await env.DB.prepare("DELETE FROM tiers WHERE streamer_username = ?").bind(targetStreamer).run();
          for (let i = 0; i < body.tiers.length; i++) {
            const t = body.tiers[i] || {};
            const name2 = String(t.name || `طبقة جديدة ${i + 1}`).trim().slice(0, 60);
            const minAmount2 = Math.max(0, Math.round(Number(t.min_amount ?? t.min ?? 0) || 0));
            const maxAmount2 = Math.max(minAmount2, Math.round(Number(t.max_amount ?? t.max ?? minAmount2) || minAmount2));
            const youtubeVideoId2 = String(t.youtube_video_id ?? t.youtubeVideoId ?? "").trim().slice(0, 30);
            const videoUrl2 = youtubeVideoId2
              ? ""
              : (String(t.video_url ?? t.videoUrl ?? "").trim().slice(0, 300) || NEW_DEFAULT_VIDEO_URL);
            const sortOrder2 = Number.isFinite(Number(t.sort_order)) ? Math.round(Number(t.sort_order)) : i;
            const tierKey2 = String(
              t.tier_key || t.id || `tier_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`
            ).trim().slice(0, 100);

            await env.DB.prepare(`
              INSERT INTO tiers (
                tier_key, streamer_username, name, min_amount, max_amount,
                video_url, youtube_video_id, sort_order, created_at, updated_at
              )
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(
              tierKey2,
              targetStreamer,
              name2,
              minAmount2,
              maxAmount2,
              videoUrl2,
              youtubeVideoId2,
              sortOrder2,
              nowIso,
              nowIso
            ).run();
          }
          const items = await getTiersForStreamer(env.DB, targetStreamer);
          return jsonResponse({ ok: true, items, tiers: items }, 201);
        }

        const name = String(body.name || "").trim().slice(0, 60);
        const minAmount = Number(body.min_amount ?? body.min);
        const maxAmount = Number(body.max_amount ?? body.max);
        if (!name) {
          return jsonResponse({ ok: false, error: "اسم الطبقة مطلوب" }, 400);
        }
        if (!Number.isFinite(minAmount) || !Number.isFinite(maxAmount) || minAmount < 0 || maxAmount < minAmount) {
          return jsonResponse({ ok: false, error: "نطاق المبالغ غير صحيح" }, 400);
        }
        const youtubeVideoId = String(body.youtube_video_id ?? body.youtubeVideoId ?? "").trim().slice(0, 30);
        const videoUrl = youtubeVideoId
          ? ""
          : (String(body.video_url ?? body.videoUrl ?? "").trim().slice(0, 300) || NEW_DEFAULT_VIDEO_URL);
        const sortOrder = Number.isFinite(Number(body.sort_order)) ? Math.round(Number(body.sort_order)) : 0;
        const tierKey = String(
          body.tier_key || body.id || `tier_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        ).trim().slice(0, 100);

        await env.DB.prepare(`
          INSERT INTO tiers (
            tier_key, streamer_username, name, min_amount, max_amount,
            video_url, youtube_video_id, sort_order, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tier_key) DO UPDATE SET
            name = excluded.name,
            min_amount = excluded.min_amount,
            max_amount = excluded.max_amount,
            video_url = excluded.video_url,
            youtube_video_id = excluded.youtube_video_id,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at
        `).bind(
          tierKey,
          targetStreamer,
          name,
          Math.round(minAmount),
          Math.round(maxAmount),
          videoUrl,
          youtubeVideoId,
          sortOrder,
          nowIso,
          nowIso
        ).run();

        const created = await env.DB.prepare(`
          SELECT * FROM tiers WHERE streamer_username = ? AND tier_key = ? LIMIT 1
        `).bind(targetStreamer, tierKey).first();

        return jsonResponse(
          { ok: true, item: created ? mapTierRow(created, targetStreamer) : null },
          201
        );
      }

      const tierDeleteMatch = path.match(/^\/api\/tiers\/([^/]+)$/);
      if (tierDeleteMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const targetId = decodeURIComponent(tierDeleteMatch[1]);
        await env.DB.prepare(`
          DELETE FROM tiers
          WHERE streamer_username = ? AND (CAST(id AS TEXT) = ? OR tier_key = ?)
        `).bind(expectedUser, targetId, targetId).run();
        return jsonResponse({ ok: true, deleted: targetId });
      }

      // --- Audio settings ---
      if (path === "/api/widget/audio" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const audio = await getAudioSettingsForStreamer(env.DB, requestedStreamer);
        return jsonResponse({
          ok: true,
          streamer_username: requestedStreamer,
          ...formatAudioPayload(audio)
        });
      }

      if (path === "/api/widget/audio" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || expectedUser).trim() || expectedUser;
        const saved = await saveAudioSettingsForStreamer(
          env.DB,
          targetStreamer,
          body.audio || body.audio_settings || body
        );
        return jsonResponse({
          ok: true,
          streamer_username: targetStreamer,
          ...formatAudioPayload(saved)
        });
      }

      // --- Test alert ---
      if (path === "/api/alerts/test" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || expectedUser).trim() || expectedUser;
        let audio = await getAudioSettingsForStreamer(env.DB, targetStreamer);
        const incomingAudioRaw = body.audio_settings || body.audio || (
          typeof body.muted !== "undefined" || typeof body.volume !== "undefined"
            ? { muted: body.muted, volume: body.volume }
            : null
        );
        if (incomingAudioRaw) {
          audio = await saveAudioSettingsForStreamer(env.DB, targetStreamer, incomingAudioRaw);
        }

        const donorName = String(body.donor_name || "داعم تجريبي").trim().slice(0, 40) || "داعم تجريبي";
        const parsedAmt = Number(body.amount);
        const amount = Number.isFinite(parsedAmt) && parsedAmt > 0 ? Math.min(999999, Math.round(parsedAmt)) : 25;
        const message = String(body.message || "اختبار تنبيه بمقطع جديد!").trim().slice(0, 140);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const alertUid = String(
          body.alert_uid || body.id || `test_alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        ).trim().slice(0, 100);

        const resolvedMedia = await resolveTierMediaForAmount(
          env.DB,
          targetStreamer,
          amount,
          body.video_url,
          body.youtube_video_id
        );
        const youtubeVideoId = String(resolvedMedia.youtube_video_id || "").trim().slice(0, 30);
        const videoUrl = youtubeVideoId
          ? ""
          : String(resolvedMedia.video_url || NEW_DEFAULT_VIDEO_URL).trim().slice(0, 300);
        const createdAt = new Date().toISOString();

        await env.DB.prepare(`
          INSERT OR REPLACE INTO donations (
            alert_uid, streamer_username, device_id, donor_name, amount, message,
            tracking_code, sender_last_digits, copied_code, elapsed_seconds,
            network, video_url, youtube_video_id, review_status, alert_notified, is_test, created_at, reviewed_at
          ) VALUES (?, ?, '', ?, ?, ?, '', '', 0, 0, ?, ?, ?, 'approved', 0, 1, ?, ?)
        `).bind(
          alertUid,
          targetStreamer,
          donorName,
          amount,
          message,
          network,
          videoUrl,
          youtubeVideoId,
          createdAt,
          createdAt
        ).run();

        const created = await getDonationByUidOrId(env.DB, targetStreamer, alertUid);
        const mapped = created ? mapDonationRow(created, targetStreamer, audio) : null;
        if (mapped) {
          mapped.layer_name = resolvedMedia.layer_name;
          mapped.tier_key = resolvedMedia.tier_key;
        }
        return jsonResponse(
          {
            ok: true,
            item: mapped,
            ...formatAudioPayload(audio)
          },
          201
        );
      }

      // --- Pending dispatch for OBS/Widget ---
      if (path === "/api/alerts/pending-dispatch" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const audio = await getAudioSettingsForStreamer(env.DB, requestedStreamer);
        const rows = await env.DB.prepare(`
          SELECT * FROM donations
          WHERE streamer_username = ?
            AND review_status = 'approved'
            AND COALESCE(alert_notified, 0) = 0
          ORDER BY id ASC
          LIMIT 25
        `).bind(requestedStreamer).all();

        const items = (rows.results || []).map((r) => mapDonationRow(r, requestedStreamer, audio));
        return jsonResponse({
          ok: true,
          items,
          alert: items[0] || null,
          ...formatAudioPayload(audio)
        });
      }

      // --- Acknowledge displayed alert ---
      if (path === "/api/alerts/ack" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const keys = parseIdList([...(body.ids || []), ...(body.alert_uids || [])]);
        if (keys.length > 0) {
          const placeholders = keys.map(() => "?").join(",");
          await env.DB.prepare(`
            UPDATE donations
            SET alert_notified = 1
            WHERE streamer_username = ?
              AND (alert_uid IN (${placeholders}) OR CAST(id AS TEXT) IN (${placeholders}))
          `).bind(expectedUser, ...keys, ...keys).run();
        }
        return jsonResponse({ ok: true, acknowledged: keys });
      }

      // --- Public top supporters ---
      if (path === "/api/public/top-supporters" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const rows = await env.DB.prepare(`
          SELECT * FROM donations
          WHERE streamer_username = ?
            AND COALESCE(is_test, 0) = 0
            AND review_status = 'approved'
          ORDER BY amount DESC, id DESC
          LIMIT 100
        `).bind(requestedStreamer).all();

        const items = (rows.results || []).map((r) => mapDonationRow(r, requestedStreamer));
        return jsonResponse({ ok: true, items });
      }

      // --- Create donation ---
      if (path === "/api/donations" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const donorName = String(body.donor_name || "").trim().slice(0, 40);
        const amount = Number(body.amount);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const maxAmount = network === "almadar" ? 20 : 50;

        if (!donorName) {
          return jsonResponse({ ok: false, error: "اسم الداعم مطلوب" }, 400);
        }
        if (!Number.isInteger(amount) || amount < 3 || amount > maxAmount) {
          return jsonResponse(
            { ok: false, error: `المبلغ يجب أن يكون بين 3 و ${maxAmount} د.ل` },
            400
          );
        }

        const alertUid = String(
          body.alert_uid || body.id || `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        ).trim().slice(0, 100);
        const message = String(body.message || "دعم مباشر للبث!").trim().slice(0, 140);
        const trackingCode = String(body.tracking_code || "").trim().slice(0, 20);
        const senderLastDigits = String(body.sender_last_digits || "").replace(/\D/g, "").slice(0, 4);
        const copiedCode = body.copied_code ? 1 : 0;
        const elapsedSeconds = Math.max(0, Math.min(3600, Math.round(Number(body.elapsed_seconds) || 0)));
        const deviceId = String(body.device_id || "").trim().slice(0, 80);

        const resolvedMedia = await resolveTierMediaForAmount(
          env.DB,
          expectedUser,
          amount,
          body.video_url,
          body.youtube_video_id
        );
        const youtubeVideoId = String(resolvedMedia.youtube_video_id || "").trim().slice(0, 30);
        const videoUrl = youtubeVideoId
          ? ""
          : String(resolvedMedia.video_url || NEW_DEFAULT_VIDEO_URL).trim().slice(0, 300);
        const createdAt = body.created_at ? String(body.created_at).slice(0, 40) : new Date().toISOString();

        await env.DB.prepare(`
          INSERT OR IGNORE INTO donations (
            alert_uid, streamer_username, device_id, donor_name, amount, message,
            tracking_code, sender_last_digits, copied_code, elapsed_seconds,
            network, video_url, youtube_video_id, review_status, alert_notified, is_test, created_at, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?, '')
        `).bind(
          alertUid,
          expectedUser,
          deviceId,
          donorName,
          amount,
          message,
          trackingCode,
          senderLastDigits,
          copiedCode,
          elapsedSeconds,
          network,
          videoUrl,
          youtubeVideoId,
          createdAt
        ).run();

        const created = await getDonationByUidOrId(env.DB, expectedUser, alertUid);
        return jsonResponse(
          { ok: true, item: created ? mapDonationRow(created, expectedUser) : null },
          201
        );
      }

      // --- List donations (streamer only) ---
      if (path === "/api/donations" && method === "GET") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
        const allowedStatuses = new Set(["pending", "approved", "rejected"]);
        const rows = allowedStatuses.has(statusFilter)
          ? await env.DB.prepare(
              `SELECT * FROM donations
               WHERE streamer_username = ? AND COALESCE(is_test, 0) = 0 AND review_status = ?
               ORDER BY id DESC LIMIT 200`
            ).bind(expectedUser, statusFilter).all()
          : await env.DB.prepare(
              `SELECT * FROM donations
               WHERE streamer_username = ? AND COALESCE(is_test, 0) = 0
               ORDER BY id DESC LIMIT 200`
            ).bind(expectedUser).all();

        const items = (rows.results || []).map((r) => mapDonationRow(r, expectedUser));
        return jsonResponse({ ok: true, items });
      }

      // --- Approve / Reject donation ---
      const reviewMatch = path.match(/^\/api\/donations\/([^/]+)\/(approve|reject)$/);
      if (reviewMatch && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const uid = decodeURIComponent(reviewMatch[1]);
        const nextStatus = reviewMatch[2] === "reject" ? "rejected" : "approved";
        const nextNotified = nextStatus === "approved" ? 0 : 1;
        const reviewedAt = new Date().toISOString();
        const existing = await getDonationByUidOrId(env.DB, expectedUser, uid);

        if (!existing) {
          return jsonResponse({ ok: false, error: "الطلب غير موجود" }, 404);
        }

        const resolvedMedia = await resolveTierMediaForAmount(
          env.DB,
          expectedUser,
          existing.amount,
          existing.video_url,
          existing.youtube_video_id
        );

        await env.DB.prepare(`
          UPDATE donations
          SET review_status = ?, alert_notified = ?, reviewed_at = ?,
              video_url = ?,
              youtube_video_id = ?
          WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
        `).bind(
          nextStatus,
          nextNotified,
          reviewedAt,
          resolvedMedia.youtube_video_id ? "" : (resolvedMedia.video_url || NEW_DEFAULT_VIDEO_URL),
          resolvedMedia.youtube_video_id || "",
          expectedUser,
          uid,
          uid
        ).run();

        const updated = await getDonationByUidOrId(env.DB, expectedUser, uid);
        return jsonResponse({ ok: true, item: updated ? mapDonationRow(updated, expectedUser) : null });
      }

      // --- Clear donations ---
      if (path === "/api/donations/clear" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const action = String(body.action || "").trim().toLowerCase();
        const uids = parseIdList(body.alert_uids);

        if (uids.length > 0) {
          const placeholders = uids.map(() => "?").join(",");
          await env.DB.prepare(
            `DELETE FROM donations
             WHERE streamer_username = ? AND (alert_uid IN (${placeholders}) OR CAST(id AS TEXT) IN (${placeholders}))`
          ).bind(expectedUser, ...uids, ...uids).run();
        } else if (action === "clear_approved") {
          await env.DB.prepare(
            "DELETE FROM donations WHERE streamer_username = ? AND review_status = 'approved'"
          ).bind(expectedUser).run();
        } else {
          await env.DB.prepare(
            "DELETE FROM donations WHERE streamer_username = ?"
          ).bind(expectedUser).run();
        }

        return jsonResponse({ ok: true });
      }

      // --- Delete single donation ---
      const donationDeleteMatch = path.match(/^\/api\/donations\/([^/]+)$/);
      if (donationDeleteMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "غير مصرح لك بالوصول" }, 401);
        }
        const targetId = decodeURIComponent(donationDeleteMatch[1]);
        await env.DB.prepare(`
          DELETE FROM donations
          WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
        `).bind(expectedUser, targetId, targetId).run();
        return jsonResponse({ ok: true, deleted: targetId });
      }

      return jsonResponse({ ok: false, error: "المسار غير موجود" }, 404);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err && err.message ? err.message : "خطأ داخلي في الخادم" },
        500
      );
    }
  }
};

export { worker_default as default };
