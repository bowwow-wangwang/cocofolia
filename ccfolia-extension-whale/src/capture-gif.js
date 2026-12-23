// ============================================================
// CCFOLIA 캐릭터 매니저 — 장면 캡처: GIF 디코딩/양자화/인코딩 (omggif 사용)
// ============================================================
"use strict";

class GifExporter {
  constructor(hooks) {
    this.hooks = hooks;
    // capture-editor의 캔버스 상수 — 인스턴스 생성 시점에 이미 정해져 바뀌지 않는 값이라 그대로 받아둔다.
    this.CAP_WIDTH = hooks.CAP_WIDTH;
    this.CAP_PADDING = hooks.CAP_PADDING;
    this.CAP_AVATAR = hooks.CAP_AVATAR;
    this.CAP_SCALE = hooks.CAP_SCALE;

    // CCFOLIA CDN은 확장자 없는 해시 파일명(예: /files/070ce3a2...?t=...)을 쓰기 때문에
    // URL만 보고는 gif인지 알 수 없다 — 파일의 첫 6바이트(GIF 매직 시그니처 "GIF87a"/"GIF89a")로
    // 판별한다. Range 요청으로 앞부분만 받아와서 매번 전체를 내려받지 않게 한다(서버가 Range를
    // 무시해도 어차피 앞 6바이트만 읽으니 정확도엔 문제없음). URL별로 캐시해서 재확인을 막는다.
    this.gifMagicCache = new Map(); // url -> Promise<boolean>
    this.gifFrameCache = new Map(); // 아바타 URL -> 디코딩된 GIF 프레임 데이터(같은 움짤 재사용 시 재디코딩 방지)
  }

  checkGifMagic(url) {
    if (!url) return Promise.resolve(false);
    if (this.gifMagicCache.has(url)) return this.gifMagicCache.get(url);
    const promise = (async () => {
      try {
        const res = await fetch(url, { headers: { Range: 'bytes=0-5' } });
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length < 6) return false;
        const header = String.fromCharCode(...buf.subarray(0, 6));
        return header === 'GIF87a' || header === 'GIF89a';
      } catch {
        return false;
      }
    })();
    this.gifMagicCache.set(url, promise);
    return promise;
  }

  // 캔버스는 정지 이미지만 그릴 수 있어 GIF가 굳어 보인다 — 미리보기에서는 실제
  // GIF를 그대로 재생하는 <img>를 아바타 원 위치에 겹쳐서 움직이는 걸 확인할 수 있게 한다.
  // (저장 시에는 buildAnimatedGifBlob()이 실제로 프레임을 합성해 애니메이션 GIF로 만든다)
  async updateGifOverlays(canvas, laidOut) {
    const wrap = document.getElementById('ccf-cap-canvas-wrap');
    if (!wrap) return;
    wrap.querySelectorAll('.ccf-cap-gif-overlay').forEach(o => o.remove());
    const seq = this.overlaySeq = (this.overlaySeq || 0) + 1;
    if (!canvas.clientWidth) return;
    const isGifFlags = await Promise.all(laidOut.map(block => this.checkGifMagic(block.it.faceImg)));
    // 확인하는 사이 모달이 닫히거나 다시 그려졌을 수 있으니 다시 확인
    if (seq !== this.overlaySeq || !document.getElementById('ccf-cap-canvas-wrap')) return;
    // canvas.width는 이제 선명도를 위해 CAP_WIDTH*CAP_SCALE(내부 해상도)라서, 여기서는
    // 오버레이를 논리 좌표(CAP_WIDTH 기준)에 맞춰 배치해야 하므로 CAP_WIDTH로 나눈다.
    const cssScale = canvas.clientWidth / this.CAP_WIDTH;
    let y = this.CAP_PADDING;
    laidOut.forEach((block, i) => {
      if (isGifFlags[i]) {
        const img = document.createElement('img');
        img.className = 'ccf-cap-gif-overlay';
        img.src = block.it.faceImg;
        const size = this.CAP_AVATAR * cssScale;
        const left = canvas.offsetLeft + this.CAP_PADDING * cssScale;
        const top = canvas.offsetTop + y * cssScale;
        img.style.width = size + 'px';
        img.style.height = size + 'px';
        img.style.left = left + 'px';
        img.style.top = top + 'px';
        img.style.borderRadius = '50%';
        img.style.objectFit = 'cover';
        img.style.objectPosition = 'top';
        wrap.appendChild(img);
      }
      y += block.height;
    });
  }

  // ── GIF 프레임 디코딩 (omggif.GifReader 사용) ─────────────────
  // decodeAndBlitFrameRGBA는 그 프레임 "자기 영역만" 그리고 이전 프레임 처리(디스포절)는
  // 안 해준다(omggif 소스 확인 완료) — 그래서 여기서 직접 디스포절 0/1/2/3을 처리해서
  // 고스트 잔상 없이 프레임을 이어붙인다.
  async fetchGifFrames(url) {
    if (this.gifFrameCache.has(url)) return this.gifFrameCache.get(url);
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const reader = new GifReader(buf);
    const w = reader.width, h = reader.height;
    const frames = [];
    let canvasBuf = new Uint8ClampedArray(w * h * 4);
    let prevSnapshot = null;
    let prevRect = null;
    for (let i = 0; i < reader.numFrames(); i++) {
      const info = reader.frameInfo(i);
      if (prevRect) {
        if (prevRect.disposal === 2) {
          // 배경 복원 — 대부분의 뷰어처럼 투명 처리로 근사(omggif 주석에서도 언급)
          for (let yy = prevRect.y; yy < prevRect.y + prevRect.height; yy++) {
            for (let xx = prevRect.x; xx < prevRect.x + prevRect.width; xx++) {
              canvasBuf[(yy * w + xx) * 4 + 3] = 0;
            }
          }
        } else if (prevRect.disposal === 3 && prevSnapshot) {
          canvasBuf.set(prevSnapshot);
        }
        // disposal 0/1(명시 없음/그대로 유지)은 캔버스를 그대로 둔다
      }
      if (info.disposal === 3) prevSnapshot = canvasBuf.slice();
      reader.decodeAndBlitFrameRGBA(i, canvasBuf);
      frames.push({ pixels: canvasBuf.slice(), delayMs: Math.max(info.delay * 10, 20) });
      prevRect = { x: info.x, y: info.y, width: info.width, height: info.height, disposal: info.disposal };
    }
    const loopMs = frames.reduce((s, f) => s + f.delayMs, 0) || 100;
    const result = { width: w, height: h, frames, loopMs };
    this.gifFrameCache.set(url, result);
    return result;
  }

  pixelsToCanvas(pixels, w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(pixels, w, h), 0, 0);
    return c;
  }

  // ── 색상 팔레트(median-cut 양자화) ────────────────────────────
  // GIF는 프레임당 최대 256색 인덱스 컬러라, 여러 프레임에서 뽑은 대표 픽셀들로
  // 팔레트 하나를 만들어 전체 프레임에 공용으로 쓴다(프레임별 팔레트보다 훨씬 단순함).
  bucketStats(bucket) {
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    for (const [r, g, b] of bucket) {
      if (r < minR) minR = r; if (r > maxR) maxR = r;
      if (g < minG) minG = g; if (g > maxG) maxG = g;
      if (b < minB) minB = b; if (b > maxB) maxB = b;
    }
    const rr = maxR - minR, gg = maxG - minG, bb = maxB - minB;
    const range = Math.max(rr, gg, bb);
    const channel = rr >= gg && rr >= bb ? 0 : (gg >= bb ? 1 : 2);
    return { range, channel };
  }

  quantizeMedianCut(sampleArrays, maxColors) {
    const STRIDE = 4; // 4픽셀당 1개만 샘플링(속도)
    const points = [];
    sampleArrays.forEach(arr => {
      for (let i = 0; i < arr.length; i += 4 * STRIDE) {
        points.push([arr[i], arr[i + 1], arr[i + 2]]);
      }
    });
    if (points.length === 0) points.push([0, 0, 0]);

    let buckets = [points];
    while (buckets.length < maxColors) {
      let target = -1, targetRange = -1, targetChannel = 0;
      buckets.forEach((b, i) => {
        if (b.length < 2) return;
        const { range, channel } = this.bucketStats(b);
        if (range > targetRange) { targetRange = range; target = i; targetChannel = channel; }
      });
      if (target === -1) break; // 더 나눌 게 없음
      const bucket = buckets[target];
      bucket.sort((a, b) => a[targetChannel] - b[targetChannel]);
      const mid = Math.floor(bucket.length / 2);
      buckets.splice(target, 1, bucket.slice(0, mid), bucket.slice(mid));
    }

    const palette = buckets.map(b => {
      let r = 0, g = 0, bl = 0;
      b.forEach(p => { r += p[0]; g += p[1]; bl += p[2]; });
      const n = b.length || 1;
      return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n);
    });
    while (palette.length < maxColors) palette.push(palette[palette.length - 1] || 0);
    return palette.slice(0, maxColors);
  }

  // 픽셀마다 팔레트를 전부 훑으면(256색 x 픽셀수 x 프레임수) 너무 느려서, 색 공간을
  // 5비트(32단계)로 뭉갠 룩업 테이블을 한 번만 만들어두고 픽셀은 O(1)로 조회한다.
  buildPaletteLUT(palette, bits) {
    bits = bits || 5;
    const levels = 1 << bits;
    const shift = 8 - bits;
    const half = 1 << (shift - 1);
    const pr = palette.map(c => (c >> 16) & 0xff);
    const pg = palette.map(c => (c >> 8) & 0xff);
    const pb = palette.map(c => c & 0xff);
    const lut = new Uint8Array(levels * levels * levels);
    let idx = 0;
    for (let r = 0; r < levels; r++) {
      const rr = (r << shift) | half;
      for (let g = 0; g < levels; g++) {
        const gg = (g << shift) | half;
        for (let b = 0; b < levels; b++) {
          const bb = (b << shift) | half;
          let best = 0, bestDist = Infinity;
          for (let p = 0; p < palette.length; p++) {
            const dr = rr - pr[p], dg = gg - pg[p], db = bb - pb[p];
            const dist = dr * dr + dg * dg + db * db;
            if (dist < bestDist) { bestDist = dist; best = p; }
          }
          lut[idx++] = best;
        }
      }
    }
    return { lut, shift, levels };
  }

  rgbaToIndexed(rgba, lutInfo) {
    const { lut, shift, levels } = lutInfo;
    const n = rgba.length / 4;
    const indexed = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const r = rgba[i * 4] >> shift, g = rgba[i * 4 + 1] >> shift, b = rgba[i * 4 + 2] >> shift;
      indexed[i] = lut[(r * levels + g) * levels + b];
    }
    return indexed;
  }

  // ── 움짤(GIF) 아바타가 있으면 실제로 움직이는 GIF 파일로 합성 ───────────
  // 여러 GIF가 서로 다른 주기로 돌 수 있어 완벽한 동기화는 불가능 — 실용적으로,
  // 가장 긴 루프가 한 바퀴는 돌 때까지(최대 8초)를 100ms 간격으로 샘플링해 합성한다.
  async buildAnimatedGifBlob() {
    const GIF_ANIM_MAX_MS = 8000, GIF_ANIM_STEP_MS = 100, GIF_ANIM_MAX_FRAMES = 80;

    const items = this.hooks.sortCaptureItems();
    const gifData = new Map(); // 항목 인덱스 -> 디코딩된 gif 데이터
    const gifFlags = await Promise.all(items.map(it => this.checkGifMagic(it.faceImg)));
    for (let i = 0; i < items.length; i++) {
      if (!gifFlags[i]) continue;
      try { gifData.set(i, await this.fetchGifFrames(items[i].faceImg)); }
      catch { /* 이 아바타만 조용히 정지 이미지로 남긴다(아래 staticAvatarImgs에서 처리) */ }
    }
    if (gifData.size === 0) return null; // 호출부에서 정지 PNG 저장으로 폴백

    const measureCtx = document.createElement('canvas').getContext('2d');
    const laidOut = this.hooks.computeCaptureLayout(measureCtx, items);
    const logicalHeight = this.hooks.computeCaptureHeight(laidOut);
    const staticAvatarImgs = await Promise.all(
      items.map((it, i) => gifData.has(i) ? null : this.hooks.loadImageSafe(it.faceImg))
    );

    const pxW = this.CAP_WIDTH * this.CAP_SCALE;
    const pxH = Math.round(logicalHeight * this.CAP_SCALE);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = pxW; outCanvas.height = pxH;
    const octx = outCanvas.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';

    const outDuration = Math.min(GIF_ANIM_MAX_MS, Math.max(...[...gifData.values()].map(g => g.loopMs)));
    const frameCount = Math.max(1, Math.min(GIF_ANIM_MAX_FRAMES, Math.round(outDuration / GIF_ANIM_STEP_MS)));

    const rawFrames = [];
    const paletteSamples = [];
    for (let f = 0; f < frameCount; f++) {
      const t = f * GIF_ANIM_STEP_MS;
      octx.setTransform(this.CAP_SCALE, 0, 0, this.CAP_SCALE, 0, 0);
      const avatarSources = laidOut.map((block, i) => {
        const g = gifData.get(i);
        if (!g) return staticAvatarImgs[i];
        const localT = t % g.loopMs;
        let acc = 0, chosen = g.frames[0];
        for (const fr of g.frames) { acc += fr.delayMs; if (localT < acc) { chosen = fr; break; } }
        return this.pixelsToCanvas(chosen.pixels, g.width, g.height);
      });
      this.hooks.renderCaptureFrame(octx, logicalHeight, laidOut, avatarSources);
      const imgData = octx.getImageData(0, 0, pxW, pxH);
      rawFrames.push(imgData.data);
      if (f === 0 || f === Math.floor(frameCount / 2) || f === frameCount - 1) {
        paletteSamples.push(imgData.data);
      }
    }

    const palette = this.quantizeMedianCut(paletteSamples, 256);
    const lutInfo = this.buildPaletteLUT(palette);
    const gifWriter = new GifWriter(
      new Uint8Array(pxW * pxH * rawFrames.length + 1024),
      pxW, pxH, { loop: 0, palette }
    );
    const delayCenti = Math.max(1, Math.round(GIF_ANIM_STEP_MS / 10));
    rawFrames.forEach(rgba => {
      gifWriter.addFrame(0, 0, pxW, pxH, this.rgbaToIndexed(rgba, lutInfo), { delay: delayCenti });
    });
    const len = gifWriter.end();
    return new Blob([gifWriter.getOutputBuffer().subarray(0, len)], { type: 'image/gif' });
  }
}
