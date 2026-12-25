// Speech to text: Shruti Telugu (Telugu and English) on the Cactus Needle engine, away from the screen's thread.
importScripts("vendor/shruti/needle.js");
let M = null;
const why = () => { try { return M.UTF8ToString(M._needle_last_error()) || "unknown error"; } catch { return "unknown error"; } };
function copyIn(bytes) {
  const p = M._malloc(Math.max(4, bytes.length));
  if (!p) throw new Error("out of memory");
  M.HEAPU8.set(bytes, p); // HEAPU8 is replaced when memory grows, so never keep a copy of it
  return p;
}
async function load({ engine, model }) {
  M = await createNeedle({ wasmBinary: engine, print() {}, printErr() {} });
  const p = copyIn(new Uint8Array(model)), rc = M._needle_load(p, BigInt(model.byteLength));
  M._free(p);
  if (rc < 0) throw new Error(why());
  if (!(M._needle_models() & 2)) throw new Error("no speech model in the file");
}
function hear({ pcm }) {
  const size = 1 << 17, p = copyIn(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)), out = M._malloc(size);
  try {
    if (M._needle_transcribe(p, pcm.length, 0, 0, 0, out, size) < 0) throw new Error(why());
    return JSON.parse(M.UTF8ToString(out)).text || "";
  } finally { M._free(out); M._free(p); }
}
onmessage = async ({ data }) => {
  try { postMessage({ id: data.id, result: data.type === "load" ? await load(data) : hear(data) }); }
  catch (e) { postMessage({ id: data.id, error: String(e?.message || e) }); }
};
