// ============================================================
// CCFOLIA 캐릭터 매니저 — background service worker
// ============================================================
"use strict";

let managerWindowId = null;
let activeCcfoliaTabId = null;

// 서비스 워커는 한동안 쓰지 않으면 종료되고 위 변수도 초기화된다. 외부 창이 열려 있는 동안
// 연결이 끊기지 않도록 session 저장소(브라우저를 닫으면 비워짐)에 함께 보관하고,
// 워커가 다시 켜지면 모든 이벤트 처리 전에 stateReady로 복원을 기다린다.
const stateReady = chrome.storage.session.get({ managerWindowId: null, activeCcfoliaTabId: null }).then(s => {
  managerWindowId = s.managerWindowId;
  activeCcfoliaTabId = s.activeCcfoliaTabId;
}).catch(() => {});
function saveState() {
  return chrome.storage.session.set({ managerWindowId, activeCcfoliaTabId }).catch(() => {});
}

// ── 매니저 창 열기 ───────────────────────────────────────────
async function openManagerWindow(tabId) {
  await stateReady;
  // 이미 열려있으면 포커스만
  if (managerWindowId !== null) {
    try {
      await chrome.windows.update(managerWindowId, { focused: true });
      activeCcfoliaTabId = tabId;
      await saveState();
      return;
    } catch {
      managerWindowId = null;
    }
  }

  const win = await chrome.windows.create({
    url: chrome.runtime.getURL("manager.html"),
    type: "popup",
    width: 340,
    height: 600,
    focused: false, // CCFOLIA 탭 포커스 유지
  });

  managerWindowId = win.id;
  activeCcfoliaTabId = tabId;
  await saveState();

  // 창 로드 후 탭 정보 전달
  setTimeout(() => {
    chrome.runtime.sendMessage({ type: "ACTIVE_TAB_CHANGED", tabId }).catch(() => {});
  }, 800);
}

// ── 매니저 창 닫힘 감지 ─────────────────────────────────────
chrome.windows.onRemoved.addListener(async (windowId) => {
  await stateReady;
  if (windowId === managerWindowId) {
    // 플로팅 창 복원 알림
    if (activeCcfoliaTabId) {
      chrome.tabs.sendMessage(activeCcfoliaTabId, { type: "MANAGER_CLOSED", _from: "manager" }).catch(() => {});
    }
    managerWindowId = null;
    activeCcfoliaTabId = null;
    await saveState();
  }
});

// ── CCFOLIA 탭 닫힘 → 매니저 창도 닫기 ──────────────────────
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await stateReady;
  if (tabId === activeCcfoliaTabId) {
    activeCcfoliaTabId = null;
    if (managerWindowId !== null) {
      chrome.windows.remove(managerWindowId).catch(() => {});
      managerWindowId = null;
    }
    await saveState();
  }
});

// ── content script ↔ manager 메시지 중계 ────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // content → manager
  if (msg.type === "TO_MANAGER") {
    chrome.runtime.sendMessage({ ...msg.payload, _from: "content" }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }

  // 플로팅 창에서 외부 창 요청
  if (msg.type === "OPEN_MANAGER_WINDOW" && sender.tab) {
    openManagerWindow(sender.tab.id);
    sendResponse({ ok: true });
    return true;
  }

  // manager → content
  if (msg.type === "TO_CONTENT") {
    stateReady
      .then(() => {
        if (!activeCcfoliaTabId) throw new Error("연결된 CCFOLIA 탭이 없습니다");
        return chrome.tabs.sendMessage(activeCcfoliaTabId, msg.payload);
      })
      .then(sendResponse)
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  // content가 방 입장 보고 → activeCcfoliaTabId만 업데이트 (자동 오픈 제거)
  if (msg.type === "ROOM_UPDATE" && sender.tab) {
    const tabId = sender.tab.id;
    stateReady.then(() => { activeCcfoliaTabId = tabId; return saveState(); }).then(() => sendResponse({ ok: true }));
    chrome.runtime.sendMessage({ type: "ROOM_UPDATE", roomId: msg.roomId }).catch(() => {});
    return true;
  }

  // manager가 현재 탭 ID 요청
  if (msg.type === "GET_ACTIVE_TAB") {
    stateReady.then(() => sendResponse({ tabId: activeCcfoliaTabId }));
    return true;
  }

  // content script가 매니저 창 열림 여부 확인
  if (msg.type === "IS_MANAGER_OPEN") {
    stateReady.then(() => sendResponse({ open: managerWindowId !== null }));
    return true;
  }
});

