// ============================================================
// CCFOLIA 캐릭터 매니저 — manager.js (별도 창 UI)
// ============================================================
"use strict";

// ── 상태 ────────────────────────────────────────────────────
let state = {
  roomId: null,
  characters: [],
  folders: [],
  activeChar: null,
  activeSubChar: null,
  search: "",
  rooms: {}, // { roomId: { characters, folders, activeChar } }
  captureActive: false,
  captureCount: 0,
  captureOrderMode: "time",
  autofillEnabled: true,
};

let draggingCharId = null;
let toastTimer = null;

// ── 커스텀 색상 테마 적용 ──────────────────────────────────────
loadAndApplyTheme();
watchThemeChanges();

// ── DOM ─────────────────────────────────────────────────────
const $charList   = document.getElementById("char-list");
const $subList    = document.getElementById("sub-list");
const $subHeader  = document.getElementById("sub-header");
const $roomLabel  = document.getElementById("room-label");
const $search     = document.getElementById("search-input");
const $toast      = document.getElementById("toast");
const $loading    = document.getElementById("loading-overlay");
const $loadingTxt = document.getElementById("loading-text");
const $imgOverlay = document.getElementById("img-overlay");
const $imgEl      = document.getElementById("img-overlay-img");
const $imgLabel   = document.getElementById("img-overlay-label");
const $btnCapture   = document.getElementById("btn-capture");
const $captureBar   = document.getElementById("capture-bar");
const $capCount     = document.getElementById("cap-count");
const $capOrderTime  = document.getElementById("cap-order-time");
const $capOrderClick = document.getElementById("cap-order-click");
const $btnAutofill   = document.getElementById("btn-autofill");

// ── 고정 버튼 아이콘 채우기 (src/icons.js, manager.html보다 먼저 로드됨) ──
document.getElementById("btn-rescan").innerHTML = ICONS.refresh;
$btnAutofill.innerHTML = ICONS.tag;
$btnCapture.innerHTML = ICONS.camera;
document.getElementById("btn-minimize").innerHTML = ICONS.minimize;
document.getElementById("img-overlay-close").innerHTML = ICONS.close;
document.getElementById("btn-crop-region").innerHTML = ICONS.crop;

// ── 이미지 확대 오버레이 ──────────────────────────────────────
function openImgOverlay(imgSrc, label) {
  $imgEl.src = imgSrc;
  $imgLabel.textContent = label || "";
  $imgOverlay.classList.add("show");
}
function closeImgOverlay() {
  $imgOverlay.classList.remove("show");
  $imgEl.src = "";
}

// 오버레이 배경 클릭 → 닫기
$imgOverlay.addEventListener("click", e => {
  if (e.target === $imgOverlay) closeImgOverlay();
});
document.getElementById("img-overlay-close").addEventListener("click", closeImgOverlay);
// ── content script로 메시지 보내기 ──────────────────────────
function toContent(payload) {
  chrome.runtime.sendMessage({ type: "TO_CONTENT", payload: { ...payload, _from: "manager" } }).catch(() => {});
}
// 응답이 필요한 경우 (예: 현재 캡처 상태 조회) — 실패하면 null
function toContentWithResponse(payload) {
  return chrome.runtime.sendMessage({ type: "TO_CONTENT", payload: { ...payload, _from: "manager" } }).catch(() => null);
}

// ── 저장 ──────────────────────────────────────────────────
function saveFolders() {
  toContent({ type: "SAVE_FOLDERS", folders: state.folders });
  if (state.roomId) chrome.storage.local.set({ [`room_folders_${state.roomId}`]: state.folders });
}
function saveActive() {
  toContent({ type: "SAVE_ACTIVE", activeChar: state.activeChar });
  if (state.roomId) chrome.storage.local.set({ [`room_active_${state.roomId}`]: state.activeChar });
}

// ── 렌더: 캐릭터 목록 ────────────────────────────────────────
function render() {
  if (!$charList) return;
  const q = state.search.toLowerCase();
  const allChars = state.characters.filter(c => !q || c.name.toLowerCase().includes(q));

  if (allChars.length === 0 && state.folders.length === 0) {
    $charList.innerHTML = `<div class="empty"><div class="empty-icon">${ICONS.dice}</div>방에 입장하면<br>캐릭터가 자동으로<br>스캔됩니다</div>`;
    return;
  }

  $charList.innerHTML = "";
  const folderedIds = new Set(state.folders.flatMap(f => f.charIds));

  // 폴더
  state.folders.forEach(folder => {
    const fChars = allChars.filter(c => folder.charIds.includes(c.id));
    const folderEl = document.createElement("div");
    folderEl.className = `folder ${folder.open !== false ? "open" : ""}`;
    folderEl.dataset.folderId = folder.id;

    const header = document.createElement("div");
    header.className = "folder-header";
    header.innerHTML = `
      <span class="folder-arrow">${ICONS.chevronRight}</span>
      <span style="font-size:12px;flex-shrink:0;display:inline-flex;align-items:center;">${ICONS.folder}</span>
      <span class="folder-name">${esc(folder.name)}</span>
      <span class="folder-count">${fChars.length}</span>
      <div style="display:flex;gap:1px">
        <button class="fbtn rename-btn">${ICONS.edit}</button>
        <button class="fbtn del del-btn">${ICONS.close}</button>
      </div>
    `;
    header.querySelector(".rename-btn").addEventListener("click", e => { e.stopPropagation(); renameFolder(folder.id); });
    header.querySelector(".del-btn").addEventListener("click", e => { e.stopPropagation(); deleteFolder(folder.id); });
    header.addEventListener("click", () => { folder.open = !folder.open; saveFolders(); render(); });
    header.addEventListener("dragover", e => { e.preventDefault(); header.classList.add("drag-over"); });
    header.addEventListener("dragleave", () => header.classList.remove("drag-over"));
    header.addEventListener("drop", e => { e.preventDefault(); header.classList.remove("drag-over"); dropToFolder(folder.id); });

    const body = document.createElement("div");
    body.className = "folder-body";
    body.addEventListener("dragover", e => { e.preventDefault(); body.classList.add("drag-over"); });
    body.addEventListener("dragleave", () => body.classList.remove("drag-over"));
    body.addEventListener("drop", e => { e.preventDefault(); body.classList.remove("drag-over"); dropToFolder(folder.id); });

    fChars.forEach(c => body.appendChild(makeCharEl(c)));
    if (fChars.length === 0) {
      const hint = document.createElement("div");
      hint.className = "drop-hint"; hint.textContent = "여기로 드래그";
      body.appendChild(hint);
    }

    folderEl.appendChild(header);
    folderEl.appendChild(body);
    $charList.appendChild(folderEl);
  });

  // 미분류
  const unfoldered = allChars.filter(c => !folderedIds.has(c.id));
  if (unfoldered.length > 0) {
    if (state.folders.length > 0) {
      const lbl = document.createElement("div");
      lbl.className = "unfoldered-label"; lbl.textContent = "미분류";
      $charList.appendChild(lbl);
    }
    unfoldered.forEach(c => $charList.appendChild(makeCharEl(c)));
  }
}

function makeCharEl(c) {
  const isActive = state.activeChar === c.id;
  const el = document.createElement("div");
  el.className = `char-item ${isActive ? "active" : ""}`;
  el.draggable = true;
  el.dataset.charId = c.id;
  el.innerHTML = `
    <div class="char-avatar">${esc(c.name.charAt(0))}</div>
    <span class="char-name">${esc(c.name)}</span>
    <button class="char-del" title="숨기기">${ICONS.close}</button>
  `;
  if (c.iconUrl) {
    const avatar = el.querySelector(".char-avatar");
    const fallbackText = avatar.textContent;
    const img = document.createElement("img");
    img.className = "char-avatar-img";
    img.src = c.iconUrl;
    img.onerror = () => { img.remove(); avatar.textContent = fallbackText; };
    avatar.textContent = "";
    avatar.appendChild(img);
  }
  el.addEventListener("click", e => {
    if (e.target.classList.contains("char-del")) return;
    selectChar(c);
  });
  el.querySelector(".char-del").addEventListener("click", e => {
    e.stopPropagation(); hideChar(c.id);
  });
  el.addEventListener("dragstart", e => {
    draggingCharId = c.id;
    e.dataTransfer.effectAllowed = "move";
    setTimeout(() => el.classList.add("dragging"), 0);
  });
  el.addEventListener("dragend", () => el.classList.remove("dragging"));
  return el;
}

// ── 캐릭터 선택 ──────────────────────────────────────────────
function selectChar(c) {
  state.activeChar = c.id;
  state.activeSubChar = c.id;
  saveActive();
  render();
  renderSubPanel(c);
  toContentWithResponse({ type: "SWITCH_CHARACTER", originalName: c.originalName || c.name, ccfId: c.ccfId }).then(resp => {
    if (resp?.ok) showToast(c.name, "success");
    else showToast(resp?.note || `${c.name} 전환 실패 — 재스캔해 주세요`, "error");
  });
}

// ── 서브패널 렌더 ────────────────────────────────────────────
const THUMB_SIZE_DEFAULT = 70;

// 슬라이더 값(썸네일 최소 너비 px)만으로 그리드 칸 크기를 계산 — 프리셋 없이 자유롭게 조절
function applyThumbSize(px, resizeWindow) {
  const list = document.getElementById('sub-list');
  if (list) list.style.gridTemplateColumns = `repeat(auto-fill, minmax(${px}px, 1fr))`;
  const valueEl = document.getElementById('size-value');
  if (valueEl) valueEl.textContent = `${px}px`;
  if (resizeWindow) {
    // 캐릭터 목록 패널(160px) + 여백 + 열 3개 기준으로 창 너비를 역산
    const winWidth = Math.max(300, Math.min(900, Math.round(184 + px * 3)));
    chrome.windows.getCurrent(win => chrome.windows.update(win.id, { width: winWidth }));
  }
}

const $sizeSlider = document.getElementById('size-slider');
$sizeSlider.addEventListener('input', () => applyThumbSize(Number($sizeSlider.value), false));
$sizeSlider.addEventListener('change', () => {
  const px = Number($sizeSlider.value);
  applyThumbSize(px, true);
  chrome.storage.local.set({ manager_thumb_size: px });
});
chrome.storage.local.get({ manager_thumb_size: THUMB_SIZE_DEFAULT }, d => {
  $sizeSlider.value = d.manager_thumb_size;
  applyThumbSize(d.manager_thumb_size, true);
});

// 저장된 크롭 영역(원본 이미지 너비 기준 0~1 비율의 정사각형)을 실제 <img>에 적용한다.
// region이 없으면 기본 CSS(object-fit:cover, object-position:top center)로 충분해 손대지 않는다.
function applyFaceCrop(imgEl, wrapEl, region) {
  if (!region) return;
  const apply = () => {
    const nw = imgEl.naturalWidth;
    const vw = wrapEl.clientWidth;
    if (!nw || !vw) return;
    const scale = vw / (region.size * nw);
    imgEl.style.position = "absolute";
    imgEl.style.maxWidth = "none";
    imgEl.style.width = `${nw * scale}px`;
    imgEl.style.height = "auto";
    imgEl.style.left = `${-region.x * nw * scale}px`;
    imgEl.style.top = `${-region.y * nw * scale}px`;
  };
  if (imgEl.complete && imgEl.naturalWidth) apply();
  else imgEl.addEventListener("load", apply, { once: true });
}

function renderSubPanel(c) {
  const titleEl = document.getElementById('sub-header-title');
  if (titleEl) titleEl.textContent = c ? c.name : "스탠딩 미리보기";
  $subList.innerHTML = "";

  const $cropBtn = document.getElementById('btn-crop-region');
  $cropBtn.disabled = !c || !(c.faces || []).some(f => f.imgSrc);
  $cropBtn.onclick = () => { if (c) openCropEditor(c); };

  if (!c) {
    $subList.innerHTML = `<div class="sub-empty">캐릭터를 클릭하면<br>스탠딩 정보가 표시됩니다</div>`;
    return;
  }
  const faces = c.faces || [];
  if (faces.length === 0) {
    $subList.innerHTML = `<div class="sub-empty">스탠딩 정보 없음<br><span style="font-size:10px;color:var(--text3)">캐릭터 편집창을 열면<br>자동으로 불러옵니다</span></div>`;
    return;
  }

  faces.forEach(f => {
    const item = document.createElement("div");
    item.className = "face-item";
    // applyFaceCrop()이 wrapEl.clientWidth로 크기를 계산하므로, 크롭을 적용하기 전에
    // 먼저 실제 문서에 붙여야 한다 — 붙이기 전(off-DOM 상태)에는 clientWidth가 항상 0이라
    // 이미지가 이미 캐시돼서 즉시 로드 완료 상태로 들어오는 경우 크롭 계산이 통째로 무시된다.
    $subList.appendChild(item);

    if (f.imgSrc) {
      const wrap = document.createElement("div");
      wrap.className = "face-thumb-wrap";
      const img = document.createElement("img");
      img.className = "face-thumb";
      img.src = f.imgSrc;
      img.alt = f.label || "";
      img.onerror = () => wrap.style.display = "none";
      wrap.appendChild(img);
      item.appendChild(wrap);
      applyFaceCrop(img, wrap, c.cropRegion);
    } else {
      const empty = document.createElement("div");
      empty.className = "face-thumb-empty";
      const emptyImg = document.createElement("img");
      emptyImg.src = "icons/icon48.png";
      emptyImg.style.cssText = "width:28px;height:28px;border-radius:6px;opacity:0.25";
      empty.appendChild(emptyImg);
      item.appendChild(empty);
    }

    const label = document.createElement("span");
    label.className = `face-label ${!f.label ? "empty" : ""}`;
    label.textContent = f.label || "(라벨 없음)";
    item.appendChild(label);

    // 클릭 시 확대 오버레이
    if (f.imgSrc) {
      item.addEventListener("click", () => openImgOverlay(f.imgSrc, f.label));
    }
  });
}

// ── 스탠딩 크롭 영역 설정 ────────────────────────────────────
const CROP_MIN_FRAC = 0.1;
let cropEditorChar = null;
const cropState = { x: 0, y: 0, size: 1, nw: 0, nh: 0 }; // x,y,size는 원본 이미지 "너비" 기준 0~1 비율

function openCropEditor(c) {
  const face = (c.faces || []).find(f => f.imgSrc);
  if (!face) return;
  cropEditorChar = c;
  document.getElementById('crop-char-name').textContent = c.name;
  const img = document.getElementById('crop-source-img');
  img.onload = () => initCropBox(c.cropRegion);
  img.src = face.imgSrc;
  document.getElementById('crop-overlay').classList.add('show');
}

function closeCropEditor() {
  document.getElementById('crop-overlay').classList.remove('show');
  document.getElementById('crop-source-img').src = "";
  cropEditorChar = null;
}

function initCropBox(region) {
  const img = document.getElementById('crop-source-img');
  cropState.nw = img.naturalWidth;
  cropState.nh = img.naturalHeight;
  if (region) {
    cropState.x = region.x; cropState.y = region.y; cropState.size = region.size;
  } else {
    // 기본값: 지금 스탠딩 목록에서 쓰는 것과 같은 "상단 정중앙" 정사각형
    cropState.x = 0; cropState.y = 0; cropState.size = 1;
  }
  // 이미지가 세로보다 가로가 긴 경우 size=1(전체 너비)이 이미지 높이를 넘어설 수 있어 보정한다
  clampCropState();
  renderCropBox();
}

function renderCropBox() {
  const frame = document.getElementById('crop-source-frame');
  const box = document.getElementById('crop-box');
  const frameW = frame.clientWidth;
  box.style.left = `${cropState.x * frameW}px`;
  box.style.top = `${cropState.y * frameW}px`;
  box.style.width = `${cropState.size * frameW}px`;
  box.style.height = `${cropState.size * frameW}px`;
}

function clampCropState() {
  const maxYFrac = cropState.nw ? (cropState.nh / cropState.nw) : 1;
  cropState.size = Math.max(CROP_MIN_FRAC, Math.min(1, maxYFrac, cropState.size));
  cropState.x = Math.max(0, Math.min(1 - cropState.size, cropState.x));
  cropState.y = Math.max(0, Math.min(maxYFrac - cropState.size, cropState.y));
}

let cropDragMode = null, cropStartPointer = null, cropStartState = null;
const $cropBoxEl = document.getElementById('crop-box');

$cropBoxEl.addEventListener('pointerdown', e => {
  if (e.target.id === 'crop-handle') return;
  cropDragMode = 'move';
  cropStartPointer = { x: e.clientX, y: e.clientY };
  cropStartState = { ...cropState };
  $cropBoxEl.setPointerCapture(e.pointerId);
});
document.getElementById('crop-handle').addEventListener('pointerdown', e => {
  e.stopPropagation();
  cropDragMode = 'resize';
  cropStartPointer = { x: e.clientX, y: e.clientY };
  cropStartState = { ...cropState };
  $cropBoxEl.setPointerCapture(e.pointerId);
});
$cropBoxEl.addEventListener('pointermove', e => {
  if (!cropDragMode) return;
  const frameW = document.getElementById('crop-source-frame').clientWidth;
  const dxFrac = (e.clientX - cropStartPointer.x) / frameW;
  const dyFrac = (e.clientY - cropStartPointer.y) / frameW;
  if (cropDragMode === 'move') {
    cropState.x = cropStartState.x + dxFrac;
    cropState.y = cropStartState.y + dyFrac;
  } else {
    cropState.size = cropStartState.size + Math.max(dxFrac, dyFrac);
  }
  clampCropState();
  renderCropBox();
});
$cropBoxEl.addEventListener('pointerup', () => { cropDragMode = null; });
$cropBoxEl.addEventListener('pointercancel', () => { cropDragMode = null; });

document.getElementById('crop-reset').addEventListener('click', () => {
  cropState.x = 0; cropState.y = 0; cropState.size = 1;
  renderCropBox();
});
document.getElementById('crop-cancel').addEventListener('click', closeCropEditor);
document.getElementById('crop-overlay').addEventListener('click', e => {
  if (e.target.id === 'crop-overlay') closeCropEditor();
});
document.getElementById('crop-save').addEventListener('click', () => {
  if (!cropEditorChar) return;
  const region = { x: cropState.x, y: cropState.y, size: cropState.size };
  saveCropRegion(cropEditorChar.id, region);
  closeCropEditor();
});

function saveCropRegion(charId, region) {
  const c = state.characters.find(c => c.id === charId);
  if (!c) return;
  c.cropRegion = region;
  if (state.roomId) chrome.storage.local.set({ [`room_characters_${state.roomId}`]: state.characters });
  toContent({ type: "SAVE_CROP_REGION", charId, cropRegion: region });
  if (state.activeSubChar === charId) renderSubPanel(c);
  showToast("크롭 영역 저장됨", "success");
}

// ── 폴더 조작 ────────────────────────────────────────────────
function dropToFolder(folderId) {
  if (!draggingCharId) return;
  state.folders.forEach(f => { f.charIds = f.charIds.filter(id => id !== draggingCharId); });
  const folder = state.folders.find(f => f.id === folderId);
  if (folder && !folder.charIds.includes(draggingCharId)) { folder.charIds.push(draggingCharId); folder.open = true; }
  draggingCharId = null;
  saveFolders(); render();
  showToast("폴더로 이동", "success");
}

function renameFolder(folderId) {
  const folder = state.folders.find(f => f.id === folderId);
  if (!folder) return;
  const nameEl = $charList.querySelector(`[data-folder-id="${folderId}"] .folder-name`);
  if (!nameEl) return;
  const cur = folder.name;
  nameEl.innerHTML = "";
  const input = document.createElement("input");
  input.className = "name-input"; input.value = cur; input.maxLength = 30;
  nameEl.appendChild(input);
  input.focus(); input.select();
  const commit = () => { folder.name = input.value.trim() || cur; saveFolders(); render(); };
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", e => { if (e.key === "Enter") commit(); if (e.key === "Escape") render(); });
}

function deleteFolder(folderId) {
  state.folders = state.folders.filter(f => f.id !== folderId);
  saveFolders(); render();
  showToast("폴더 삭제됨");
}

function hideChar(charId) {
  state.characters = state.characters.filter(c => c.id !== charId);
  state.folders.forEach(f => { f.charIds = f.charIds.filter(id => id !== charId); });
  if (state.activeChar === charId) state.activeChar = null;
  if (state.activeSubChar === charId) { state.activeSubChar = null; renderSubPanel(null); }
  if (state.roomId) chrome.storage.local.set({ [`room_characters_${state.roomId}`]: state.characters });
  saveFolders(); render();
}

// ── 방 라벨 업데이트 ─────────────────────────────────────────
function updateRoomLabel() {
  $roomLabel.textContent = state.roomId ? `방: ${state.roomId}` : "CCFOLIA 방에 입장해 주세요";
  $roomLabel.className = "header-room" + (state.roomId ? " active" : "");
}

// ── 장면 캡처 상태 표시 (실제 선택 작업은 CCFOLIA 탭 채팅창에서만 가능하고,
// 여긴 CCFOLIA 탭에서 온 CAPTURE_STATE를 그대로 반영만 한다) ───────────
function updateCaptureUI() {
  $btnCapture.classList.toggle("active", state.captureActive);
  $captureBar.classList.toggle("show", state.captureActive);
  $capCount.textContent = `${state.captureCount}개 선택됨`;
  $capOrderTime.classList.toggle("active", state.captureOrderMode === "time");
  $capOrderClick.classList.toggle("active", state.captureOrderMode === "click");
}

// CCFOLIA 탭에 지금 캡처 상태를 물어봐서 반영 — 매니저 창을 새로 열거나 탭을 옮겼을 때,
// 이미 켜져 있던 캡처 모드를 놓치지 않기 위함.
async function loadCaptureState() {
  const resp = await toContentWithResponse({ type: "GET_CAPTURE_STATE" });
  if (!resp) return;
  state.captureActive = !!resp.active;
  state.captureCount = resp.count || 0;
  state.captureOrderMode = resp.orderMode || "time";
  updateCaptureUI();
}

// ── 자동 라벨(스탠딩 자동 채우기) 토글 ───────────────────────
// autofill_enabled는 chrome.storage.local에 저장되고 모든 확장 페이지가 공유하므로,
// CCFOLIA 탭을 거치지 않고 여기서 바로 읽고 쓴다 (플로팅 패널의 AutofillLabeler와 동일한 값).
function updateAutofillUI() {
  $btnAutofill.style.color = state.autofillEnabled ? "var(--accent)" : "var(--text3)";
  $btnAutofill.title = state.autofillEnabled ? "자동 라벨: ON (클릭하여 끄기)" : "자동 라벨: OFF (클릭하여 켜기)";
}
chrome.storage.local.get({ autofill_enabled: true }, d => {
  state.autofillEnabled = d.autofill_enabled;
  updateAutofillUI();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.autofill_enabled != null) {
    state.autofillEnabled = changes.autofill_enabled.newValue;
    updateAutofillUI();
  }
});
$btnAutofill.addEventListener("click", () => {
  state.autofillEnabled = !state.autofillEnabled;
  chrome.storage.local.set({ autofill_enabled: state.autofillEnabled });
  updateAutofillUI();
  showToast(state.autofillEnabled ? "자동 라벨 ON" : "자동 라벨 OFF", state.autofillEnabled ? "success" : "");
});

// ── 토스트 ───────────────────────────────────────────────────
function showToast(msg, type = "") {
  const icon = type === "success" ? ICONS.check : type === "error" ? ICONS.close : "";
  $toast.innerHTML = icon ? `${icon}${esc(msg)}` : esc(msg);
  $toast.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.className = ""; }, 2000);
}

function esc(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

// ── 로딩 ─────────────────────────────────────────────────────
function setLoading(message) {
  if (message) {
    $loadingTxt.textContent = message;
    $loading.classList.add("show");
  } else {
    $loading.classList.remove("show");
  }
}

// ── background/content에서 메시지 수신 ───────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg._from === "manager") return; // 자기 자신 무시

  switch (msg.type) {
    case "SYNC_DATA":
      state.roomId      = msg.roomId;
      state.characters  = msg.characters || [];
      state.folders     = msg.folders || [];
      state.activeChar  = msg.activeChar || null;
      updateRoomLabel();
      render();
      // 현재 선택된 캐릭터 서브패널 갱신
      if (state.activeSubChar) {
        const c = state.characters.find(c => c.id === state.activeSubChar);
        renderSubPanel(c || null);
      }
      break;

    case "LOADING":
      setLoading(msg.message);
      break;

    case "TOAST":
      showToast(msg.message, msg.style || "");
      break;

    case "ACTIVE_TAB_CHANGED":
      // 탭 변경 시 해당 탭의 저장된 데이터 로드
      if (msg.tabId) { loadFromStorage(); loadCaptureState(); }
      break;

    case "ROOM_UPDATE":
      if (msg.roomId && msg.roomId !== state.roomId) {
        state.roomId = msg.roomId;
        updateRoomLabel();
        loadFromStorage();
        loadCaptureState();
      }
      break;

    case "CAPTURE_STATE":
      state.captureActive = !!msg.active;
      state.captureCount = msg.count || 0;
      state.captureOrderMode = msg.orderMode || "time";
      updateCaptureUI();
      break;
  }
});

// ── 스토리지에서 직접 로드 (탭 전환 시) ─────────────────────
async function loadFromStorage() {
  // background에서 현재 활성 탭 ID 가져오기
  const resp = await chrome.runtime.sendMessage({ type: "GET_ACTIVE_TAB" }).catch(() => null);
  if (!resp?.tabId) return;

  // content script에서 roomId 가져오기
  const roomResp = await chrome.tabs.sendMessage(resp.tabId, { type: "GET_ROOM_ID", _from: "manager" }).catch(() => null);
  const roomId = roomResp?.roomId;
  if (!roomId) return;

  chrome.storage.local.get([
    `room_characters_${roomId}`,
    `room_folders_${roomId}`,
    `room_active_${roomId}`,
  ], result => {
    state.roomId     = roomId;
    state.characters = result[`room_characters_${roomId}`] || [];
    state.folders    = result[`room_folders_${roomId}`] || [];
    state.activeChar = result[`room_active_${roomId}`] || null;
    updateRoomLabel();
    render();
  });
}

// ── 버튼 이벤트 ──────────────────────────────────────────────
document.getElementById("btn-rescan").addEventListener("click", () => {
  toContent({ type: "RESCAN" });
  showToast("재스캔 중...");
});

document.getElementById("btn-capture").addEventListener("click", () => {
  toContent({ type: "TOGGLE_CAPTURE" });
});

$capOrderTime.addEventListener("click", () => toContent({ type: "SET_CAPTURE_ORDER", mode: "time" }));
$capOrderClick.addEventListener("click", () => toContent({ type: "SET_CAPTURE_ORDER", mode: "click" }));

document.getElementById("btn-cap-preview").addEventListener("click", () => {
  toContent({ type: "OPEN_CAPTURE_EDITOR" });
  showToast("CCFOLIA 탭에서 미리보기가 열립니다");
});

document.getElementById("btn-cap-cancel").addEventListener("click", () => {
  toContent({ type: "TOGGLE_CAPTURE" }); // 캡처 모드가 켜져 있을 때만 취소 버튼이 보이므로, 토글하면 꺼진다
});

document.getElementById("btn-add-folder").addEventListener("click", () => {
  const name = prompt("폴더 이름:");
  if (!name) return;
  state.folders.push({ id: `f_${Date.now()}`, name: name.trim(), charIds: [], open: true });
  saveFolders(); render();
});

// ── 접기 / 열기 ──────────────────────────────────────────────
// ── 접기 / 열기 ──────────────────────────────────────────────
const EXPANDED_H = 600;
const COLLAPSED_H = 92; // 크롬 타이틀바(~30px) + 헤더(~62px)

document.getElementById("btn-minimize").addEventListener("click", () => {
  const isCollapsed = document.body.classList.toggle("collapsed");
  const btn = document.getElementById("btn-minimize");
  btn.innerHTML = isCollapsed ? ICONS.maximize : ICONS.minimize;
  btn.title = isCollapsed ? "펼치기" : "접기";

  chrome.windows.getCurrent(win => {
    chrome.windows.update(win.id, {
      height: isCollapsed ? COLLAPSED_H : EXPANDED_H,
    });
  });
});

$search.addEventListener("input", e => { state.search = e.target.value; render(); });

// ── 업그레이드 (새 버전이 있을 때만 버튼 표시) ────────────────
const $btnUpdate = document.getElementById("btn-update");
$btnUpdate.innerHTML = ICONS.download;
chrome.runtime.sendMessage({ type: "CHECK_UPDATE" }).then(info => {
  $btnUpdate.hidden = !info?.available;
  if (info?.available) $btnUpdate.title = `업그레이드 (새 버전 ${info.latest})`;
}).catch(() => {});
$btnUpdate.addEventListener("click", () => chrome.runtime.sendMessage({ type: "OPEN_UPDATER" }).catch(() => {}));

// ── 초기 로드 ────────────────────────────────────────────────
loadFromStorage();
loadCaptureState();

// ── 확장을 끄면 외부 창도 닫기 ───────────────────────────────
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.extension_enabled?.newValue === false) window.close();
});

// ── 창 닫힐 때 content script에 알리기 ──────────────────────
window.addEventListener("beforeunload", () => {
  chrome.runtime.sendMessage({ type: "MANAGER_WINDOW_CLOSED" }).catch(() => {});
});
