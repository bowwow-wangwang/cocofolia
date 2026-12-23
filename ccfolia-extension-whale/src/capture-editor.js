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

function getCaptureLineFont(type) {
  if (type === 'dice') return CAP_DICE_FONT;
  if (type === 'action') return 'italic 12px "Segoe UI","Noto Sans KR",sans-serif';
  return '13px "Segoe UI","Noto Sans KR",sans-serif';
}
const CAP_NAME_FONT = 'bold 14px "Segoe UI","Noto Sans KR",sans-serif';
// 가림 박스 색 — 검은 배경과 흰 배경 어느 쪽에서도 보이는 불투명 회색
const CAP_MASK_COLOR = '#6b6b6b';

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
    this.maskMode = false; // 가리기 모드 — 켜져 있으면 미리보기에서 누른 곳을 가린다
    this.maskTargets = []; // 지금 미리보기에서 누를 수 있는 영역들 (논리 좌표)
    this.maskLines = []; // 드래그로 가릴 수 있는 대사 줄들 (위에서 아래 순서)
    this.maskDrag = null;
    this.drawSeq = 0;
    this.drawing = null; // 진행 중인 미리보기 그리기 (저장/복사가 끝까지 기다린다)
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
            <div class="ccf-cap-field">
              <label>가리기</label>
              <div class="ccf-cap-textbtns">
                <button id="ccf-cap-mask-toggle">가리기 시작</button>
                <button id="ccf-cap-mask-clear">모두 해제</button>
              </div>
              <span id="ccf-cap-mask-hint" hidden>미리보기에서 프로필, 이름, 단어를 누르면 가려지고 다시 누르면 풀립니다. 대사를 누른 채 끌면 끈 곳까지 이어서 가려집니다. 프로필과 이름은 그 캐릭터의 모든 대사에 적용됩니다.</span>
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
    el.querySelector('#ccf-cap-mask-toggle').addEventListener('click', () => this.setMaskMode(!this.maskMode));
    el.querySelector('#ccf-cap-mask-clear').addEventListener('click', () => {
      this.hooks.captureSelection.clearMasks();
      this.drawCaptureCanvas();
    });
    const canvas = el.querySelector('#ccf-cap-canvas');
    canvas.addEventListener('pointerdown', e => this.startMaskDrag(e));
    canvas.addEventListener('pointermove', e => {
      if (this.maskDrag) this.moveMaskDrag(e);
      else this.showMaskHover(this.findMaskTarget(this.toCanvasPoint(e)));
    });
    canvas.addEventListener('pointerup', e => this.endMaskDrag(e));
    canvas.addEventListener('pointercancel', () => this.cancelMaskDrag());
    canvas.addEventListener('pointerleave', () => { if (!this.maskDrag) this.showMaskHover(null); });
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
    this.setMaskMode(false);
  }

  // ── 가리기 ────────────────────────────────────────────────────
  // 흐림 처리는 원래 글자를 알아볼 수 있는 경우가 있어, 가린 내용은 아예 그리지 않고 박스만 그린다.
  setMaskMode(on) {
    this.maskMode = on;
    const btn = document.getElementById('ccf-cap-mask-toggle');
    btn.textContent = on ? '가리기 끝내기' : '가리기 시작';
    btn.classList.toggle('active', on);
    document.getElementById('ccf-cap-mask-hint').hidden = !on;
    // 긴 캡처는 화면에 맞춰 작게 보이므로, 가리는 동안은 누르기 쉽게 원래 크기로 키우고 스크롤한다
    document.getElementById('ccf-cap-canvas-wrap').classList.toggle('masking', on);
    this.cancelMaskDrag();
    this.drawCaptureCanvas();
  }

  // 줄 안에서 가려진 구간 [시작, 끝)들. 겹치거나 맞닿은 구간은 하나로 합쳐 박스가 끊기지 않게 한다.
  getMaskedSpans(it, line) {
    const spans = it.maskRanges
      .filter(r => r.seg === line.seg)
      .map(r => [Math.max(r.start - line.start, 0), Math.min(r.end - line.start, line.text.length)])
      .filter(([a, b]) => a < b)
      .sort((p, q) => p[0] - q[0]);
    const merged = [];
    spans.forEach(([a, b]) => {
      const last = merged[merged.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    });
    return merged;
  }

  // 두 줄이 같은 드래그로 가려졌으면 줄 사이 틈도 메운다
  isMaskJoined(it, line, next) {
    if (!next) return false;
    const groups = l => it.maskRanges
      .filter(r => r.seg === l.seg && r.start < l.start + l.text.length && r.end > l.start).map(r => r.group);
    const nextGroups = groups(next);
    return groups(line).some(g => nextGroups.includes(g));
  }

  computeMaskTargets(ctx, laidOut) {
    const { maskedAvatars, maskedNames } = this.hooks.captureSelection;
    const textX = CAP_PADDING + CAP_AVATAR + 10;
    const targets = [];
    this.maskLines = [];
    let y = CAP_PADDING;
    laidOut.forEach(({ it, lines, height }) => {
      targets.push({ x: CAP_PADDING, y, w: CAP_AVATAR, h: CAP_AVATAR, round: true, set: maskedAvatars, key: it.speaker });
      ctx.font = CAP_NAME_FONT;
      targets.push({ x: textX, y: y - 2, w: ctx.measureText(it.name).width, h: 18, set: maskedNames, key: it.speaker });
      lines.forEach((line, i) => {
        ctx.font = getCaptureLineFont(line.type);
        // 글자 경계마다의 x 위치. 이모지처럼 여러 코드로 된 글자가 반으로 잘리지 않게 글자 단위로 나눈다.
        const stops = [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(line.text)].map(g => g.index);
        stops.push(line.text.length);
        const xs = stops.map(s => textX + ctx.measureText(line.text.slice(0, s)).width);
        this.maskLines.push({ it, line, y: y + 20 + i * 19, stops, xs });
      });
      y += height;
    });
    return targets;
  }

  toCanvasPoint(e) {
    const r = document.getElementById('ccf-cap-canvas').getBoundingClientRect();
    const scale = CAP_WIDTH / r.width;
    return { x: (e.clientX - r.left) * scale, y: (e.clientY - r.top) * scale };
  }

  // 누른 곳에 있는 것: 프로필/이름이면 { set, key }, 대사면 단어 또는 이미 가려진 범위 { text }
  findMaskTarget({ x, y }) {
    if (!this.maskMode) return null;
    const target = this.maskTargets.find(t => x >= t.x - 1 && x <= t.x + t.w + 1 && y >= t.y && y <= t.y + t.h);
    if (target) return { ...target, boxes: [target] };
    const index = this.maskLines.findIndex(l => y >= l.y && y < l.y + 19);
    if (index < 0) return null;
    const { it, line } = this.maskLines[index];
    const pos = this.getMaskPosition({ x, y });
    if (pos.from === pos.to) return null; // 글자가 없는 여백
    const at = line.start + pos.from;
    const masked = it.maskRanges.filter(r => r.seg === line.seg && r.start <= at && r.end > at).map(r => r.group);
    if (masked.length) {
      const parts = this.maskLines.flatMap(l => l.it.maskRanges
        .filter(r => masked.includes(r.group) && r.seg === l.line.seg)
        .map(r => ({ row: l, from: Math.max(r.start - l.line.start, 0), to: Math.min(r.end - l.line.start, l.line.text.length) })))
        .filter(p => p.from < p.to);
      return { groups: masked, boxes: this.getPartBoxes(parts) };
    }
    // 긴 단어는 줄바꿈으로 나뉘어도 양쪽 줄이 함께 가려진다
    const word = [...it.segments[line.seg].text.matchAll(/\S+/g)].find(m => m.index <= at && m.index + m[0].length > at);
    if (!word) return null;
    const range = { seg: line.seg, start: word.index, end: word.index + word[0].length };
    const parts = this.maskLines
      .filter(l => l.it === it && l.line.seg === range.seg)
      .map(l => ({ row: l, from: Math.max(range.start - l.line.start, 0), to: Math.min(range.end - l.line.start, l.line.text.length) }))
      .filter(p => p.from < p.to);
    return { parts, boxes: this.getPartBoxes(parts) };
  }

  // 좌표에서 가장 가까운 줄과 그 아래 글자. 글 앞뒤 여백이면 from === to 인 경계 위치를 준다.
  getMaskPosition({ x, y }) {
    let row = this.maskLines.findIndex(l => y < l.y + 19);
    if (row < 0) row = this.maskLines.length - 1;
    const { stops, xs, y: top } = this.maskLines[row];
    const end = stops[stops.length - 1];
    if (y >= top + 19) return { row, from: end, to: end };
    // 이름이나 메시지 사이 여백에 있으면 그 줄의 맨 앞으로 본다
    if (y < top || x < xs[0]) return { row, from: 0, to: 0 };
    const i = xs.findIndex((left, k) => k < xs.length - 1 && x < xs[k + 1]);
    if (i < 0) return { row, from: end, to: end };
    return { row, from: stops[i], to: stops[i + 1] };
  }

  // 두 위치 사이의 모든 글자를 줄별 조각으로
  getDragParts(a, b) {
    const [first, last] = a.row <= b.row ? [a, b] : [b, a];
    const parts = [];
    for (let i = first.row; i <= last.row; i++) {
      const row = this.maskLines[i];
      const same = first.row === last.row;
      const from = same ? Math.min(a.from, b.from) : i === first.row ? first.from : 0;
      const to = same ? Math.max(a.to, b.to) : i === last.row ? last.to : row.line.text.length;
      if (from < to) parts.push({ row, from, to });
    }
    return parts;
  }

  getPartBoxes(parts) {
    return parts.map(({ row, from, to }) => {
      const x = row.xs[row.stops.findIndex(s => s >= from)];
      return { x, y: row.y, w: row.xs[row.stops.findIndex(s => s >= to)] - x, h: 19 };
    });
  }

  addTextMask(parts) {
    const group = Symbol('mask');
    parts.forEach(({ row: { it, line }, from, to }) => {
      it.maskRanges.push({ seg: line.seg, start: line.start + from, end: line.start + to, group });
    });
  }

  startMaskDrag(e) {
    if (!this.maskMode || e.button !== 0 || this.maskDrag) return;
    e.preventDefault();
    const point = this.toCanvasPoint(e);
    const onText = this.maskLines.some(l => point.y >= l.y && point.y < l.y + 19) && point.x >= CAP_PADDING + CAP_AVATAR;
    this.maskDrag = {
      target: this.findMaskTarget(point),
      anchor: onText ? this.getMaskPosition(point) : null, // 프로필/이름에서 시작하면 드래그로 가리지 않는다
      startX: e.clientX, startY: e.clientY, last: e, moved: false, parts: [],
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  moveMaskDrag(e) {
    const d = this.maskDrag;
    d.last = e;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      d.moved = true;
      if (d.anchor) this.autoScrollMaskDrag();
    }
    this.updateMaskDrag();
  }

  updateMaskDrag() {
    const d = this.maskDrag;
    if (!d.anchor) return;
    d.parts = this.getDragParts(d.anchor, this.getMaskPosition(this.toCanvasPoint(d.last)));
    this.showMaskHover({ boxes: this.getPartBoxes(d.parts), dragging: true });
  }

  // 긴 캡처에서 위아래 끝까지 끌면 미리보기를 함께 스크롤한다
  autoScrollMaskDrag() {
    const d = this.maskDrag;
    const wrap = document.getElementById('ccf-cap-canvas-wrap');
    const step = () => {
      if (this.maskDrag !== d) return;
      const r = wrap.getBoundingClientRect();
      const before = wrap.scrollTop;
      if (d.last.clientY < r.top + 24) wrap.scrollTop -= 8;
      else if (d.last.clientY > r.bottom - 24) wrap.scrollTop += 8;
      if (wrap.scrollTop !== before) this.updateMaskDrag();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  endMaskDrag(e) {
    const d = this.maskDrag;
    if (!d) return;
    if (d.moved) {
      d.last = e;
      this.updateMaskDrag();
      if (d.parts.length) this.addTextMask(d.parts);
    } else if (d.target) {
      const { set, key, groups, parts } = d.target;
      if (set) { if (!set.delete(key)) set.add(key); }
      else if (groups) {
        this.maskLines.forEach(({ it }) => {
          for (let i = it.maskRanges.length - 1; i >= 0; i--) {
            if (groups.includes(it.maskRanges[i].group)) it.maskRanges.splice(i, 1);
          }
        });
      } else this.addTextMask(parts);
    }
    this.cancelMaskDrag();
    this.drawCaptureCanvas();
  }

  cancelMaskDrag() {
    this.maskDrag = null;
    this.showMaskHover(null);
  }

  showMaskHover(t) {
    const canvas = document.getElementById('ccf-cap-canvas');
    const wrap = document.getElementById('ccf-cap-canvas-wrap');
    wrap.querySelectorAll('.ccf-cap-mask-hover').forEach(h => h.remove());
    canvas.style.cursor = t ? 'pointer' : '';
    if (!t) return;
    const s = canvas.offsetWidth / CAP_WIDTH;
    t.boxes.forEach(b => {
      const hover = document.createElement('div');
      hover.className = 'ccf-cap-mask-hover' + (t.dragging ? ' dragging' : '');
      hover.style.left = `${canvas.offsetLeft + b.x * s}px`;
      hover.style.top = `${canvas.offsetTop + b.y * s}px`;
      hover.style.width = `${b.w * s}px`;
      hover.style.height = `${b.h * s}px`;
      if (b.round) hover.style.borderRadius = '50%';
      wrap.appendChild(hover);
    });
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
    }).map(it => captureSelection.maskedAvatars.has(it.speaker) ? { ...it, faceImg: null } : it); // 가린 프로필은 이미지를 아예 쓰지 않는다(GIF 포함)
  }

  // 텍스트 줄바꿈 계산 — 정적 미리보기/GIF 프레임 합성 둘 다 재사용(ctx는 측정에만 쓰임)
  computeCaptureLayout(ctx, items) {
    const contentWidth = CAP_WIDTH - CAP_PADDING * 2;
    const textMaxWidth = contentWidth - CAP_AVATAR - 10;
    return items.map(it => {
      ctx.font = '13px "Segoe UI","Noto Sans KR",sans-serif';
      const lines = [];
      it.segments.forEach((seg, segIndex) => {
        ctx.font = seg.type === 'dice' ? CAP_DICE_FONT : '13px "Segoe UI","Noto Sans KR",sans-serif';
        // start: 이 줄이 세그먼트 글의 몇 번째 글자부터인지 (가린 단어의 위치를 찾는 데 쓴다)
        let start = 0;
        seg.text.split('\n').forEach(raw => {
          this.wrapCanvasText(ctx, raw, textMaxWidth).forEach(l => {
            lines.push({ type: seg.type, text: l, seg: segIndex, start });
            start += l.length;
          });
          start += 1; // 줄바꿈 문자
        });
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

      const { maskedAvatars, maskedNames } = this.hooks.captureSelection;
      if (maskedAvatars.has(it.speaker)) {
        ctx.fillStyle = CAP_MASK_COLOR;
        ctx.beginPath();
        ctx.arc(cx, cy, CAP_AVATAR / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (avatarImg) {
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
      ctx.font = CAP_NAME_FONT;
      if (maskedNames.has(it.speaker)) {
        ctx.fillStyle = CAP_MASK_COLOR;
        ctx.fillRect(textX, y - 2, ctx.measureText(it.name).width, 18);
      } else {
        ctx.fillStyle = this.capTextColor;
        ctx.fillText(it.name, textX, y);
      }

      let ly = y + 22;
      lines.forEach((line, lineIndex) => {
        ctx.font = getCaptureLineFont(line.type);
        ctx.globalAlpha = line.type === 'dialogue' ? 1 : 0.6;
        ctx.fillStyle = this.capTextColor;
        let done = 0;
        const drawText = to => {
          if (to > done) ctx.fillText(line.text.slice(done, to), textX + ctx.measureText(line.text.slice(0, done)).width, ly);
        };
        this.getMaskedSpans(it, line).forEach(([a, b]) => {
          drawText(a);
          const x = ctx.measureText(line.text.slice(0, a)).width;
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.fillStyle = CAP_MASK_COLOR;
          // 글자 윗부분이 ly보다 조금 위로 나오므로 박스도 2px 올린다 (아랫줄 글자를 덮지 않게)
          ctx.fillRect(textX + x, ly - 2, ctx.measureText(line.text.slice(0, b)).width - x, this.isMaskJoined(it, line, lines[lineIndex + 1]) ? 19 : 17);
          ctx.restore();
          done = b;
        });
        drawText(line.text.length);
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

  drawCaptureCanvas() {
    this.drawing = this.drawCaptureCanvasNow(++this.drawSeq);
    return this.drawing;
  }

  async drawCaptureCanvasNow(seq) {
    const canvas = document.getElementById('ccf-cap-canvas');
    if (!canvas) return;
    const items = this.sortCaptureItems();
    const avatarImgs = await Promise.all(items.map(it => this.loadImageSafe(it.faceImg)));
    if (seq !== this.drawSeq) return; // 이미지를 불러오는 사이 더 새로운 그리기가 시작됨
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
    this.maskTargets = this.computeMaskTargets(ctx, laidOut);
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
      await this.drawing; // 방금 누른 가리기가 반영되기 전에 저장되지 않게 한다
      const gifFlags = await Promise.all(
        this.sortCaptureItems().map(it => this.hooks.gifExporter.checkGifMagic(it.faceImg))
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

    await this.drawing; // 방금 누른 가리기가 반영되기 전에 복사되지 않게 한다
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
