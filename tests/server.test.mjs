import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../server.mjs";

test("Prasamsa HTTP server serves PWA, state CRUD, and graceful chat endpoint", async (t) => {
  const tempData = mkdtempSync(join(tmpdir(), "prasammsa-test-"));
  const server = createServer({
    dataDir: tempData,
    ollamaUrl: "http://127.0.0.1:1",
    omnirouteUrl: "http://127.0.0.1:1",
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    rmSync(tempData, { recursive: true, force: true });
  });

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(home.headers.get("cross-origin-embedder-policy"), "require-corp");
  assert.match(await home.text(), /Prasamsa/);

  const rulesRes = await fetch(`${base}/prasamsa.txt`);
  assert.equal(rulesRes.status, 200);
  const rulesJson = await rulesRes.json();
  assert.equal(rulesJson.prasamsa, 1);

  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.app, "Prasamsa");

  const iphone = await fetch(`${base}/api/iphone`);
  assert.equal(iphone.status, 200);
  const iphoneJson = await iphone.json();
  assert.equal(typeof iphoneJson.connected, "boolean");

  const addNote = await fetch(`${base}/api/state`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "note", text: "Gate code 4412" }),
  });
  assert.equal(addNote.status, 200);
  const stateAfterNote = await addNote.json();
  assert.equal(stateAfterNote.notes.length, 1);
  assert.equal(stateAfterNote.notes[0].text, "Gate code 4412");

  const delNote = await fetch(`${base}/api/state?type=notes&id=${stateAfterNote.notes[0].id}`, { method: "DELETE" });
  assert.equal(delNote.status, 200);
  assert.equal((await delNote.json()).notes.length, 0);

  const chatRes = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "hello", language: "English", mode: "chat" }),
  });
  assert.equal(chatRes.status, 200);
  const chatJson = await chatRes.json();
  assert.equal(chatJson.offline, true);
  assert.match(chatJson.reply, /voice commands still work/i);

  const traversal = await fetch(`${base}/../package.json`);
  assert.equal(traversal.status, 404);
});
