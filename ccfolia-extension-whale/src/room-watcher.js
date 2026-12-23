// ============================================================
// CCFOLIA 캐릭터 매니저 — 방 입장/이탈 감지, URL 라우팅
// ============================================================
"use strict";

// '다른 창으로 보기'로 분리된 채팅 전용 창은 /rooms/{id}/chat 경로를 쓴다.
// 이건 메인 방 화면이 아니라 별도 팝업이므로 확장 기능(캐릭터 매니저)을 켜지 않는다.
// 상태 없는 순수 함수라(다른 곳에서도 널리 참조됨) RoomWatcher 인스턴스와 무관하게 전역으로 둔다.
function getRoomId() {
  if (/^\/rooms\/[^/?#]+\/chat(\/|$|\?|#)/.test(location.pathname)) return null;
  return location.pathname.match(/\/rooms\/([^/?#]+)/)?.[1] || null;
}

class RoomWatcher {
  constructor(hooks) {
    this.hooks = hooks;
    this.lastRoomId = null;
    this.extensionEnabled = true;

    const _push = history.pushState.bind(history);
    const _replace = history.replaceState.bind(history);
    history.pushState = (...a) => { _push(...a); setTimeout(() => this.checkRoomChange(), 500); };
    history.replaceState = (...a) => { _replace(...a); setTimeout(() => this.checkRoomChange(), 500); };
    window.addEventListener('popstate', () => setTimeout(() => this.checkRoomChange(), 500));
  }

  // ── 방 변경 감지 ─────────────────────────────────────────────
  checkRoomChange() {
    const roomId = getRoomId();
    if (roomId === this.lastRoomId) return;
    // 방을 나가면(roomId === null) lastRoomId도 같이 초기화해야, 나중에 같은 방에
    // 재입장했을 때 "방 변경 없음"으로 오판하지 않고 onRoomEntered가 다시 실행된다.
    this.lastRoomId = roomId;
    if (roomId) this.onRoomEntered(roomId);
  }

  // 확장 ON/OFF 적용 — 꺼지면 감시/자동동작을 전부 중지, 켜지면 현재 방 기준으로 재시작
  stopWatchers() {
    this.hooks.stopWatchers();
  }

  applyExtensionEnabled(enabled) {
    this.extensionEnabled = enabled;
    if (!enabled) {
      this.stopWatchers();
      this.hooks.setFloatVisible(false);
      return;
    }
    this.hooks.setFloatVisible(true);
    const roomId = getRoomId();
    if (!roomId) return;
    this.lastRoomId = roomId;
    this.hooks.startPanelWatcher(roomId);
    this.hooks.startDialogWatcher();
    this.hooks.createFloatingUI();
    chrome.storage.local.get([KEY.chars(roomId), KEY.folders(roomId), KEY.active(roomId)], result => {
      const chars   = result[KEY.chars(roomId)] || [];
      const folders = result[KEY.folders(roomId)] || [];
      const active  = result[KEY.active(roomId)] || null;
      this.hooks.updateFloatUI(chars, folders, active);
    });

    // 비활성화되어 있던 동안 캐릭터 패널이 이미 열려있었다면, 옵저버가 "닫힘→열림" 전환을
    // 감지할 기회가 없어 재스캔이 안 될 수 있다 — 지금 열려 있으면 즉시 스캔하고,
    // 닫혀 있으면 열기를 시도한다 (실패 시 재시도).
    setTimeout(() => this.attemptInitialScan(roomId, 8), 300);
  }

  onRoomEntered(roomId) {
    if (!this.extensionEnabled) return;
    this.hooks.startPanelWatcher(roomId);
    this.hooks.startDialogWatcher();
    this.hooks.createFloatingUI();

    // 저장된 데이터 로드 및 전달
    chrome.storage.local.get([KEY.chars(roomId), KEY.folders(roomId), KEY.active(roomId)], result => {
      const chars   = result[KEY.chars(roomId)] || [];
      const folders = result[KEY.folders(roomId)] || [];
      const active  = result[KEY.active(roomId)] || null;
      this.hooks.toManager({ type: "SYNC_DATA", roomId, characters: chars, folders, activeChar: active });
      this.hooks.updateFloatUI(chars, folders, active);
    });

    // 방 정보 background에 보고
    chrome.runtime.sendMessage({ type: "ROOM_UPDATE", roomId }).catch(() => {});

    // 사이트 로딩이 느리면 2초 시점에 캐릭터 패널 버튼이 아직 DOM에 없을 수 있으므로
    // 한 번으로 끝내지 않고 1.5초 간격으로 재시도한다 (성공/방 이탈/확장 비활성화 시 중단).
    setTimeout(() => this.attemptInitialScan(roomId, 8), 2000);
  }

  // hasOpened: 이 재시도 시퀀스 안에서 이미 tryOpenCharacterPanel()이 성공(버튼을 찾아 클릭함,
  // 또는 이미 열려있음을 확인함)한 적이 있으면 true — isCharacterPanelOpen()은 캐릭터가
  // 0명인 방에서는 패널이 열려 있어도 감지를 못 하는데(목록 항목으로만 판단하기 때문),
  // 그렇다고 매 재시도마다 무조건 다시 클릭하면 이미 열린 패널을 토글로 닫아버려서
  // 열림/닫힘이 반복되는 깜빡임이 생긴다. 그래서 "찾아서 클릭 성공"은 시퀀스당 한 번만
  // 하고, 버튼을 아예 못 찾은 경우(사이트 로딩이 느려 아직 준비 안 된 경우)에만 계속 재시도한다.
  attemptInitialScan(roomId, retriesLeft, hasOpened = false) {
    if (!this.extensionEnabled || getRoomId() !== roomId) return;
    if (this.hooks.isCharacterPanelOpen()) {
      const r = this.hooks.scanRawNames();
      if (r.length > 0) { this.hooks.syncAndSend(r); return; }
    } else if (!hasOpened) {
      hasOpened = this.hooks.tryOpenCharacterPanel();
    }
    if (retriesLeft > 0) setTimeout(() => this.attemptInitialScan(roomId, retriesLeft - 1, hasOpened), 1500);
  }
}
