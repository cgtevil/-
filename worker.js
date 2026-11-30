var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var DEFAULT_USER = "cgt_evil";
var DEFAULT_PASS = "cgt_evil01";
var DEFAULT_SECRET = "cgtevil-worker-secret-2026";
var TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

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
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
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
    const normalizedSig = sigB64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - sigB64.length % 4) % 4);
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
    if (!payload || payload.sub !== expectedSub || Number(payload.exp) <= Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return payload;
  } catch (e) {
    return null;
  }
}
__name(verifyToken, "verifyToken");

async function getVerifiedStreamerPayload(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const secret = env.JWT_SECRET || DEFAULT_SECRET;
  const expectedUser = String(env.STREAMER_USER || DEFAULT_USER).trim();
  return await verifyToken(token, secret, expectedUser);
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
}
__name(ensureSchema, "ensureSchema");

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
__name(normalizeAudioSettings, "normalizeAudioSettings");

async function getAudioSettingsForStreamer(db, streamerUsername) {
  const row = await db.prepare(
    `SELECT muted, volume FROM widget_audio_settings WHERE streamer_username = ? LIMIT 1`
  ).bind(streamerUsername).first();
  if (!row) {
    return { muted: false, volume: 100 };
  }
  return {
    muted: Number(row.muted) === 1,
    volume: Math.max(0, Math.min(100, Number(row.volume) ?? 100))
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
  `).bind(
    streamerUsername,
    normalized.muted ? 1 : 0,
    normalized.volume,
    nowIso
  ).run();
  return normalized;
}
__name(saveAudioSettingsForStreamer, "saveAudioSettingsForStreamer");

function mapDonationRow(row, fallbackUser = DEFAULT_USER, audioSettings = null) {
  const isTest = Number(row.is_test) === 1;
  const resolvedAudio = audioSettings ? normalizeAudioSettings(audioSettings) : null;
  return {
    id: row.id,
    alert_uid: row.alert_uid,
    streamer_username: row.streamer_username || fallbackUser,
    device_id: row.device_id || "",
    donor_name: row.donor_name || "\u062F\u0627\u0639\u0645",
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

var worker_default = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const expectedUser = String(env.STREAMER_USER || DEFAULT_USER).trim();

    try {
      if (path === "/api/auth/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const expectedPass = String(env.STREAMER_PASS || DEFAULT_PASS);
        if (username !== expectedUser || password !== expectedPass) {
          return jsonResponse(
            { ok: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0631\u0645\u0632 \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D" },
            401
          );
        }
        const nowSec = Math.floor(Date.now() / 1e3);
        const expSec = nowSec + TOKEN_TTL_SECONDS;
        const secret = env.JWT_SECRET || DEFAULT_SECRET;
        const token = await signToken(
          {
            sub: expectedUser,
            role: "streamer",
            iat: nowSec,
            exp: expSec
          },
          secret
        );
        return jsonResponse({
          ok: true,
          token,
          username: expectedUser,
          expires_at: expSec * 1000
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
          expires_at: Number(payload.exp) * 1000
        });
      }

      if (path === "/api/health" && method === "GET") {
        return jsonResponse({
          ok: true,
          service: "cgtevil-donations-api",
          user: expectedUser,
          hasDb: Boolean(env.DB),
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      }

      if (!env.DB) {
        return jsonResponse(
          { ok: false, error: "\u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A D1 (Binding: DB) \u063A\u064A\u0631 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0627\u0644\u0640 Worker" },
          500
        );
      }

      await ensureSchema(env.DB);

      if (path === "/api/widget/audio" && method === "GET") {
        const requestedStreamer = String(url.searchParams.get("streamer") || expectedUser).trim() || expectedUser;
        const audio = await getAudioSettingsForStreamer(env.DB, requestedStreamer);
        return jsonResponse({
          ok: true,
          streamer_username: requestedStreamer,
          audio,
          audio_settings: {
            muted: audio.muted,
            volume: audio.volume / 100
          }
        });
      }

      if (path === "/api/widget/audio" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const targetStreamer = String(body.streamer_username || expectedUser).trim() || expectedUser;
        const saved = await saveAudioSettingsForStreamer(env.DB, targetStreamer, body.audio || body.audio_settings || body);
        return jsonResponse({
          ok: true,
          streamer_username: targetStreamer,
          audio: saved,
          audio_settings: {
            muted: saved.muted,
            volume: saved.volume / 100
          }
        });
      }

      if (path === "/api/alerts/test" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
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

        const donorName = String(body.donor_name || "\u062F\u0627\u0639\u0645 \u062A\u062C\u0631\u064A\u0628\u064A").trim().slice(0, 40) || "\u062F\u0627\u0639\u0645 \u062A\u062C\u0631\u064A\u0628\u064A";
        const parsedAmt = Number(body.amount);
        const amount = Number.isFinite(parsedAmt) && parsedAmt > 0 ? Math.min(999999, Math.round(parsedAmt)) : 25;
        const message = String(body.message || "\u0627\u062E\u062A\u0628\u0627\u0631 \u062A\u0646\u0628\u064A\u0647 \u062F\u0639\u0645 \u0645\u0628\u0627\u0634\u0631!").trim().slice(0, 140);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const alertUid = String(
          body.alert_uid || body.id || `test_alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        ).trim().slice(0, 100);
        const videoUrl = String(body.video_url || "").trim().slice(0, 300);
        const youtubeVideoId = String(body.youtube_video_id || "").trim().slice(0, 30);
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

        const created = await env.DB.prepare(
          `SELECT * FROM donations WHERE alert_uid = ? LIMIT 1`
        ).bind(alertUid).first();

        return jsonResponse({
          ok: true,
          item: created ? mapDonationRow(created, targetStreamer, audio) : null,
          audio,
          audio_settings: {
            muted: audio.muted,
            volume: audio.volume / 100
          }
        }, 201);
      }

      if (path === "/api/donations" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const donorName = String(body.donor_name || "").trim().slice(0, 40);
        const amount = Number(body.amount);
        const network = body.network === "almadar" ? "almadar" : "libyana";
        const maxAmount = network === "almadar" ? 20 : 50;
        if (!donorName) {
          return jsonResponse({ ok: false, error: "\u0627\u0633\u0645 \u0627\u0644\u062F\u0627\u0639\u0645 \u0645\u0637\u0644\u0648\u0628" }, 400);
        }
        if (!Number.isInteger(amount) || amount < 3 || amount > maxAmount) {
          return jsonResponse(
            { ok: false, error: `\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 3 \u0648 ${maxAmount} \u062F.\u0644` },
            400
          );
        }
        const alertUid = String(
          body.alert_uid || body.id || `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        ).trim().slice(0, 100);
        const message = String(body.message || "\u062F\u0639\u0645 \u0645\u0628\u0627\u0634\u0631 \u0644\u0644\u0628\u062B!").trim().slice(0, 140);
        const trackingCode = String(body.tracking_code || "").trim().slice(0, 20);
        const senderLastDigits = String(body.sender_last_digits || "").replace(/\D/g, "").slice(0, 4);
        const copiedCode = body.copied_code ? 1 : 0;
        const elapsedSeconds = Math.max(0, Math.min(3600, Math.round(Number(body.elapsed_seconds) || 0)));
        const deviceId = String(body.device_id || "").trim().slice(0, 80);
        const videoUrl = String(body.video_url || "").trim().slice(0, 300);
        const youtubeVideoId = String(body.youtube_video_id || "").trim().slice(0, 30);
        const createdAt = body.created_at ? String(body.created_at).slice(0, 40) : (/* @__PURE__ */ new Date()).toISOString();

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

        const created = await env.DB.prepare(
          `SELECT * FROM donations WHERE alert_uid = ? LIMIT 1`
        ).bind(alertUid).first();
        return jsonResponse(
          { ok: true, item: created ? mapDonationRow(created, expectedUser) : null },
          201
        );
      }

      if (path === "/api/donations" && method === "GET") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
        }
        const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
        const allowedStatuses = /* @__PURE__ */ new Set(["pending", "approved", "rejected"]);
        const rows = allowedStatuses.has(statusFilter)
          ? await env.DB.prepare(
              `SELECT * FROM donations WHERE streamer_username = ? AND COALESCE(is_test, 0) = 0 AND review_status = ? ORDER BY id DESC LIMIT 200`
            ).bind(expectedUser, statusFilter).all()
          : await env.DB.prepare(
              `SELECT * FROM donations WHERE streamer_username = ? AND COALESCE(is_test, 0) = 0 ORDER BY id DESC LIMIT 200`
            ).bind(expectedUser).all();
        const items = (rows.results || []).map((r) => mapDonationRow(r, expectedUser));
        return jsonResponse({ ok: true, items });
      }

      const reviewMatch = path.match(/^\/api\/donations\/([^/]+)\/(approve|reject)$/);
      if (reviewMatch && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
        }
        const uid = decodeURIComponent(reviewMatch[1]);
        const nextStatus = reviewMatch[2] === "reject" ? "rejected" : "approved";
        const nextNotified = nextStatus === "approved" ? 0 : 1;
        const reviewedAt = (/* @__PURE__ */ new Date()).toISOString();
        await env.DB.prepare(`
          UPDATE donations
          SET review_status = ?, alert_notified = ?, reviewed_at = ?
          WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)
        `).bind(nextStatus, nextNotified, reviewedAt, expectedUser, uid, uid).run();
        const updated = await env.DB.prepare(`
          SELECT * FROM donations WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?) LIMIT 1
        `).bind(expectedUser, uid, uid).first();
        if (!updated) {
          return jsonResponse({ ok: false, error: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" }, 404);
        }
        return jsonResponse({ ok: true, item: mapDonationRow(updated, expectedUser) });
      }

      if (path === "/api/donations/clear" && method === "POST") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const action = String(body.action || "").trim().toLowerCase();
        const uids = parseIdList(body.alert_uids);
        if (uids.length > 0) {
          const placeholders = uids.map(() => "?").join(",");
          await env.DB.prepare(
            `DELETE FROM donations WHERE streamer_username = ? AND (alert_uid IN (${placeholders}) OR CAST(id AS TEXT) IN (${placeholders}))`
          ).bind(expectedUser, ...uids, ...uids).run();
        } else if (action === "clear_approved") {
          await env.DB.prepare(`DELETE FROM donations WHERE streamer_username = ? AND review_status = 'approved'`).bind(expectedUser).run();
        } else if (action === "clear_pending") {
          await env.DB.prepare(`DELETE FROM donations WHERE streamer_username = ? AND review_status = 'pending'`).bind(expectedUser).run();
        } else {
          await env.DB.prepare(`DELETE FROM donations WHERE streamer_username = ?`).bind(expectedUser).run();
        }
        return jsonResponse({ ok: true });
      }

      const singleDeleteMatch = path.match(/^\/api\/donations\/([^/]+)$/);
      if (singleDeleteMatch && method === "DELETE") {
        if (!await isAuthorizedStreamer(request, env)) {
          return jsonResponse({ ok: false, error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u0648\u0635\u0648\u0644" }, 401);
        }
        const uid = decodeURIComponent(singleDeleteMatch[1]);
        await env.DB.prepare(
          `DELETE FROM donations WHERE streamer_username = ? AND (alert_uid = ? OR CAST(id AS TEXT) = ?)`
        ).bind(expectedUser, uid, uid).run();
        return jsonResponse({ ok: true });
      }

      if (path === "/api/alerts/pending-dispatch" && method === "GET") {
        const audio = await getAudioSettingsForStreamer(env.DB, expectedUser);
        const rows = await env.DB.prepare(`
          SELECT * FROM donations
          WHERE streamer_username = ? AND review_status = 'approved' AND COALESCE(alert_notified, 0) = 0
          ORDER BY id ASC LIMIT 10
        `).bind(expectedUser).all();
        const items = (rows.results || []).map((r) => mapDonationRow(r, expectedUser, audio));
        return jsonResponse({
          ok: true,
          items,
          audio,
          audio_settings: {
            muted: audio.muted,
            volume: audio.volume / 100
          }
        });
      }

      if (path === "/api/alerts/ack" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const cleanIds = parseIdList([
          ...Array.isArray(body.ids) ? body.ids : [],
          ...Array.isArray(body.alert_uids) ? body.alert_uids : []
        ]);
        if (cleanIds.length > 0) {
          const placeholders = cleanIds.map(() => "?").join(",");
          await env.DB.prepare(
            `UPDATE donations SET alert_notified = 1 WHERE streamer_username = ? AND (CAST(id AS TEXT) IN (${placeholders}) OR alert_uid IN (${placeholders}))`
          ).bind(expectedUser, ...cleanIds, ...cleanIds).run();
          await env.DB.prepare(
            `DELETE FROM donations WHERE streamer_username = ? AND COALESCE(is_test, 0) = 1 AND alert_notified = 1`
          ).bind(expectedUser).run();
        }
        return jsonResponse({ ok: true });
      }

      if (path === "/api/public/top-supporters" && method === "GET") {
        const rows = await env.DB.prepare(`
          SELECT id, alert_uid, streamer_username, donor_name, amount, message, network, review_status, created_at
          FROM donations
          WHERE streamer_username = ? AND review_status = 'approved' AND COALESCE(is_test, 0) = 0
          ORDER BY amount DESC, id DESC LIMIT 100
        `).bind(expectedUser).all();
        const items = (rows.results || []).map((row) => ({
          id: row.id,
          alert_uid: row.alert_uid,
          streamer_username: row.streamer_username || expectedUser,
          donor_name: row.donor_name || "\u062F\u0627\u0639\u0645",
          amount: Number(row.amount) || 0,
          message: row.message || "",
          network: row.network === "almadar" ? "almadar" : "libyana",
          review_status: "approved",
          created_at: row.created_at
        }));
        return jsonResponse({ ok: true, items });
      }

      return jsonResponse({ ok: false, error: "\u0627\u0644\u0645\u0633\u0627\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" }, 404);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err && err.message ? err.message : "\u062E\u0637\u0623 \u062F\u0627\u062E\u0644\u064A \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645" },
        500
      );
    }
  }
};

export {
  worker_default as default
};
