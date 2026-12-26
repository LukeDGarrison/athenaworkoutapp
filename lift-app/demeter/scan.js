'use strict';

// Camera and barcode reading. Pictures never leave the phone.
// The reader is zxing-wasm 3.1.9 (MIT), kept in vendor/ and loaded the first time you scan.
const Scanner = (() => {
  const DIR = './demeter/vendor/zxing-3.1.9/';
  const OPTIONS = { formats:['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder:true, maxNumberOfSymbols:1 };
  let reader = null, stream = null, turn = 0;

  function load() {
    return reader = reader || new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = DIR + 'reader.js'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('The barcode reader did not load')); }; document.head.append(s);
    }).then(() => ZXingWASM.prepareZXingModule({ overrides:{ locateFile:f => DIR + f }, fireImmediately:true })).catch(e => { reader = null; throw e; });
  }
  async function read(image) {
    const r = (await ZXingWASM.readBarcodes(image, OPTIONS)).find(x => x.isValid);
    return r ? Sources.code(r.text, r.format) : '';
  }

  function stop() {
    turn++; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
  }

  // Watches the camera until it reads the same code twice in a row, then calls found(code) once.
  // Stops by itself if the video leaves the page, so the camera can't stay on behind another screen.
  async function start(video, found) {
    stop(); const mine = turn;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera'), { name:'NotFoundError' });
    const [s] = await Promise.all([navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ ideal:'environment' }, width:{ ideal:1920 }, height:{ ideal:1080 } } }).then(x => {
      if (mine !== turn || !video.isConnected) { x.getTracks().forEach(t => t.stop()); return null; }
      stream = x; video.srcObject = x; video.play().catch(() => {}); return x;
    }), load()]).catch(e => { if (mine === turn) stop(); throw e; });
    if (!s) return;
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently:true }); let last = '';
    while (mine === turn) {
      if (!video.isConnected) return stop();
      const vw = video.videoWidth, vh = video.videoHeight;
      if (vw && video.readyState >= 2) {
        // Only look at the part you can see in the box
        const shape = (video.clientWidth || 4) / (video.clientHeight || 3), w = Math.min(vw, vh * shape), h = Math.min(vh, vw / shape), k = Math.min(1, 1280 / w);
        canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
        ctx.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        let c = ''; try { c = await read(ctx.getImageData(0, 0, canvas.width, canvas.height)); } catch (e) { console.warn(e); }
        if (mine !== turn) return;
        if (c && c === last) { stop(); return found(c); }
        last = c || last;
      }
      await new Promise(r => setTimeout(r, 90));
    }
  }

  const track = () => stream && stream.getVideoTracks()[0];
  const hasLight = () => { try { return !!track()?.getCapabilities?.().torch; } catch (e) { return false; } };
  const light = on => track()?.applyConstraints({ advanced:[{ torch:on }] });

  // Reads a photo. Tries a few sizes, since a huge picture can hide a barcode as well as a tiny one can.
  async function photo(file) {
    await load();
    const url = URL.createObjectURL(file), img = new Image();
    try {
      await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('Not a picture')); img.src = url; });
      const big = Math.max(img.naturalWidth, img.naturalHeight), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently:true });
      for (const size of [1600, 1000, 2600]) {
        const k = Math.min(1, size / big); canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const c = await read(ctx.getImageData(0, 0, canvas.width, canvas.height)); if (c) return c;
        if (k === 1) break;
      }
      return '';
    } finally { URL.revokeObjectURL(url); }
  }

  return { start, stop, photo, hasLight, light, get on() { return !!stream; } };
})();
