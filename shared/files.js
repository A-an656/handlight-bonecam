// Fetches the tracking files with progress, keeps them on the device, and falls back when a server stalls.
const STORE = 'tracking-files-1', STALL = 15000;
const CDN = ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm/', 'https://unpkg.com/@mediapipe/tasks-vision@1.5.0/wasm/'];
const MODEL = n => [`https://storage.googleapis.com/mediapipe-models/${n}/${n}/float16/1/${n}.task`];
const FILES = {   // approximate sizes are only for the progress bar
  engine: { size: 13793926, type: 'application/wasm', urls: CDN.map(c => c + 'vision_wasm_internal.wasm') },
  loader: { size: 345233, type: 'text/javascript', urls: CDN.map(c => c + 'vision_wasm_internal.js') },
  hand: { size: 7819105, type: 'application/octet-stream', urls: MODEL('hand_landmarker') },
  face: { size: 3758596, type: 'application/octet-stream', urls: MODEL('face_landmarker') },
};
const jobs = {}, done = {};

async function download(name, url) {
  const stop = new AbortController(); let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL); };
  try {
    alive();
    const r = await fetch(url, { signal: stop.signal }); if (!r.ok) throw new Error(`${name} ${r.status}`);
    if (!r.body?.getReader) return new Blob([await r.arrayBuffer()], { type: FILES[name].type });
    const reader = r.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done: end, value } = await reader.read(); if (end) break;
      alive(); parts.push(value); got += value.length; done[name] = Math.min(got, FILES[name].size);
    }
    if (!got) throw new Error(name + ' was empty');
    return new Blob(parts, { type: FILES[name].type });
  } finally { clearTimeout(timer); }
}

/** One file as a Blob: from the device if it is there already, otherwise from the network. */
export function getFile(name) {
  return jobs[name] ||= (async () => {
    const f = FILES[name]; let store = null;
    try {
      store = await caches.open(STORE);
      const hit = await store.match(f.urls[0]);
      if (hit) { const b = await hit.blob(); if (b.size) { done[name] = f.size; return new Blob([b], { type: f.type }); } }
    } catch { store = null; /* private windows and some in-app browsers have no storage */ }
    let err;
    for (const url of [...f.urls, ...f.urls]) {
      try {
        const blob = await download(name, url); done[name] = f.size;
        store?.put(f.urls[0], new Response(blob, { headers: { 'content-type': f.type } })).catch(() => {});
        return blob;
      } catch (e) { err = e; done[name] = 0; }
    }
    throw err;
  })().catch(e => { delete jobs[name]; throw e; });   // a later try starts fresh
}
export const progress = names => names.reduce((s, n) => s + (done[n] || 0), 0) / names.reduce((s, n) => s + FILES[n].size, 0);
