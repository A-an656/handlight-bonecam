// The shell every app shares: camera, demo, main loop, start card, dock, photo and video capture.
import { Tracker } from './tracker.js?v=6';
import { isSoftware } from './gl.js?v=6';
import { paintDemo } from './demo.js?v=6';

const $ = (s, r = document) => r.querySelector(s);

export function startStage(app) {
  const glc = $('#gl'), hud = $('#hud'), video = document.createElement('video');
  video.playsInline = true; video.muted = true; video.autoplay = true;
  for (const a of ['playsinline', 'webkit-playsinline', 'muted']) video.setAttribute(a, '');
  video.setAttribute('aria-hidden', 'true'); video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
  document.body.append(video);   // iPhones only keep decoding a camera video that is on the page
  const pill = document.createElement('div'); pill.id = 'load'; pill.hidden = true; pill.setAttribute('role', 'status');
  pill.innerHTML = '<span></span><i><b></b></i><button hidden>Try again</button>'; document.body.append(pill);
  const demoCanvas = document.createElement('canvas');
  const tracker = new Tracker({ face: app.face });
  const view = { W: 1, H: 1, dpr: 1, vw: 16, vh: 9, scale: 1, ox: 0, oy: 0, mirror: true };
  const S = { view, live: false, fps: 60, time: 0, facing: 'user', tracker };
  let stream = null, last = 0, rec = null, frame = 0, slow = 0;
  const soft = isSoftware(glc.getContext('webgl2')), floor = soft ? .34 : .5;   // no graphics card in use: start light
  let quality = soft ? .5 : 1;

  function layout() {
    view.W = innerWidth; view.H = innerHeight;
    view.dpr = Math.min(devicePixelRatio || 1, innerWidth * innerHeight > 1.6e6 ? 1.25 : 2);
    view.gl = view.dpr * quality;   // the 3D layer can run at a lower resolution than the text on top
    for (const [c, k] of [[glc, view.gl], [hud, view.dpr]]) { c.width = Math.round(view.W * k); c.height = Math.round(view.H * k); }
    demoCanvas.width = Math.round(view.W * .75); demoCanvas.height = Math.round(view.H * .75);
    app.resize?.(view); fit();
  }
  function fit() {
    if (S.live) { view.vw = video.videoWidth || 16; view.vh = video.videoHeight || 9; }
    else { view.vw = view.W; view.vh = view.H; }
    view.scale = Math.max(view.W / view.vw, view.H / view.vh);
    view.ox = (view.W - view.vw * view.scale) / 2; view.oy = (view.H - view.vh * view.scale) / 2;
    view.mirror = S.live && S.facing === 'user';
    // crop rectangle in texture space; negative width mirrors the picture
    const w = view.W / (view.vw * view.scale), h = view.H / (view.vh * view.scale);
    view.crop = view.mirror ? [.5 + w / 2, .5 - h / 2, -w, h] : [.5 - w / 2, .5 - h / 2, w, h];
  }

  function tick(now) {
    if (!S.hold) requestAnimationFrame(tick);
    const gap = Math.max(.001, (now - last) / 1000 || .016), dt = Math.min(.05, gap); last = now;
    S.time += dt; if (gap < 1) S.fps += (1 / gap - S.fps) * .08;
    let seen, source;
    if (S.live && video.readyState >= 2) {
      if (video.videoWidth !== view.vw || video.videoHeight !== view.vh) fit();
      seen = tracker.update(video, now, view); source = video;
    } else {
      seen = app.demo(S.time, view); paintDemo(demoCanvas, view.W, view.H, seen); source = demoCanvas;
    }
    app.frame({ ...seen, source, dt, time: S.time, now, view, live: S.live, ready: S.live && tracker.ready });
    if (rec) compose(rec.canvas);
    if (++frame % 12 === 0) {
      app.status?.(S);
      // on slower machines, trade a little sharpness for smoother motion
      slow = S.fps < 27 && !document.hidden && !rec ? slow + 1 : 0;
      if (slow > 4 && quality > floor && !S.hold) { quality = Math.max(floor, quality * .8); slow = 0; layout(); }
    }
  }
  S.step = (ms = 33) => tick(last + ms);

  function compose(c) {
    if (c.width !== hud.width || c.height !== hud.height) { c.width = hud.width; c.height = hud.height; }
    const g = c.getContext('2d'); g.drawImage(glc, 0, 0, c.width, c.height); g.drawImage(hud, 0, 0); return c;
  }

  const card = $('#start'), msg = $('#msg'), go = $('#go');
  async function camera(facing = S.facing) {
    go.disabled = true; msg.className = ''; msg.textContent = 'Waiting for the camera…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Insecure' });
      stream?.getTracks().forEach(t => t.stop());
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: matchMedia('(pointer:coarse)').matches ? 30 : 60 } } });
      video.srcObject = stream; await video.play();
      S.facing = facing; S.live = true; tracker.reset(); app.reset?.(); fit();
      card.hidden = true; document.body.classList.add('live'); msg.textContent = '';
      startTracking();   // the camera is already on screen; tracking joins in when it is ready
    } catch (e) {
      console.error(e);
      stream?.getTracks().forEach(t => t.stop()); stream = null; S.live = false; fit();
      document.body.classList.remove('live'); card.hidden = false; msg.className = 'bad';
      msg.textContent = ({
        NotAllowedError: 'Camera access is blocked. Allow it from the icon in the address bar, then try again.',
        NotFoundError: 'No camera found. Connect one, or keep playing with the demo.',
        NotReadableError: 'Another app is using the camera. Close it, then try again.',
        OverconstrainedError: 'This device has no camera on that side.',
        Insecure: 'Browsers only allow the camera on https or localhost. Open the page from one of those.',
      })[e.name] || 'The camera could not start. Close other apps that use it, then try again.';
    }
    go.disabled = false;
  }

  async function startTracking() {
    if (tracker.ready) return;
    const [text, bar, again] = [$('span', pill), $('i', pill), $('button', pill)], what = app.face ? 'face and hand tracking' : 'hand tracking';
    pill.hidden = false; pill.className = ''; bar.hidden = false; again.hidden = true;
    const show = () => {
      const p = tracker.progress(); $('b', bar).style.width = Math.round(p * 100) + '%';
      text.textContent = p < .999 ? `Loading ${what} ${Math.round(p * 100)}%` : `Starting ${what}`;
    };
    show(); const timer = setInterval(show, 200);
    try { await tracker.load(); tracker.reset(); pill.hidden = true; }
    catch (e) {
      console.error(e); pill.className = 'bad'; bar.hidden = true; again.hidden = false; again.onclick = startTracking;
      text.textContent = 'Tracking did not load. Check your connection.';
    }
    clearInterval(timer);
  }

  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }
  function save(blob, ext) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `${app.name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  let wantPhoto = false;
  const actions = {
    photo() { wantPhoto = true; },
    record() {
      const b = $('[data-do=record]');
      if (rec) { rec.media.stop(); return; }
      if (!window.MediaRecorder || !glc.captureStream) return toast('This browser cannot record video');
      const canvas = compose(document.createElement('canvas'));
      const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      const media = new MediaRecorder(canvas.captureStream(60), { mimeType: type, videoBitsPerSecond: 14e6 }), bits = [];
      media.ondataavailable = e => e.data.size && bits.push(e.data);
      media.onstop = () => { save(new Blob(bits, { type }), type.includes('mp4') ? 'mp4' : 'webm'); rec = null; b.classList.remove('rec'); b.setAttribute('aria-label', 'Record video'); toast('Video saved'); };
      rec = { media, canvas }; media.start(500); b.classList.add('rec'); b.setAttribute('aria-label', 'Stop recording'); toast('Recording');
    },
    flip() { if (S.live) camera(S.facing === 'user' ? 'environment' : 'user'); else { card.hidden = false; go.focus(); } },
    full() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); },
    help() { $('#help').showModal(); },
  };
  const inner = app.frame;
  app.frame = s => { inner(s); if (wantPhoto) { wantPhoto = false; compose(document.createElement('canvas')).toBlob(b => { save(b, 'png'); toast('Photo saved'); }); } };

  go.onclick = () => camera();
  $('#demo').onclick = () => { card.hidden = true; toast(app.demoTip); };
  document.addEventListener('click', e => { const k = e.target.closest('[data-do]')?.dataset.do; if (k) (actions[k] || app.actions?.[k])?.(e); });
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const k = { p: 'photo', r: 'record', f: 'full', h: 'help', '?': 'help' }[e.key.toLowerCase()];
    if (k) actions[k](); else app.key?.(e.key.toLowerCase());
  });
  if (!document.documentElement.requestFullscreen) $('[data-do=full]')?.remove();
  addEventListener('resize', layout);
  if (soft) { msg.textContent = 'This browser is not using your graphics card, so motion will be slow. Turn on graphics acceleration in the browser settings under System, then restart it.'; }
  const q = new URLSearchParams(location.search);
  if (q.has('demo')) card.hidden = true;
  Object.assign(S, { toast, camera, actions });
  layout(); requestAnimationFrame(tick);
  if (!navigator.connection?.saveData) setTimeout(() => tracker.preload(), 400);
  window.stage = S;
  return S;
}
