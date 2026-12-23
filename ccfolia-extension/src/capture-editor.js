// ============================================================
// CCFOLIA 캐릭터 매니저 — 장면 캡처: 미리보기/편집 모달, 캔버스 레이아웃/렌더링
// (capture-selection/capture-bgcrop/capture-gif를 묶어 오케스트레이션한다)
// ============================================================
"use strict";

// ── 캔버스 렌더링 상수 ────────────────────────────────────────
// capture-gif의 GifExporter도 쓰는 값이라 전역으로 둔다.
const CAP_WIDTH = 480, CAP_PADDING = 20, CAP_AVATAR = 44;
// 내부 해상도를 논리 크기의 2배로 렌더링해서(레티나/고DPI 대응) 텍스트가 또렷하게 저장/복사되게 한다.
// 모든 그리기 좌표는 그대로 CAP_WIDTH 등 논리 단위를 쓰고, ctx.scale로 한 번에 확대해서 그린다.
const CAP_SCALE = 3;

// 주사위 결과 — 대사(13px)보다 작게, 기울임 지문과 구분되도록 바로 세워서 그린다
const CAP_DICE_FONT = '11px "Segoe UI","Noto Sans KR",sans-serif';

class CaptureEditor {
  constructor(hooks) {
    this.hooks = hooks; // { captureSelection, bgCropEditor, gifExporter }
    this.capBgColor = '#000000'; // CCFOLIA 채팅 배경 기본값(검정)에 맞춤
    this.capBgImage = null; // HTMLImageElement | null
    this.capBgOffsetX = 0.5; this.capBgOffsetY = 0.5; // 배경 이미지 위치 (0~1, object-position 방식)
    this.capBgZoom = 1; // 배경 이미지 확대/축소 배율 (1 = 캡처 영역을 딱 채우는 기본 크기)
    this.capTextColor = '#ffffff'; // CCFOLIA 채팅 글씨색 기본값(하양)에 맞춤
    this.capRoomTitle = '';
    this.capShowRoomTitle = true;
    this.capEditorToastTimer = null;
    this.bgPalette = []; // 즐겨찾기 배경색 (최대 5개, 방 무관하게 전역으로 저장)
    chrome.storage.local.get({ capture_bg_palette: [] }, d => { this.bgPalette = d.capture_bg_palette; });
  }

  // ── 미리보기/편집 모달 ─────────────────────────────────────────
  ensureCaptureEditor() {
    if (document.getElementById('ccf-capeditor')) return;
    const el = document.createElement('div');
    el.id = 'ccf-capeditor';
    el.innerHTML = `
      <div id="ccf-capeditor-panel">
        <div id="ccf-capeditor-head"><span>장면 캡처 미리보기</span></div>
        <div id="ccf-capeditor-body">
          <div id="ccf-cap-canvas-wrap"><canvas id="ccf-cap-canvas"></canvas></div>
          <div id="ccf-capeditor-controls">
            <div class="ccf-cap-field">
              <label>배경색</label>
              <div class="ccf-cap-bgcolor-row">
                <input type="color" id="ccf-cap-bgcolor" value="#000000">
                <input type="text" id="ccf-cap-bgcolor-hex" value="#000000" placeholder="#ffffff" maxlength="7" spellcheck="false">
              </div>
              <div class="ccf-cap-bgpalette" id="ccf-cap-bgpalette"></div>
            </div>
            <div class="ccf-cap-field">
              <label>배경 이미지</label>
              <input type="file" id="ccf-cap-bgimage" accept="image/*">
              <div class="ccf-cap-bgimage-btns">
                <button id="ccf-cap-bgimage-adjust">위치·크기 조절</button>
                <button id="ccf-cap-bgimage-clear">이미지 제거</button>
              </div>
            </div>
            <div class="ccf-cap-field">
              <label>글자색</label>
              <div class="ccf-cap-textbtns">
                <button data-textcolor="#111111">검정</button>
                <button data-textcolor="#ffffff" class="active">하양</button>
              </div>
            </div>
            <div class="ccf-cap-field">
              <label>방 제목</label>
              <div class="ccf-cap-textbtns">
                <button id="ccf-cap-roomtitle-on" class="active">표시</button>
                <button id="ccf-cap-roomtitle-off">숨김</button>
              </div>
            </div>
            <div class="ccf-cap-actions">
              <button id="ccf-cap-save" class="primary">저장</button>
              <button id="ccf-cap-copy">복사</button>
              <button id="ccf-cap-close">닫기</button>
              <span style="font-size:9px;color:#7a7a7a;line-height:1.4">움짤(GIF) 아바타가 있으면 저장 시 움직이는 GIF로 저장됩니다. 복사는 정지 이미지로 처리됩니다.</span>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    el.querySelector('#ccf-cap-bgcolor').addEventListener('input', e => {
      this.applyBgColor(el, e.target.value);
    });
    el.querySelector('#ccf-cap-bgcolor-hex').addEventListener('input', e => {
      let v = e.target.value.trim();
      if (v && !v.startsWith('#')) v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) this.applyBgColor(el, v.toLowerCase());
    });
    this.renderBgPalette(el);
    el.querySelector('#ccf-cap-bgimage').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => this.hooks.bgCropEditor.openBgCropStage(img); // 위치/크기를 정하고 '적용'을 눌러야 실제로 반영된다
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    el.querySelector('#ccf-cap-bgimage-adjust').addEventListener('click', () => {
      if (!this.capBgImage) { this.showCapEditorToast('먼저 배경 이미지를 선택해주세요'); return; }
      this.hooks.bgCropEditor.openBgCropStage(this.capBgImage, { offsetX: this.capBgOffsetX, offsetY: this.capBgOffsetY, zoom: this.capBgZoom });
    });
    el.querySelector('#ccf-cap-bgimage-clear').addEventListener('click', () => {
      this.capBgImage = null;
      this.capBgOffsetX = 0.5; this.capBgOffsetY = 0.5; this.capBgZoom = 1;
      el.querySelector('#ccf-cap-bgimage').value = '';
      this.drawCaptureCanvas();
    });

    el.querySelectorAll('.ccf-cap-textbtns button[data-textcolor]').forEach(b => {
      b.addEventListener('click', () => {
        this.capTextColor = b.dataset.textcolor;
        el.querySelectorAll('.ccf-cap-textbtns button[data-textcolor]').forEach(x => x.classList.toggle('active', x === b));
        this.drawCaptureCanvas();
      });
    });
    el.querySelector('#ccf-cap-roomtitle-on').addEventListener('click', () => {
      this.capShowRoomTitle = true;
      el.querySelector('#ccf-cap-roomtitle-on').classList.add('active');
      el.querySelector('#ccf-cap-roomtitle-off').classList.remove('active');
      this.drawCaptureCanvas();
    });
    el.querySelector('#ccf-cap-roomtitle-off').addEventListener('click', () => {
      this.capShowRoomTitle = false;
      el.querySelector('#ccf-cap-roomtitle-off').classList.add('active');
      el.querySelector('#ccf-cap-roomtitle-on').classList.remove('active');
      this.drawCaptureCanvas();
    });
    el.querySelector('#ccf-cap-close').addEventListener('click', () => {
      el.classList.remove('show');
      el.querySelectorAll('.ccf-cap-gif-overlay').forEach(o => o.remove());
    });
    el.querySelector('#ccf-cap-save').addEventListener('click', () => this.saveCaptureCanvas());
    el.querySelector('#ccf-cap-copy').addEventListener('click', () => this.copyCaptureCanvas());
  }

  openCaptureEditor() {
    if (this.hooks.captureSelection.captureSelections.size === 0) { showFloatToast('선택된 메시지가 없습니다', 'error'); return; }
    this.ensureCaptureEditor();
    this.capRoomTitle = getRoomTitle();
    document.getElementById('ccf-capeditor').classList.add('show');
    this.drawCaptureCanvas();
  }

  // 배경색 적용 지점을 하나로 모아서, 색 피커/헥스 입력창/즐겨찾기 팔레트
  // 세 군데 중 어디서 바꾸든 나머지 두 곳도 항상 같은 값으로 맞춰지게 한다.
  applyBgColor(el, color) {
    this.capBgColor = color;
    el.querySelector('#ccf-cap-bgcolor').value = color;
    el.querySelector('#ccf-cap-bgcolor-hex').value = color;
    this.updatePaletteActiveState(el);
    this.drawCaptureCanvas();
  }

  // 팔레트 칸을 통째로 다시 그리지 않고 class만 토글한다 — class(속성) 변경은
  // document.body를 감시하는 캐릭터 패널 옵저버가 반응하지 않는 종류라 더 가볍다.
  updatePaletteActiveState(el) {
    const wrap = el.querySelector('#ccf-cap-bgpalette');
    if (!wrap) return;
    wrap.querySelectorAll('.ccf-cap-swatch').forEach(sw => {
      sw.classList.toggle('active', sw.dataset.color === this.capBgColor);
    });
  }

  // ── 즐겨찾기 배경색 (최대 5개) ─────────────────────────────────
  saveBgPalette() {
    chrome.storage.local.set({ capture_bg_palette: this.bgPalette });
  }

  renderBgPalette(el) {
    const wrap = el.querySelector('#ccf-cap-bgpalette');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const color = this.bgPalette[i];
      const sw = document.createElement('button');
      sw.type = 'button';
      if (color) {
        sw.className = 'ccf-cap-swatch';
        sw.dataset.color = color;
        sw.style.background = color;
        sw.title = '클릭하면 이 색을 배경색으로 적용';
        sw.addEventListener('click', () => this.applyBgColor(el, color));
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'ccf-cap-swatch-del';
        del.title = '즐겨찾기에서 삭제';
        del.innerHTML = ICONS.close;
        del.addEventListener('click', e => {
          e.stopPropagation();
          this.bgPalette.splice(i, 1);
          this.saveBgPalette();
          this.renderBgPalette(el);
        });
        sw.appendChild(del);
      } else {
        sw.className = 'ccf-cap-swatch empty';
        sw.innerHTML = ICONS.plus;
        sw.title = '현재 배경색을 즐겨찾기에 저장';
        sw.addEventListener('click', () => {
          if (this.bgPalette.includes(this.capBgColor)) { this.showCapEditorToast('이미 저장된 색상입니다'); return; }
          this.bgPalette.push(this.capBgColor);
          this.saveBgPalette();
          this.renderBgPalette(el);
        });
      }
      wrap.appendChild(sw);
    }
    this.updatePaletteActiveState(el);
  }

  // 사용자가 메시지에 직접 넣은 줄바꿈(\n)을 먼저 하드 브레이크로 살려두고, 그 각 줄 안에서만
  // 폭 기준으로 자동 줄바꿈한다 — canvas fillText는 \n을 줄바꿈으로 해석하지 않고 그냥 폭 있는
  // 문자처럼 그리기 때문에(그대로 두면 들여쓰기/줄바꿈이 다 뭉개져서 한 줄로 붙어 보인다),
  // \n을 여기서 직접 걸러내야 한다.
  wrapCanvasText(ctx, text, maxWidth) {
    const lines = [];
    for (const rawLine of text.split('\n')) {
      let line = '';
      for (const ch of rawLine) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      lines.push(line); // 빈 줄(연속 줄바꿈)도 그대로 살린다
    }
    return lines;
  }

  // CSS object-fit:cover 와 동일한 방식으로 비율을 유지한 채 잘라서 그린다 (비율 무시하고
  // 늘려 그리면 사진이 찌그러져 보이므로). 얼굴은 보통 위쪽에 있어 top 기준으로 자른다.
  drawCoverImage(ctx, img, dx, dy, dw, dh) {
    const srcRatio = img.width / img.height;
    const dstRatio = dw / dh;
    let sx, sy, sw, sh;
    if (srcRatio > dstRatio) {
      sh = img.height;
      sw = sh * dstRatio;
      sx = (img.width - sw) / 2;
      sy = 0;
    } else {
      sw = img.width;
      sh = sw / dstRatio;
      sx = 0;
      sy = 0;
    }
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  loadImageSafe(src) {
    return new Promise(resolve => {
      if (!src) return resolve(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        // CDN이 CORS 헤더를 안 주면 crossOrigin 요청 자체가 실패한다 —
        // 미리보기라도 보이도록 crossOrigin 없이 재시도 (이 경우 최종 저장 시 캔버스가
        // 오염될 수 있는데, 그건 saveCaptureCanvas의 폴백에서 별도로 처리한다)
        const plain = new Image();
        plain.onload = () => resolve(plain);
        plain.onerror = () => resolve(null);
        plain.src = src;
      };
      img.src = src;
    });
  }

  // 선택된 메시지를 지금 정렬 모드(시간순/클릭순) 기준으로 정렬 — 미리보기와 GIF 저장
  // 파이프라인이 항상 같은 순서를 쓰도록 공유한다.
  sortCaptureItems() {
    const captureSelection = this.hooks.captureSelection;
    return [...captureSelection.captureSelections.values()].sort((a, b) => {
      if (captureSelection.captureOrderMode === 'click') return a.clickOrder - b.clickOrder;
      if (a.timeOrder !== null && b.timeOrder !== null && a.timeOrder !== b.timeOrder) {
        return a.timeOrder - b.timeOrder;
      }
      return a.posOrder - b.posOrder;
    });
  }

  // 텍스트 줄바꿈 계산 — 정적 미리보기/GIF 프레임 합성 둘 다 재사용(ctx는 측정에만 쓰임)
  computeCaptureLayout(ctx, items) {
    const contentWidth = CAP_WIDTH - CAP_PADDING * 2;
    const textMaxWidth = contentWidth - CAP_AVATAR - 10;
    return items.map(it => {
      ctx.font = '13px "Segoe UI","Noto Sans KR",sans-serif';
      const lines = [];
      it.segments.forEach(seg => {
        ctx.font = seg.type === 'dice' ? CAP_DICE_FONT : '13px "Segoe UI","Noto Sans KR",sans-serif';
        this.wrapCanvasText(ctx, seg.text, textMaxWidth).forEach(l => lines.push({ type: seg.type, text: l }));
      });
      const height = Math.max(22 + lines.length * 19 + 16, CAP_AVATAR + 16);
      return { it, lines, height };
    });
  }

  computeCaptureHeight(laidOut) {
    const titleSpace = (this.capShowRoomTitle && this.capRoomTitle) ? 24 : 0;
    return Math.max(CAP_PADDING * 2 + laidOut.reduce((s, l) => s + l.height, 0) + titleSpace, 120);
  }

  // 카드 한 장(배경+아바타+텍스트+방 제목)을 그린다 — 정적 미리보기와 GIF의 각 프레임이 공유.
  // avatarSources[i]는 Image든 캔버스든 CanvasImageSource이기만 하면 된다(GIF 프레임 합성용).
  renderCaptureFrame(ctx, logicalHeight, laidOut, avatarSources) {
    if (this.capBgImage) {
      // 확대/축소로 이미지가 캔버스를 다 못 채우면 남는 여백은 배경색으로 채운다
      ctx.fillStyle = this.capBgColor;
      ctx.fillRect(0, 0, CAP_WIDTH, logicalHeight);
      drawZoomedCoverBg(ctx, this.capBgImage, CAP_WIDTH, logicalHeight, this.capBgOffsetX, this.capBgOffsetY, this.capBgZoom);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, CAP_WIDTH, logicalHeight);
    } else {
      ctx.fillStyle = this.capBgColor;
      ctx.fillRect(0, 0, CAP_WIDTH, logicalHeight);
    }

    const textX = CAP_PADDING + CAP_AVATAR + 10;
    let y = CAP_PADDING;
    laidOut.forEach((block, i) => {
      const { it, lines, height } = block;
      const avatarImg = avatarSources[i];
      const cx = CAP_PADDING + CAP_AVATAR / 2, cy = y + CAP_AVATAR / 2;

      if (avatarImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, CAP_AVATAR / 2, 0, Math.PI * 2);
        ctx.clip();
        this.drawCoverImage(ctx, avatarImg, CAP_PADDING, y, CAP_AVATAR, CAP_AVATAR);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.beginPath();
        ctx.arc(cx, cy, CAP_AVATAR / 2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.textBaseline = 'top';
      ctx.globalAlpha = 1;
      ctx.font = 'bold 14px "Segoe UI","Noto Sans KR",sans-serif';
      ctx.fillStyle = this.capTextColor;
      ctx.fillText(it.name, textX, y);

      let ly = y + 22;
      lines.forEach(line => {
        ctx.font = line.type === 'dice' ? CAP_DICE_FONT
          : line.type === 'action' ? 'italic 12px "Segoe UI","Noto Sans KR",sans-serif'
          : '13px "Segoe UI","Noto Sans KR",sans-serif';
        ctx.globalAlpha = line.type === 'dialogue' ? 1 : 0.6;
        ctx.fillStyle = this.capTextColor;
        ctx.fillText(line.text, textX, ly);
        ly += 19;
      });
      ctx.globalAlpha = 1;

      y += height;
    });

    if (this.capShowRoomTitle && this.capRoomTitle) {
      ctx.font = '11px "Segoe UI","Noto Sans KR",sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = this.capTextColor;
      ctx.fillText(this.capRoomTitle, CAP_WIDTH - CAP_PADDING, logicalHeight - 8);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.globalAlpha = 1;
    }
  }

  async drawCaptureCanvas() {
    const canvas = document.getElementById('ccf-cap-canvas');
    if (!canvas) return;
    const items = this.sortCaptureItems();
    const avatarImgs = await Promise.all(items.map(it => this.loadImageSafe(it.faceImg)));
    if (!document.getElementById('ccf-cap-canvas')) return; // 모달이 닫혔으면 중단

    const ctx = canvas.getContext('2d');
    const laidOut = this.computeCaptureLayout(ctx, items);
    const logicalHeight = this.computeCaptureHeight(laidOut);

    // 내부 해상도는 논리 크기의 CAP_SCALE배로 잡고, 그 뒤로는 ctx.scale로 한 번에 키워서
    // 그리므로 renderCaptureFrame은 그대로 CAP_WIDTH 등 논리 좌표를 쓰면 된다.
    canvas.width = CAP_WIDTH * CAP_SCALE;
    canvas.height = logicalHeight * CAP_SCALE;
    ctx.scale(CAP_SCALE, CAP_SCALE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    this.renderCaptureFrame(ctx, logicalHeight, laidOut, avatarImgs);
    this.hooks.gifExporter.updateGifOverlays(canvas, laidOut);
  }

  // ── 저장 / 복사 ─────────────────────────────────────────────────
  // 편집창(전체화면 모달) 안에서 하는 동작이라, 어디 있을지 모르는 플로팅 패널 토스트 대신
  // 편집창 위에 바로 뜨는 전용 토스트를 쓴다.
  showCapEditorToast(msg) {
    let t = document.getElementById('ccf-cap-editor-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'ccf-cap-editor-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.capEditorToastTimer);
    this.capEditorToastTimer = setTimeout(() => t.classList.remove('show'), 2500);
  }

  downloadCanvasBlob(canvas) {
    return new Promise(resolve => {
      try {
        canvas.toBlob(blob => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    });
  }

  // CORS로 캔버스가 오염됐을 가능성 → 스탠딩 이미지 없이 재렌더링(저장/복사 둘 다 사용)
  async clearFaceImagesAndRedraw() {
    this.hooks.captureSelection.captureSelections.forEach(it => { it.faceImg = null; });
    await this.drawCaptureCanvas();
  }

  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async saveCaptureCanvas() {
    const saveBtn = document.getElementById('ccf-cap-save');
    if (saveBtn) saveBtn.disabled = true;
    try {
      const gifFlags = await Promise.all(
        [...this.hooks.captureSelection.captureSelections.values()].map(it => this.hooks.gifExporter.checkGifMagic(it.faceImg))
      );
      if (gifFlags.some(Boolean)) {
        this.showCapEditorToast('GIF 만드는 중...');
        try {
          const gifBlob = await this.hooks.gifExporter.buildAnimatedGifBlob();
          if (gifBlob) {
            this.downloadBlob(gifBlob, `ccfolia_capture_${Date.now()}.gif`);
            this.showCapEditorToast('애니메이션 GIF로 저장됨');
            return;
          }
        } catch {
          // 실패하면 조용히 아래 정지 PNG 경로로 폴백(예: CORS로 원본 GIF를 못 받아온 경우)
        }
      }

      // 움짤이 없거나(가장 흔한 경우), 위에서 실패했을 때의 정지 PNG 저장
      const canvas = document.getElementById('ccf-cap-canvas');
      if (!canvas) return;
      let blob = await this.downloadCanvasBlob(canvas);
      let note = '';

      if (!blob) {
        await this.clearFaceImagesAndRedraw();
        blob = await this.downloadCanvasBlob(canvas);
        note = ' (스탠딩 이미지 제외)';
      }

      if (!blob) {
        this.showCapEditorToast('이미지 저장 실패');
        return;
      }

      this.downloadBlob(blob, `ccfolia_capture_${Date.now()}.png`);
      this.showCapEditorToast(`이미지 저장됨${note}`);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async copyCaptureCanvas() {
    const canvas = document.getElementById('ccf-cap-canvas');
    if (!canvas) return;
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      this.showCapEditorToast('이 브라우저에서는 이미지 복사를 지원하지 않습니다');
      return;
    }

    const tryCopy = () => navigator.clipboard.write([
      new ClipboardItem({
        'image/png': new Promise((resolve, reject) => {
          canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('toBlob failed')), 'image/png');
        }),
      }),
    ]);

    try {
      await tryCopy();
      this.showCapEditorToast('복사되었습니다. Ctrl+V로 붙여넣기 하세요');
    } catch {
      try {
        // CORS로 캔버스가 오염됐을 가능성 → 스탠딩 이미지 없이 재렌더링 후 재시도
        await this.clearFaceImagesAndRedraw();
        await tryCopy();
        this.showCapEditorToast('스탠딩 이미지는 제외하고 복사했습니다. Ctrl+V로 붙여넣기 하세요');
      } catch {
        this.showCapEditorToast('이미지 복사 실패');
      }
    }
  }
}
