const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PASS_SHA256 = (
  process.env.VISIONBOARD_PASS_SHA256 ||
  "8e704a78f4e44e67746d847e1ed73dcf64c6cdb73567552fea927ac74f75afad"
).toLowerCase();

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const KV_KEY = "mavescom:visionboard";
const RASTER_DATA_URI_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const LOCAL_ASSET_RE = /^\/static\/[A-Za-z0-9._/\-]+$/;

function safeImgSrc(src) {
  if (typeof src !== "string") return "";
  const s = src.trim();
  if (s.length > 1_500_000) return "";
  if (RASTER_DATA_URI_RE.test(s)) return s;
  if (LOCAL_ASSET_RE.test(s) && !s.includes("..")) return s;
  return "";
}

function sanitizePayload(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.cards)) {
    return null;
  }

  const layout = payload.layout === "grid" ? "grid" : "free";
  const parsedNextId = Number.parseInt(payload.nextId, 10);
  const nextId = Number.isFinite(parsedNextId)
    ? Math.max(1, Math.min(100000, parsedNextId))
    : 1;

  const num = (val, def, lo, hi) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  };

  const cleanCards = [];
  const validIds = new Set();

  for (const raw of payload.cards.slice(0, 60)) {
    if (!raw || typeof raw !== "object") continue;
    const cid = Number.parseInt(raw.id, 10);
    if (!Number.isFinite(cid) || cid < 1 || cid > 100000) continue;

    const kind = ["note", "goals", "quote", "image"].includes(raw.kind) ? raw.kind : "note";
    const tone = ["dark", "ember", "bone"].includes(raw.tone) ? raw.tone : "dark";
    const rawSpan = Number.parseInt(raw.span, 10);
    const span = [4, 6, 8, 12].includes(rawSpan) ? rawSpan : 4;

    const card = {
      id: cid,
      kind,
      label: String(raw.label || "PIN").slice(0, 80),
      tone,
      span,
      x: num(raw.x, 24, 0, 2400),
      y: num(raw.y, 28, 0, 4000),
      w: num(raw.w, 320, 180, 1400),
      h: num(raw.h, 190, 100, 1200),
      z: num(raw.z, 1, 1, 10000),
    };

    if (raw.title != null) card.title = String(raw.title).slice(0, 240);
    if (raw.body != null) card.body = String(raw.body).slice(0, 600);

    if (kind === "goals") {
      const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : [];
      card.tasks = rawTasks
        .slice(0, 30)
        .filter((t) => t && typeof t === "object")
        .map((t) => ({
          text: String(t.text || "NEW TARGET").slice(0, 200),
          done: Boolean(t.done),
        }));
    } else if (kind === "image") {
      card.src = safeImgSrc(raw.src || "");
    }

    cleanCards.push(card);
    validIds.add(cid);
  }

  if (cleanCards.length === 0) return null;

  const cleanThreads = [];
  const rawThreads = Array.isArray(payload.threads) ? payload.threads : [];
  for (const rawT of rawThreads.slice(0, 120)) {
    if (!rawT || typeof rawT !== "object") continue;
    const srcId = Number.parseInt(rawT.from, 10);
    const dstId = Number.parseInt(rawT.to, 10);
    if (
      !Number.isFinite(srcId) ||
      !Number.isFinite(dstId) ||
      srcId === dstId ||
      !validIds.has(srcId) ||
      !validIds.has(dstId)
    ) {
      continue;
    }
    const color = rawT.color === "bone" ? "bone" : "ember";
    cleanThreads.push({
      id: String(rawT.id || `t_${srcId}_${dstId}`).slice(0, 64),
      from: srcId,
      to: dstId,
      color,
    });
  }

  return {
    layout,
    nextId,
    cards: cleanCards,
    threads: cleanThreads,
  };
}

function verifyUnlockHeader(req) {
  const raw = String(req.headers["x-vb-unlock"] || "").trim().toLowerCase();
  if (!raw || raw.length > 128) return false;
  const digest = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  const a = Buffer.from(digest, "utf8");
  const b = Buffer.from(PASS_SHA256, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isSameSiteRequest(req) {
  const candidates = new Set();
  for (const h of [req.headers["x-forwarded-host"], req.headers.host]) {
    if (!h) continue;
    for (const part of String(h).split(",")) {
      const cleaned = part.trim().split(":")[0].toLowerCase();
      if (cleaned) candidates.add(cleaned);
    }
  }
  if (candidates.size === 0) return false;
  for (const hdr of ["origin", "referer"]) {
    const val = String(req.headers[hdr] || "").trim();
    if (!val) continue;
    try {
      const parsed = new URL(val);
      if (!["http:", "https:"].includes(parsed.protocol)) return false;
      if (!candidates.has(parsed.hostname.toLowerCase())) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function getKvConfig() {
  let url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  let token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  if (!url || !token) {
    for (const [k, v] of Object.entries(process.env)) {
      if (!v) continue;
      if (!url && (k.endsWith("_KV_REST_API_URL") || k.endsWith("_UPSTASH_REDIS_REST_URL"))) url = v;
      if (!token && (k.endsWith("_KV_REST_API_TOKEN") || k.endsWith("_UPSTASH_REDIS_REST_TOKEN"))) token = v;
    }
  }
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

function getGithubConfig() {
  const token = process.env.GITHUB_TOKEN || "";
  if (!token) return null;
  const owner = process.env.VERCEL_GIT_REPO_OWNER || "madhusatyakumarkatta";
  const slug = process.env.VERCEL_GIT_REPO_SLUG || "mavescom";
  const repo = process.env.GITHUB_REPO || `${owner}/${slug}`;
  const branch = process.env.GITHUB_BRANCH || process.env.VERCEL_GIT_COMMIT_REF || "main";
  return { token, repo, branch };
}

async function kvGet(kv) {
  const res = await fetch(`${kv.url}/get/${encodeURIComponent(KV_KEY)}`, {
    headers: { Authorization: `Bearer ${kv.token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`KV GET ${res.status}`);
  const data = await res.json();
  if (!data || data.result == null) return null;
  return typeof data.result === "string" ? JSON.parse(data.result) : data.result;
}

async function kvSet(kv, payload) {
  const res = await fetch(kv.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kv.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", KV_KEY, JSON.stringify(payload)]),
  });
  if (!res.ok) throw new Error(`KV SET ${res.status}`);
}

async function githubGet(gh) {
  const url = `https://api.github.com/repos/${gh.repo}/contents/visionboard.json?ref=${encodeURIComponent(gh.branch)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${gh.token}`,
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      "User-Agent": "mavescom-visionboard",
    },
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub GET ${res.status}`);
  const file = await res.json();
  if (!file || typeof file.content !== "string") return null;
  const decoded = Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf-8");
  return JSON.parse(decoded);
}

async function githubPut(gh, payload) {
  const url = `https://api.github.com/repos/${gh.repo}/contents/visionboard.json`;
  const headers = {
    Authorization: `Bearer ${gh.token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "mavescom-visionboard",
  };

  let sha = undefined;
  const headRes = await fetch(`${url}?ref=${encodeURIComponent(gh.branch)}`, { headers });
  if (headRes.ok) {
    const existing = await headRes.json();
    if (existing && existing.sha) sha = existing.sha;
  }

  const putRes = await fetch(url, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: "chore: update visionboard.json",
      content: Buffer.from(JSON.stringify(payload, null, 2), "utf-8").toString("base64"),
      branch: gh.branch,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!putRes.ok) {
    const detail = await putRes.text().catch(() => "");
    throw new Error(`GitHub PUT ${putRes.status}: ${detail.slice(0, 180)}`);
  }
}

function readBundledSnapshot() {
  try {
    return require("../visionboard.json");
  } catch {}
  const filePath = path.join(process.cwd(), "visionboard.json");
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

async function readRawBody(req) {
  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body, "utf8") > MAX_BODY_BYTES) {
      const err = new Error("Payload too large");
      err.statusCode = 413;
      throw err;
    }
    return JSON.parse(req.body);
  }
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error("Payload too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const kv = getKvConfig();
  const gh = getGithubConfig();
  res.setHeader("X-VB-Backend", kv ? (gh ? "kv+github" : "kv") : (gh ? "github" : "none"));

  if (req.method === "GET") {
    try {
      let data = null;
      if (kv) data = await kvGet(kv);
      if (!data && gh) data = await githubGet(gh);
      if (!data) data = readBundledSnapshot();
      const sanitized = sanitizePayload(data);
      if (!sanitized) {
        return res.status(404).json({ error: "Visionboard data unavailable." });
      }
      return res.status(200).json(sanitized);
    } catch {
      const fallback = sanitizePayload(readBundledSnapshot());
      if (fallback) return res.status(200).json(fallback);
      return res.status(500).json({ error: "Failed to read visionboard." });
    }
  }

  if (req.method === "POST") {
    if (!isSameSiteRequest(req) || !verifyUnlockHeader(req)) {
      return res.status(403).json({ error: "Locked: secret unlock required." });
    }

    if (!kv && !gh) {
      return res.status(503).json({
        error: "Storage not configured. Add KV_REST_API_URL + KV_REST_API_TOKEN or GITHUB_TOKEN in Vercel env vars.",
      });
    }

    let rawPayload;
    try {
      rawPayload = await readRawBody(req);
    } catch (err) {
      return res.status(err.statusCode || 400).json({ error: err.message || "Invalid JSON body." });
    }

    const sanitized = sanitizePayload(rawPayload);
    if (!sanitized) {
      return res.status(400).json({ error: "Invalid visionboard payload." });
    }

    try {
      if (kv) await kvSet(kv, sanitized);
      if (gh) await githubPut(gh, sanitized);
      return res.status(200).json({
        status: "saved",
        backend: kv ? (gh ? "kv+github" : "kv") : "github",
      });
    } catch (err) {
      return res.status(502).json({ error: "Persistence failed: " + String(err.message || err) });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: "Method not allowed." });
};
