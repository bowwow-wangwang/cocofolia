// ============================================================
// CCFOLIA 캐릭터 매니저 — background service worker
// ============================================================
"use strict";

let managerWindowId = null;
let activeCcfoliaTabId = null;

// ── 매니저 창 열기 ───────────────────────────────────────────
async function openManagerWindow(tabId) {
  // 이미 열려있으면 포커스만
  if (managerWindowId !== null) {
    try {
      await chrome.windows.update(managerWindowId, { focused: true });
      activeCcfoliaTabId = tabId;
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

  // 창 로드 후 탭 정보 전달
  setTimeout(() => {
    chrome.runtime.sendMessage({ type: "ACTIVE_TAB_CHANGED", tabId }).catch(() => {});
  }, 800);
}

// ── 매니저 창 닫힘 감지 ─────────────────────────────────────
chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === managerWindowId) {
    // 플로팅 창 복원 알림
    if (activeCcfoliaTabId) {
      chrome.tabs.sendMessage(activeCcfoliaTabId, { type: "MANAGER_CLOSED", _from: "manager" }).catch(() => {});
    }
    managerWindowId = null;
    activeCcfoliaTabId = null;
  }
});

// ── CCFOLIA 탭 닫힘 → 매니저 창도 닫기 ──────────────────────
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeCcfoliaTabId) {
    activeCcfoliaTabId = null;
    if (managerWindowId !== null) {
      chrome.windows.remove(managerWindowId).catch(() => {});
      managerWindowId = null;
    }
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
  if (msg.type === "TO_CONTENT" && activeCcfoliaTabId) {
    chrome.tabs.sendMessage(activeCcfoliaTabId, msg.payload)
      .then(sendResponse)
      .catch(e => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  // content가 방 입장 보고 → activeCcfoliaTabId만 업데이트 (자동 오픈 제거)
  if (msg.type === "ROOM_UPDATE" && sender.tab) {
    const tabId = sender.tab.id;
    activeCcfoliaTabId = tabId;
    chrome.runtime.sendMessage({ type: "ROOM_UPDATE", roomId: msg.roomId }).catch(() => {});
    return true;
  }

  // manager가 현재 탭 ID 요청
  if (msg.type === "GET_ACTIVE_TAB") {
    sendResponse({ tabId: activeCcfoliaTabId });
    return true;
  }

  // content script가 매니저 창 열림 여부 확인
  if (msg.type === "IS_MANAGER_OPEN") {
    sendResponse({ open: managerWindowId !== null });
    return true;
  }
});

