// ============================================================
// CCFOLIA 캐릭터 매니저 — 장면 캡처: 배경 이미지 위치·확대/축소 조절 단계
// ============================================================
"use strict";

// zoom은 "캡처 영역을 딱 채우는 기본 크기(cover)"를 1로 보는 배율.
// 1보다 작으면 이미지가 캔버스보다 작아져 남는 여백이 배경색으로 채워진다.
// capture-editor의 renderCaptureFrame에서도 쓰는 상태 없는 순수 함수라 전역으로 둔다.
function drawZoomedCoverBg(ctx, img, cw, ch, offsetX, offsetY, zoom) {
  const coverScale = Math.max(cw / img.width, ch / img.height);
  const scale = coverScale * zoom;
  const w = img.width * scale, h = img.height * scale;
  const dx = w <= cw ? (cw - w) / 2 : -(w - cw) * offsetX;
  const dy = h <= ch ? (ch - h) / 2 : -(h - ch) * offsetY;
  ctx.drawImage(img, dx, dy, w, h);
}

// 틀은 "화면 위 크기(frameW, 캔버스 px)"를 기준으로 관리한다 — 그래서 확대(줌)할수록
// 실제 크롭 영역(이미지 기준)은 자동으로 작아지고, 화면에는 틀이 항상 같은 크기로 보인다.
// 모서리 드래그는 이 frameW를 직접 조절하고, 휠은 이미지 확대(viewScale)만 담당한다.
// frameW는 캔버스 폭의 일정 비율을 넘지 못하게 막혀 있어서, 틀이 화면 밖으로 밀려나
// 모서리를 못 잡는 일 자체가 구조적으로 생기지 않는다.
const BG_STAGE_MAX = 480;   // 스테이지 캔버스 최대 한 변 길이(원본이 작으면 이 안에서 확대해서 보여줌)
const BG_STAGE_HANDLE = 10; // 모서리 핸들 히트 영역(캔버스 내부 px)
const BG_STAGE_VIEW_MAX = 8; // 휠로 확대할 수 있는 최대 배율
const BG_STAGE_FRAME_MARGIN = 0.95; // 틀 최대 폭 = 캔버스 폭의 이 비율까지
const BG_STAGE_FRAME_MIN = 40; // 틀 최소 폭(캔버스 px)

class BackgroundCropEditor {
  constructor(hooks) {
    this.hooks = hooks;
    this.bgStage = {
      img: null, outputRatio: 1, baseScale: 1, viewScale: 1,
      center: null,      // {x,y} 이미지 좌표 — 크롭 중심(이동 드래그로 바뀜)
      frameW: 0,         // 캔버스 px 기준 틀 가로 크기(모서리 드래그로 바뀜, 줌과 무관)
      viewCenter: null,  // 화면에 보여줄 위치(이미지 좌표, 배경 드래그=패닝으로 바뀜)
    };
    this.bgStageDrag = null; // null | 'move' | 'resize' | 'pan'
    this.bgStageDragStart = null;
  }

  // 출력 비율에 맞춰 이미지 안에 들어가는 가장 큰 사각형(이미지 좌표), 중앙 정렬 — 초기값 계산용
  computeMaxBgRect(img, outputRatio) {
    const imgRatio = img.width / img.height;
    let w, h;
    if (imgRatio > outputRatio) { h = img.height; w = h * outputRatio; }
    else { w = img.width; h = w / outputRatio; }
    return { x: (img.width - w) / 2, y: (img.height - h) / 2, w, h };
  }

  // 저장된 offsetX/offsetY/zoom → 지금 모델(center, frameW)로 변환(재조정 시 사용)
  offsetZoomToCenterFrame(img, outputRatio, offsetX, offsetY, zoom, baseScale) {
    const maxRect = this.computeMaxBgRect(img, outputRatio);
    const w = maxRect.w / Math.max(zoom, 0.0001);
    const h = maxRect.h / Math.max(zoom, 0.0001);
    const maxX = img.width - w, maxY = img.height - h;
    const x = (maxX > 0 ? maxX * offsetX : (img.width - w) / 2) + w / 2;
    const y = (maxY > 0 ? maxY * offsetY : (img.height - h) / 2) + h / 2;
    return { center: { x, y }, frameW: w * baseScale };
  }

  // 지금 frameW/center/viewScale 기준으로 실제 크롭 영역(이미지 좌표)을 계산한다
  getCurrentBgRect() {
    const scale = this.bgStage.baseScale * this.bgStage.viewScale;
    const w = this.bgStage.frameW / scale;
    const h = w / this.bgStage.outputRatio;
    return { x: this.bgStage.center.x - w / 2, y: this.bgStage.center.y - h / 2, w, h };
  }

  // 지금 상태 → 저장용 offsetX/offsetY/zoom으로 변환('적용' 시 사용)
  currentBgToOffsetZoom() {
    const img = this.bgStage.img;
    const rect = this.getCurrentBgRect();
    const maxRect = this.computeMaxBgRect(img, this.bgStage.outputRatio);
    const zoom = maxRect.w / rect.w;
    const maxX = img.width - rect.w, maxY = img.height - rect.h;
    const offsetX = maxX > 0.001 ? rect.x / maxX : 0.5;
    const offsetY = maxY > 0.001 ? rect.y / maxY : 0.5;
    return { offsetX, offsetY, zoom };
  }

  // 지금 캔버스에 실제로 보여줄 이미지 영역(이미지 좌표계) — viewCenter를 기준으로 삼는다
  getBgStageView(canvasEl) {
    const img = this.bgStage.img;
    const scale = this.bgStage.baseScale * this.bgStage.viewScale;
    const viewW = Math.min(img.width, canvasEl.width / scale);
    const viewH = Math.min(img.height, canvasEl.height / scale);
    const center = this.bgStage.viewCenter || this.bgStage.center;
    let sx = center.x - viewW / 2;
    let sy = center.y - viewH / 2;
    sx = Math.max(0, Math.min(img.width - viewW, sx));
    sy = Math.max(0, Math.min(img.height - viewH, sy));
    return { sx, sy, viewW, viewH, scale };
  }

  redrawBgCropStage() {
    const canvasEl = document.getElementById('ccf-bgcrop-canvas');
    if (!canvasEl || !this.bgStage.img) return;
    const ctx = canvasEl.getContext('2d');
    const view = this.getBgStageView(canvasEl);
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(this.bgStage.img, view.sx, view.sy, view.viewW, view.viewH, 0, 0, canvasEl.width, canvasEl.height);

    const rect = this.getCurrentBgRect();
    const rx = (rect.x - view.sx) * view.scale, ry = (rect.y - view.sy) * view.scale;
    const rw = rect.w * view.scale, rh = rect.h * view.scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvasEl.width, canvasEl.height);
    ctx.rect(rx, ry, rw, rh);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fill('evenodd');
    ctx.restore();

    // Canvas 2D context는 CSS 변수(var(--accent))를 못 읽으므로, 여기서만 예외적으로
    // 테마의 실제 계산된 색상값(getTheme())을 직접 가져다 쓴다.
    ctx.strokeStyle = getTheme().accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.fillStyle = getTheme().accent;
    [[rx, ry], [rx + rw, ry], [rx, ry + rh], [rx + rw, ry + rh]].forEach(([hx, hy]) => {
      ctx.fillRect(hx - BG_STAGE_HANDLE / 2, hy - BG_STAGE_HANDLE / 2, BG_STAGE_HANDLE, BG_STAGE_HANDLE);
    });
  }

  // 캔버스 내부 px 좌표에서 모서리 핸들 / 틀 내부 / 바깥 중 어디를 가리키는지 판정
  // 배경(틀 바깥)도 이제 'pan'으로 취급하므로 항상 뭔가를 반환한다(null 없음).
  hitTestBgStage(canvasEl, mx, my) {
    const view = this.getBgStageView(canvasEl);
    const rect = this.getCurrentBgRect();
    const rx = (rect.x - view.sx) * view.scale, ry = (rect.y - view.sy) * view.scale;
    const rw = rect.w * view.scale, rh = rect.h * view.scale;
    const corners = { tl: [rx, ry], tr: [rx + rw, ry], bl: [rx, ry + rh], br: [rx + rw, ry + rh] };
    for (const corner of Object.keys(corners)) {
      const [hx, hy] = corners[corner];
      if (Math.abs(mx - hx) <= BG_STAGE_HANDLE && Math.abs(my - hy) <= BG_STAGE_HANDLE) {
        return { type: 'resize', corner };
      }
    }
    if (mx >= rx && mx <= rx + rw && my >= ry && my <= ry + rh) return { type: 'move' };
    return { type: 'pan' };
  }

  bgStageCursorFor(hit) {
    if (hit.type === 'resize') return (hit.corner === 'tl' || hit.corner === 'br') ? 'nwse-resize' : 'nesw-resize';
    return 'grab';
  }

  clampBgCenter(img, center, frameImgW, frameImgH) {
    const halfW = frameImgW / 2, halfH = frameImgH / 2;
    return {
      x: Math.max(halfW, Math.min(img.width - halfW, center.x)),
      y: Math.max(halfH, Math.min(img.height - halfH, center.y)),
    };
  }

  // 모서리 드래그로 frameW(캔버스 px)를 직접 조절한다 — 이미지 크기가 아니라 화면 크기를
  // 조절하는 것이므로 확대/축소(줌)와는 완전히 독립적이다.
  resizeBgFrameTo(canvasEl, newScreenW) {
    const maxW = canvasEl.width * BG_STAGE_FRAME_MARGIN;
    this.bgStage.frameW = Math.max(BG_STAGE_FRAME_MIN, Math.min(maxW, newScreenW));
    const scale = this.bgStage.baseScale * this.bgStage.viewScale;
    const frameImgW = this.bgStage.frameW / scale;
    const frameImgH = frameImgW / this.bgStage.outputRatio;
    this.bgStage.center = this.clampBgCenter(this.bgStage.img, this.bgStage.center, frameImgW, frameImgH);
  }

  mouseToCanvasPx(canvasEl, e) {
    const b = canvasEl.getBoundingClientRect();
    const cssScale = canvasEl.width / b.width;
    return { x: (e.clientX - b.left) * cssScale, y: (e.clientY - b.top) * cssScale };
  }

  ensureBgCropStage() {
    if (document.getElementById('ccf-bgcrop')) return;
    const el = document.createElement('div');
    el.id = 'ccf-bgcrop';
    el.innerHTML = `
      <div id="ccf-bgcrop-panel">
        <div id="ccf-bgcrop-head">배경 이미지 위치·크기 조절</div>
        <div id="ccf-bgcrop-canvas-wrap"><canvas id="ccf-bgcrop-canvas"></canvas></div>
        <div id="ccf-bgcrop-controls">
          <span id="ccf-bgcrop-hint">틀 안쪽 드래그: 이동 · 모서리 드래그: 크롭 크기 조절 · 바깥 드래그: 화면 이동 · 휠: 확대/축소</span>
          <div class="ccf-bgcrop-actions">
            <button id="ccf-bgcrop-apply" class="primary">적용</button>
            <button id="ccf-bgcrop-cancel">취소</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    const canvasEl = el.querySelector('#ccf-bgcrop-canvas');

    canvasEl.addEventListener('mousedown', e => {
      if (!this.bgStage.img) return;
      const p = this.mouseToCanvasPx(canvasEl, e);
      const hit = this.hitTestBgStage(canvasEl, p.x, p.y);
      const view = this.getBgStageView(canvasEl);
      this.bgStageDrag = hit.type;
      this.bgStageDragStart = {
        mouse: p,
        center: { ...this.bgStage.center },
        frameW: this.bgStage.frameW,
        view,
        viewCenter: { x: view.sx + view.viewW / 2, y: view.sy + view.viewH / 2 },
      };
      canvasEl.style.cursor = hit.type === 'resize' ? this.bgStageCursorFor(hit) : 'grabbing';
      e.preventDefault();
    });

    window.addEventListener('mousemove', e => {
      if (!this.bgStage.img) return;
      const p = this.mouseToCanvasPx(canvasEl, e);
      if (!this.bgStageDrag) {
        // 드래그 중이 아닐 때는 커서만 힌트로 바꿔준다
        const hit = this.hitTestBgStage(canvasEl, p.x, p.y);
        canvasEl.style.cursor = this.bgStageCursorFor(hit);
        return;
      }
      // scale(이미지px→캔버스px 배율)은 드래그 도중 안 바뀌므로 드래그 시작 시점 값을 그대로 쓴다
      const scale = this.bgStageDragStart.view.scale;
      if (this.bgStageDrag === 'move') {
        const dxImg = (p.x - this.bgStageDragStart.mouse.x) / scale;
        const dyImg = (p.y - this.bgStageDragStart.mouse.y) / scale;
        const frameImgW = this.bgStageDragStart.frameW / scale;
        const frameImgH = frameImgW / this.bgStage.outputRatio;
        this.bgStage.center = this.clampBgCenter(this.bgStage.img, {
          x: this.bgStageDragStart.center.x + dxImg,
          y: this.bgStageDragStart.center.y + dyImg,
        }, frameImgW, frameImgH);
      } else if (this.bgStageDrag === 'resize') {
        // 드래그 시작 시점 틀 중심(화면 좌표) 기준으로, 커서까지의 거리로 새 화면 크기를 정한다
        const centerScreenX = (this.bgStageDragStart.center.x - this.bgStageDragStart.view.sx) * scale;
        this.resizeBgFrameTo(canvasEl, Math.abs(p.x - centerScreenX) * 2);
      } else if (this.bgStageDrag === 'pan') {
        // 틀과 무관하게 확대한 화면 자체를 이동한다
        const dxImg = (p.x - this.bgStageDragStart.mouse.x) / scale;
        const dyImg = (p.y - this.bgStageDragStart.mouse.y) / scale;
        this.bgStage.viewCenter = {
          x: this.bgStageDragStart.viewCenter.x - dxImg,
          y: this.bgStageDragStart.viewCenter.y - dyImg,
        };
      }
      this.redrawBgCropStage();
    });

    window.addEventListener('mouseup', () => {
      if (!this.bgStageDrag) return;
      this.bgStageDrag = null;
      canvasEl.style.cursor = 'default';
    });

    // 캔버스 픽셀 위에서만 감지하면 커서가 여백/헤더 쪽으로 살짝만 벗어나도 휠 이벤트를
    // 못 가로채서 그대로 브라우저 페이지 확대로 새어나간다 — 편집창 전체에서 가로챈다.
    el.addEventListener('wheel', e => {
      if (!this.bgStage.img) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1; // 위로 스크롤 = 실제로 이미지를 확대해서 보여줌
      this.bgStage.viewScale = Math.max(1, Math.min(BG_STAGE_VIEW_MAX, this.bgStage.viewScale * factor));
      this.redrawBgCropStage();
    }, { passive: false });

    el.querySelector('#ccf-bgcrop-apply').addEventListener('click', () => {
      const { offsetX, offsetY, zoom } = this.currentBgToOffsetZoom();
      this.hooks.onApply(this.bgStage.img, offsetX, offsetY, zoom);
      el.classList.remove('show');
    });
    el.querySelector('#ccf-bgcrop-cancel').addEventListener('click', () => {
      el.classList.remove('show');
      const fileInput = document.getElementById('ccf-cap-bgimage');
      if (fileInput) fileInput.value = '';
    });
  }

  openBgCropStage(img, initial) {
    this.ensureBgCropStage();
    const el = document.getElementById('ccf-bgcrop');
    const canvasEl = document.getElementById('ccf-bgcrop-canvas');
    const mainCanvas = document.getElementById('ccf-cap-canvas');

    const outputRatio = mainCanvas ? mainCanvas.width / mainCanvas.height : 1;
    const baseScale = Math.min(BG_STAGE_MAX / img.width, BG_STAGE_MAX / img.height);

    this.bgStage.img = img;
    this.bgStage.outputRatio = outputRatio;
    this.bgStage.baseScale = baseScale;
    this.bgStage.viewScale = 1;

    // 캔버스 크기는 여기서 한 번만 고정한다 — 이후 휠 확대/축소는 이 안에서 보여주는
    // 영역만 바뀌는 것이지 캔버스 자체가 커지거나 작아지는 게 아니다.
    canvasEl.width = Math.round(img.width * baseScale);
    canvasEl.height = Math.round(img.height * baseScale);

    if (initial) {
      const { center, frameW } = this.offsetZoomToCenterFrame(img, outputRatio, initial.offsetX, initial.offsetY, initial.zoom, baseScale);
      this.bgStage.center = center;
      this.bgStage.frameW = Math.min(frameW, canvasEl.width * BG_STAGE_FRAME_MARGIN);
    } else {
      const maxRect = this.computeMaxBgRect(img, outputRatio);
      this.bgStage.center = { x: maxRect.x + maxRect.w / 2, y: maxRect.y + maxRect.h / 2 };
      this.bgStage.frameW = maxRect.w * baseScale;
    }
    this.bgStage.viewCenter = { ...this.bgStage.center };
    canvasEl.style.cursor = 'default';

    el.classList.add('show');
    this.redrawBgCropStage();
  }
}
