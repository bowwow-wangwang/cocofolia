// ============================================================
// CCFOLIA 캐릭터 매니저 — content script v21
// 역할: CCFOLIA 페이지 감시 + background를 통해 manager와 통신
// ============================================================

// floatingPanel은 아래 IIFE 안에서 생성된다 — utils.js의 guardContext()가 전역으로
// 참조하는 함수라 IIFE 밖(진짜 전역 스코프)에 둬야 보인다.
let _floatingPanel = null;
function showFloatToast(msg, type) {
  if (_floatingPanel) _floatingPanel.showToast(msg, type);
}

(function () {
  "use strict";

  // ── 스탠딩 자동 라벨 ─────────────────────────────────────────
  const autofillLabeler = new AutofillLabeler();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.extension_enabled != null) {
      roomWatcher.applyExtensionEnabled(changes.extension_enabled.newValue);
      bgmSearch.update();
    }
  });

  // manager로 메시지 보내기 (background 경유)
  function toManager(payload) {
    chrome.runtime.sendMessage({ type: "TO_MANAGER", payload }).catch(() => {});
  }

  // ── 캐릭터 스캔/화자전환/패널감시 ───────────────────────────────
  const characterSync = new CharacterSync({
    getFloatFolders: () => floatingPanel.floatFolders,
    toManager: payload => toManager(payload),
    updateFloatUI: (chars, folders, active) => floatingPanel.updateFloatUI(chars, folders, active),
  });

  // ── 플로팅 UI ─────────────────────────────────────────────────
  const floatingPanel = new FloatingPanel({
    characterSync,
    autofillLabeler,
    toggleCaptureMode: () => captureSelection.toggleCaptureMode(),
    toManager: payload => toManager(payload),
  });
  _floatingPanel = floatingPanel;

  // ── 장면 캡처: 메시지 선택 ───────────────────────────────────
  const captureSelection = new CaptureSelection({
    openCaptureEditor: () => captureEditor.openCaptureEditor(),
    toManager: payload => toManager(payload),
  });

  // ── 장면 캡처: 배경 이미지 위치·확대/축소 조절 ─────────────────
  const bgCropEditor = new BackgroundCropEditor({
    onApply: (img, offsetX, offsetY, zoom) => {
      captureEditor.capBgImage = img;
      captureEditor.capBgOffsetX = offsetX;
      captureEditor.capBgOffsetY = offsetY;
      captureEditor.capBgZoom = zoom;
      captureEditor.drawCaptureCanvas();
    },
  });

  // ── 장면 캡처: GIF ───────────────────────────────────────────
  const gifExporter = new GifExporter({
    CAP_WIDTH, CAP_PADDING, CAP_AVATAR, CAP_SCALE,
    sortCaptureItems: () => captureEditor.sortCaptureItems(),
    computeCaptureLayout: (ctx, items) => captureEditor.computeCaptureLayout(ctx, items),
    computeCaptureHeight: laidOut => captureEditor.computeCaptureHeight(laidOut),
    renderCaptureFrame: (ctx, logicalHeight, laidOut, avatarSources) => captureEditor.renderCaptureFrame(ctx, logicalHeight, laidOut, avatarSources),
    loadImageSafe: src => captureEditor.loadImageSafe(src),
  });

  const captureEditor = new CaptureEditor({
    captureSelection,
    bgCropEditor,
    gifExporter,
  });

  // ── BGM 창 검색 ──────────────────────────────────────────────
  const bgmSearch = new BgmSearch({
    isEnabled: () => roomWatcher.extensionEnabled && !!getRoomId(),
    showToast: (msg, type) => floatingPanel.showToast(msg, type),
  });

  // ── 방 변경 감지 ─────────────────────────────────────────────
  const roomWatcher = new RoomWatcher({
    stopWatchers: () => characterSync.stopWatchers(),
    setFloatVisible: visible => floatingPanel.setVisible(visible),
    startPanelWatcher: roomId => characterSync.startPanelWatcher(roomId),
    startDialogWatcher: () => characterSync.startDialogWatcher(),
    createFloatingUI: () => floatingPanel.createFloatingUI(),
    updateFloatUI: (chars, folders, active) => floatingPanel.updateFloatUI(chars, folders, active),
    toManager: payload => toManager(payload),
    isCharacterPanelOpen: () => characterSync.isCharacterPanelOpen(),
    scanRawNames: () => characterSync.scanRawNames(),
    syncAndSend: r => characterSync.syncAndSend(r),
    tryOpenCharacterPanel: () => characterSync.tryOpenCharacterPanel(),
  });

  // ── manager/background로부터 메시지 수신 ──────────────────────
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // GET_ROOM_ID는 _from 체크 없이 항상 응답
    if (msg.type === "GET_ROOM_ID") {
      sendResponse({ roomId: getRoomId() });
      return true;
    }

    // 툴바의 확장 아이콘을 누름 → 닫아 둔 플로팅 창 다시 열기
    if (msg.type === "SHOW_FLOAT") {
      if (roomWatcher.extensionEnabled) floatingPanel.reopen();
      sendResponse({ ok: roomWatcher.extensionEnabled });
      return true;
    }

    if (msg._from !== "manager") return;

    switch (msg.type) {
      case "SWITCH_CHARACTER":
        if (!roomWatcher.extensionEnabled) { sendResponse({ ok: false, note: "확장이 꺼져 있습니다" }); break; }
        characterSync.switchCharacter(msg.originalName, msg.ccfId).then(ok => sendResponse({ ok }));
        break;
      case "RESCAN":
        if (!roomWatcher.extensionEnabled) { sendResponse({ ok: false, note: "확장이 꺼져 있습니다" }); break; }
        if (characterSync.isCharacterPanelOpen()) {
          const r = characterSync.scanRawNames();
          if (r.length > 0) characterSync.syncAndSend(r);
          sendResponse({ ok: true });
        } else {
          characterSync.tryOpenCharacterPanel();
          sendResponse({ ok: true, note: "패널 여는 중" });
        }
        break;
      case "TOGGLE_CAPTURE":
        // 외부 창(매니저)에서는 실제 채팅 로그 DOM에 접근할 수 없으므로
        // CCFOLIA 탭(content.js) 쪽에서 캡처 모드를 토글해준다.
        if (!roomWatcher.extensionEnabled) { sendResponse({ ok: false, note: "확장이 꺼져 있습니다" }); break; }
        captureSelection.toggleCaptureMode();
        sendResponse({ ok: true });
        break;
      case "SET_CAPTURE_ORDER":
        if (!roomWatcher.extensionEnabled) { sendResponse({ ok: false, note: "확장이 꺼져 있습니다" }); break; }
        captureSelection.setCaptureOrderMode(msg.mode);
        sendResponse({ ok: true });
        break;
      case "OPEN_CAPTURE_EDITOR":
        // 캔버스 작업(배경 크롭, GIF 합성 등)은 CCFOLIA 탭 DOM에서만 가능해서
        // 매니저 창의 "미리보기" 버튼도 결국 이 탭에서 편집창을 연다.
        if (!roomWatcher.extensionEnabled) { sendResponse({ ok: false, note: "확장이 꺼져 있습니다" }); break; }
        captureEditor.openCaptureEditor();
        sendResponse({ ok: true });
        break;
      case "GET_CAPTURE_STATE":
        sendResponse({
          active: captureSelection.captureModeActive,
          count: captureSelection.captureSelections.size,
          orderMode: captureSelection.captureOrderMode,
        });
        break;
      case "SAVE_FOLDERS":
        chrome.storage.local.set({ [KEY.folders(getRoomId())]: msg.folders });
        sendResponse({ ok: true });
        break;
      case "SAVE_ACTIVE":
        chrome.storage.local.set({ [KEY.active(getRoomId())]: msg.activeChar });
        sendResponse({ ok: true });
        break;
      case "SAVE_CROP_REGION": {
        const roomId = getRoomId();
        chrome.storage.local.get([KEY.chars(roomId)], r => {
          const chars = r[KEY.chars(roomId)] || [];
          const c = chars.find(c => c.id === msg.charId);
          if (c) {
            c.cropRegion = msg.cropRegion;
            chrome.storage.local.set({ [KEY.chars(roomId)]: chars });
            // updateFloatUI로 캐릭터 목록 자체를 다시 그려야 각 항목의 클릭 핸들러가 물고 있는
            // 캐릭터 객체도 새 cropRegion을 반영한 최신 참조로 갱신된다(단순 배열 교체만으로는
            // 이미 그려진 DOM의 클로저가 예전 객체를 계속 참조해 다음 클릭 때 예전 값을 쓴다).
            floatingPanel.updateFloatUI(chars, floatingPanel.floatFolders, floatingPanel.floatActive);
            // 지금 서브패널에 보이는 캐릭터면 바로 다시 그림
            if (floatingPanel.floatActive === msg.charId) floatingPanel.renderFloatSubPanel(c);
          }
        });
        sendResponse({ ok: true });
        break;
      }
      case "MANAGER_CLOSED":
        floatingPanel.restoreFromExternalMode();
        sendResponse({ ok: true });
        break;
    }
    return true;
  });

  chrome.storage.sync.get({ extension_enabled: true }, d => {
    roomWatcher.extensionEnabled = d.extension_enabled;
    roomWatcher.checkRoomChange();
    setTimeout(() => roomWatcher.checkRoomChange(), 2500);
  });
})();
