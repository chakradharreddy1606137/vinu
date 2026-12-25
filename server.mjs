/**
 * Prasamsa Localhost + HTTPS Server & AI Bridge.
 * Serves the voice-first PWA over HTTP (4310) and HTTPS (4311 for iPhone Safari mic/PWA),
 * exposes USB iPhone diagnostics (/api/iphone), and bridges AI requests to Ollama / OmniRoute.
 */

import http from "node:http";
import https from "node:https";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const WEB_DIR = join(ROOT, "web");
const DEFAULT_DATA_DIR = join(ROOT, "data");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".cact": "application/octet-stream",
  ".gbnf": "text/plain; charset=utf-8",
};

const DEFAULT_STATE = () => ({
  notes: [],
  reminders: [],
  alarms: [],
  timers: [],
  controls: {
    torch: false,
    wifi: true,
    bluetooth: true,
    data: true,
    airplane: false,
    lowpower: false,
    volume: 65,
    brightness: 75,
  },
  history: [],
});

function loadState(stateFile) {
  try {
    const raw = JSON.parse(readFileSync(stateFile, "utf8"));
    return { ...DEFAULT_STATE(), ...raw, controls: { ...DEFAULT_STATE().controls, ...(raw.controls || {}) } };
  } catch {
    return DEFAULT_STATE();
  }
}

function saveState(stateFile, state) {
  mkdirSync(resolve(stateFile, ".."), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n", "utf8");
}

async function readJson(req, limitBytes = 256 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  });
  res.end(body);
}

async function probeEndpoint(url, timeoutMs = 1500) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ac.signal });
    return r.ok || r.status === 401;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function listHostUrls(httpPort, httpsPort) {
  const ips = [];
  for (const [iface, list] of Object.entries(networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === "IPv4" && !item.internal && !item.address.startsWith("169.254.") && !/vEthernet/i.test(iface)) {
        ips.push({ iface, ip: item.address });
      }
    }
  }
  return {
    http: ips.map((x) => ({ iface: x.iface, url: `http://${x.ip}:${httpPort}` })),
    https: httpsPort ? ips.map((x) => ({ iface: x.iface, url: `https://${x.ip}:${httpsPort}` })) : [],
  };
}

function inspectUsbIphone() {
  const script = join(ROOT, "ios", "cable.py");
  if (!existsSync(script)) return Promise.resolve({ connected: false });
  return new Promise((resolvePromise) => {
    execFile("python", [script, "--json"], { timeout: 5000 }, (err, stdout) => {
      if (err) return resolvePromise({ connected: false, error: err.message });
      try {
        resolvePromise(JSON.parse(stdout));
      } catch {
        resolvePromise({ connected: false });
      }
    });
  });
}

async function queryLocalAI({ message, language = "English", history = [], mode = "chat", ollamaUrl, omnirouteUrl, apiKey, model }) {
  const sysPrompt =
    mode === "classify"
      ? `Classify the user request into ONE JSON object only, with no markdown:
{"do":"alarm|reminder|torch|open|call|message|play|chat","name":"","text":"","on":true,"reply":""}
Use "chat" with a concise 1-2 sentence spoken reply in ${language} if it is a question or conversation.`
      : `You are Prasamsa, a warm, fast, Siri-like personal assistant on the user's iPhone and laptop. Answer aloud in ${language} in 1 to 3 short natural sentences. Never use markdown, bullet lists, code blocks, or emojis.`;

  const messages = [
    { role: "system", content: sysPrompt },
    ...history.slice(-6).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 400) })),
    { role: "user", content: String(message || "").slice(0, 500) },
  ];

  const targets = [
    { url: `${ollamaUrl}/v1/chat/completions`, headers: { "Content-Type": "application/json" }, modelName: model || "qwen2.5-coder:3b", backend: "ollama" },
    ...(apiKey
      ? [{ url: `${omnirouteUrl}/v1/chat/completions`, headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` }, modelName: `ollama-local/${model || "qwen2.5-coder:3b"}`, backend: "omniroute" }]
      : []),
  ];

  for (const target of targets) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 20000);
    try {
      const r = await fetch(target.url, {
        method: "POST",
        headers: target.headers,
        signal: ac.signal,
        body: JSON.stringify({ model: target.modelName, messages, max_tokens: 160, temperature: mode === "classify" ? 0 : 0.4 }),
      });
      if (!r.ok) continue;
      const data = await r.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { ok: true, backend: target.backend, reply: text };
    } catch {
      // Try next target.
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    ok: false,
    offline: true,
    reply: language === "Telugu" ? "ఇప్పుడు AI ఆఫ్‌లైన్‌లో ఉంది. సాధారణ కమాండ్స్ పని చేస్తాయి." : "Local AI is unavailable right now. All fast voice commands still work.",
  };
}

export function createRequestHandler(options = {}) {
  const dataDir = options.dataDir || DEFAULT_DATA_DIR;
  const stateFile = join(dataDir, "state.json");
  const certFile = join(dataDir, "certs", "prasamsa-ca.cer");
  const ollamaUrl = options.ollamaUrl ?? process.env.PRASAMMSA_OLLAMA_URL ?? "http://127.0.0.1:11434";
  const omnirouteUrl = options.omnirouteUrl ?? process.env.PRASAMMSA_OMNIROUTE_URL ?? "http://localhost:20128";
  const apiKey = options.apiKey ?? process.env.OMNIROUTE_API_KEY ?? "";
  const model = options.model ?? process.env.PRASAMMSA_MODEL ?? "qwen2.5-coder:3b";
  const httpPort = options.httpPort ?? 4310;
  const httpsPort = options.httpsPort ?? null;

  let state = loadState(stateFile);

  return async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const path = decodeURIComponent(url.pathname);

    try {
      if (path === "/api/health" && req.method === "GET") {
        const [ollama, omniroute] = await Promise.all([
          probeEndpoint(`${ollamaUrl}/api/tags`),
          probeEndpoint(`${omnirouteUrl}/v1/models`),
        ]);
        return sendJson(res, 200, {
          ok: true,
          app: "Prasamsa",
          ai: { ollama, omniroute, model },
          urls: listHostUrls(httpPort, httpsPort),
          caAvailable: existsSync(certFile),
          counts: {
            notes: state.notes.length,
            reminders: state.reminders.length,
            alarms: state.alarms.length,
            timers: state.timers.length,
          },
        });
      }

      if (path === "/api/iphone" && req.method === "GET") {
        const iphone = await inspectUsbIphone();
        return sendJson(res, 200, iphone);
      }

      if (path === "/ca.cer" && req.method === "GET") {
        if (!existsSync(certFile)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          return res.end("CA certificate not generated yet");
        }
        res.writeHead(200, {
          "Content-Type": "application/x-x509-ca-cert",
          "Content-Disposition": 'attachment; filename="prasamsa-ca.cer"',
          "Cache-Control": "no-store",
        });
        return res.end(readFileSync(certFile));
      }

      if (path === "/api/state") {
        if (req.method === "GET") return sendJson(res, 200, state);
        if (req.method === "POST") {
          const body = await readJson(req);
          if (body.type === "note" && body.text) {
            state.notes.unshift({ id: Date.now(), text: String(body.text).slice(0, 400), createdAt: new Date().toISOString() });
            state.notes = state.notes.slice(0, 100);
          } else if (body.type === "reminder" && body.text) {
            state.reminders.unshift({ id: Date.now(), text: String(body.text).slice(0, 300), at: body.at || null, done: false });
            state.reminders = state.reminders.slice(0, 100);
          } else if (body.type === "alarm" && body.time) {
            state.alarms.unshift({ id: Date.now(), time: String(body.time), enabled: true });
            state.alarms = state.alarms.slice(0, 50);
          } else if (body.type === "timer" && Number.isFinite(Number(body.seconds))) {
            state.timers.unshift({ id: Date.now(), label: String(body.label || "Timer"), endsAt: Date.now() + Number(body.seconds) * 1000 });
            state.timers = state.timers.slice(0, 20);
          } else if (body.type === "control" && body.key && Object.hasOwn(state.controls, body.key)) {
            state.controls[body.key] = body.value;
          } else if (body.type === "history" && body.entry) {
            state.history.unshift({ ...body.entry, at: new Date().toISOString() });
            state.history = state.history.slice(0, 50);
          } else {
            return sendJson(res, 400, { error: "Invalid state update" });
          }
          saveState(stateFile, state);
          return sendJson(res, 200, state);
        }
        if (req.method === "DELETE") {
          const kind = url.searchParams.get("type");
          const id = Number(url.searchParams.get("id"));
          if (kind && ["notes", "reminders", "alarms", "timers"].includes(kind)) {
            state[kind] = Number.isFinite(id) && id > 0 ? state[kind].filter((item) => item.id !== id) : [];
            saveState(stateFile, state);
            return sendJson(res, 200, state);
          }
          return sendJson(res, 400, { error: "Unknown collection" });
        }
      }

      if (path === "/api/chat" && req.method === "POST") {
        const body = await readJson(req);
        if (!body.message || typeof body.message !== "string") {
          return sendJson(res, 400, { error: "message is required" });
        }
        const result = await queryLocalAI({ ...body, ollamaUrl, omnirouteUrl, apiKey, model });
        return sendJson(res, 200, result);
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        return sendJson(res, 405, { error: "Method not allowed" });
      }

      const rel = path === "/" ? "index.html" : path.replace(/^\/+/, "");
      const target = resolve(WEB_DIR, normalize(rel));
      if (!target.startsWith(resolve(WEB_DIR)) || !existsSync(target) || statSync(target).isDirectory()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Not found");
      }

      const ext = extname(target).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-cache",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      });
      if (req.method === "HEAD") return res.end();
      return res.end(readFileSync(target));
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || "Server error" });
    }
  };
}

export function createServer(options = {}) {
  return http.createServer(createRequestHandler(options));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const httpPort = Number(process.env.PORT || 4310);
  const httpsPort = Number(process.env.HTTPS_PORT || 4311);
  const host = process.env.HOST || "0.0.0.0";
  const certPath = join(DEFAULT_DATA_DIR, "certs", "server-cert.pem");
  const keyPath = join(DEFAULT_DATA_DIR, "certs", "server-key.pem");
  const hasTls = existsSync(certPath) && existsSync(keyPath);

  const handler = createRequestHandler({ httpPort, httpsPort: hasTls ? httpsPort : null });
  http.createServer(handler).listen(httpPort, host, () => {
    console.log(`Prasamsa HTTP  running at http://localhost:${httpPort}`);
  });

  if (hasTls) {
    https.createServer({ cert: readFileSync(certPath), key: readFileSync(keyPath) }, handler).listen(httpsPort, host, () => {
      const urls = listHostUrls(httpPort, httpsPort);
      for (const item of urls.https) console.log(`Prasamsa HTTPS (${item.iface}): ${item.url}`);
    });
  }
}
