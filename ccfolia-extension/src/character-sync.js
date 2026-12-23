// ============================================================
// CCFOLIA 캐릭터 매니저 — DOM 스캔, Redux 스토어 읽기, 화자 전환, 패널/다이얼로그 감시
// ============================================================
"use strict";

class CharacterSync {
  constructor(hooks) {
    this.hooks = hooks;
    this.panelScanObserver = null;
    this.dialogObserver = null;
    this.scanDebounceTimer = null;
    this.watchedButtons = new Set();
    this.syncSeq = 0;          // 겹친 동기화 중 마지막 것만 저장하기 위한 번호
    this.rowsSeenRoomId = null; // 이번 접속에서 캐릭터 행을 실제로 본 방 (전원 삭제 판별용)
  }

  // ── CCFOLIA 패널 감지 ────────────────────────────────────────
  isCharacterPanelOpen() {
    return [...document.querySelectorAll('li.MuiListItem-container')].some(li =>
      isVisible(li) && isInViewport(li) && li.querySelector(
        '[aria-label="토큰으로써 화면에 추가"],' +
        '[aria-label="トークンとして画面に追加"],' +
        '[aria-label="토큰을 화면에서 삭제"]'
      )
    );
  }

  tryOpenCharacterPanel() {
    if (this.isCharacterPanelOpen()) return true;
    // 실제로 확인된 버튼(aria-label="내 캐릭터 목록")을 우선 사용 — 확실한 값이라 짐작이 아니다.
    const exactBtn = document.querySelector('button[aria-label="내 캐릭터 목록"]');
    if (exactBtn && isVisible(exactBtn)) { exactBtn.click(); return true; }
    // 폴백: 다른 언어/버전 UI 대비 넓은 텍스트 매칭
    for (const btn of document.querySelectorAll('button,[role="button"]')) {
      if (!isVisible(btn)) continue;
      const label = (btn.getAttribute('aria-label') || btn.title || btn.textContent || "").toLowerCase();
      if (label.includes('キャラクター') || label.includes('캐릭터') || label.includes('character')) {
        btn.click(); return true;
      }
    }
    return false;
  }

  // ── 캐릭터 스캔 ──────────────────────────────────────────────
  // 캐릭터 목록 항목이 "이름 - 마지막 발언 시각" 형태로 시각을 이름에 붙여 보여주는 경우가 있어
  // (채팅 메시지 헤더와 같은 표기 방식) 그 뒤는 잘라내고 순수 이름만 남긴다.
  stripTrailingTimestamp(name) {
    const idx = name.indexOf(' - ');
    return (idx >= 0 ? name.slice(0, idx) : name).trim();
  }

  // 캐릭터 목록 항목의 아바타 이미지(있으면)를 같이 읽어온다 — 없으면 null
  findAvatarIconUrl(li) {
    return li?.querySelector('img[class*="MuiAvatar-img"]')?.src || null;
  }

  scanRawNames() {
    const rawEntries = [];
    window.dispatchEvent(new Event('__ccfolia_tag_rows'));
    // 1순위: 토큰 추가/삭제 버튼(aria-label)이 있는 <li>만 정확히 골라서 스캔.
    // "토큰으로써 화면에 추가"(아직 배치 안 됨)와 "토큰을 화면에서 삭제"(이미 배치됨) 둘 다 체크하므로
    // 캐릭터가 화면에 배치되어 있는지 여부와 무관하게 잡힌다.
    document.querySelectorAll('li.MuiListItem-container').forEach(li => {
      if (!li.querySelector(
        '[aria-label="토큰으로써 화면에 추가"],' +
        '[aria-label="トークンとして画面に追加"],' +
        '[aria-label="토큰을 화면에서 삭제"]'
      )) return;
      const nameEl = li.querySelector('[class*="MuiListItemText-primary"],[class*="ListItemText-primary"]');
      const name = this.stripTrailingTimestamp(nameEl?.textContent || "");
      if (name && name.length <= 50) rawEntries.push({ name, iconUrl: this.findAvatarIconUrl(li), ccfId: li.dataset.ccfCharId || null });
    });

    // 폴백: 위 방식으로 하나도 못 찾았을 때만 — 헤더(h6) 기준으로 패널을 추정해 광범위하게 스캔
    // (버튼 aria-label 문구가 다른 언어/버전으로 바뀌는 경우 대비)
    if (rawEntries.length === 0) {
      const headers = [...document.querySelectorAll('h6,h5,h4,h3')].filter(
        // 채팅의 발언자 이름도 h6라서, 이름에 "캐릭터"가 들어가면 채팅창을 캐릭터 목록으로 착각한다
        h => !h.closest('[role="log"]') &&
          (h.textContent.includes('キャラクター') || h.textContent.includes('캐릭터') || h.textContent.includes('Charact'))
      );
      for (const hdr of headers) {
        // h6가 AppBar(MuiAppBar) 안에 있으면 closest()가 AppBar 자체를 반환하므로
        // AppBar의 부모에서 다시 올라가 외부 패널을 찾는다
        const appBar = hdr.closest('[class*="MuiAppBar"]');
        const panel = appBar
          ? appBar.parentElement?.closest('[class*="MuiPaper"]')
          : hdr.closest('[class*="MuiPaper"]') || hdr.closest('[class*="MuiDialog"]') || hdr.parentElement?.parentElement?.parentElement;
        if (!panel) continue;
        panel.querySelectorAll('[class*="MuiListItemText-primary"],[class*="ListItemText-primary"]').forEach(el => {
          const name = this.stripTrailingTimestamp(el.textContent);
          if (!name || name.length > 50) return;
          const li = el.closest('li');
          rawEntries.push({ name, iconUrl: this.findAvatarIconUrl(li), ccfId: li?.dataset.ccfCharId || null });
        });
      }
    }
    if (rawEntries.length > 0) this.rowsSeenRoomId = getRoomId();
    return rawEntries;
  }

  // 스캔 결과가 저장된 목록과 다른지 — 인원수뿐 아니라 이름/아이콘/순서 변경도 감지한다.
  // 이번 스캔에서 못 읽은 값(null)은 syncAndSend가 이전 값을 유지하므로 비교하지 않는다
  // (비교하면 동기화해도 계속 "다름"으로 나와 반복 실행된다).
  hasListChanged(rawEntries, saved) {
    if (rawEntries.length !== saved.length) return true;
    return rawEntries.some((entry, i) => {
      const cur = saved[i];
      return entry.name !== (cur.originalName || cur.name) ||
        (!!entry.iconUrl && entry.iconUrl !== cur.iconUrl) ||
        (!!entry.ccfId && entry.ccfId !== cur.ccfId);
    });
  }

  // 마지막 캐릭터까지 삭제된 경우 목록을 비운다. 로딩 중이거나 방을 나가는 중에 목록이 잠깐
  // 비어 보이는 것과 구분하기 위해, 이번 접속에서 행을 본 적이 있고 목록 창이 떠 있으며
  // 저장된 캐릭터가 전부 store에서도 사라졌을 때만 처리한다.
  async clearIfAllDeleted(roomId) {
    const isListOpen = () => [...document.querySelectorAll('h6')].some(h =>
      /캐릭터 목록|キャラクター一覧/.test(h.textContent) && isVisible(h) && isInViewport(h));
    if (this.rowsSeenRoomId !== roomId || !isListOpen()) return;
    const storeData = await this.readAllCharactersFromStore();
    if (!storeData || getRoomId() !== roomId || !isListOpen() || this.scanRawNames().length > 0) return;
    chrome.storage.local.get([KEY.chars(roomId), KEY.folders(roomId)], res => {
      const cur = res[KEY.chars(roomId)] || [];
      if (cur.length === 0 || !cur.every(c => c.ccfId && !storeData.byId[c.ccfId])) return;
      this.syncSeq++; // 진행 중이던 이전 동기화가 지운 캐릭터를 되살리지 않게 한다
      const folders = (res[KEY.folders(roomId)] || []).map(f => ({ ...f, charIds: [] }));
      chrome.storage.local.set({ [KEY.chars(roomId)]: [], [KEY.folders(roomId)]: folders, [KEY.active(roomId)]: null });
      this.hooks.toManager({ type: "SYNC_DATA", roomId, characters: [], folders, activeChar: null });
      this.hooks.updateFloatUI([], folders, null);
    });
  }

  // ── Redux store에서 캐릭터 전체 데이터 읽기 ─────────────────
  // Redux store 읽기 — MAIN world의 inject.js에 요청
  readAllCharactersFromStore() {
    return new Promise(resolve => {
      const timeout = setTimeout(() => {
        window.removeEventListener('__ccfolia_store_response', handler);
        resolve(null);
      }, 2000);

      function handler(e) {
        clearTimeout(timeout);
        window.removeEventListener('__ccfolia_store_response', handler);
        // null은 store가 아직 준비되지 않았다는 뜻 — 스탠딩이 없는 것과는 구분된다
        resolve(e.detail || null);
      }

      window.addEventListener('__ccfolia_store_response', handler);
      window.dispatchEvent(new Event('__ccfolia_store_request'));
    });
  }

  // store가 준비될 때까지 재시도
  async readAllCharactersFromStoreWithRetry(retries = 10, baseDelayMs = 1000) {
    for (let i = retries; i > 0; i--) {
      const result = await this.readAllCharactersFromStore();
      if (result !== null) return result;
      await new Promise(r => setTimeout(r, baseDelayMs));
    }
    return null;
  }

  // ── faces 추출 (편집창 DOM — 폴백용) ──────────────────────────
  extractFacesFromDialog() {
    const dialog = document.querySelector('.MuiDialog-container');
    if (!dialog) return null;
    const nameInput = dialog.querySelector('input[name="name"]');
    const charName = nameInput?.value?.trim() || null;
    if (!charName) return null;
    const faces = [];
    dialog.querySelectorAll('input[name^="faces."]').forEach(input => {
      if (!input.name.endsWith('.label')) return;
      const label = input.value.trim();
      const row = input.closest('.sc-ganImS') || input.parentElement?.parentElement?.parentElement;
      const img = row?.querySelector('img.MuiAvatar-img, img[src*="ccfolia"]');
      const imgSrc = img?.src || null;
      if (label || imgSrc) faces.push({ label, imgSrc });
    });
    return { charName, faces };
  }

  // ── 화자 전환 ────────────────────────────────────────────────
  // 실제로 전환 항목을 클릭했으면 true, 못 찾았으면 false로 끝나는 Promise를 돌려준다.
  // 이름이 같은 캐릭터가 있을 수 있어 고유 ID(ccfId)를 우선하고, 이름은 ID를 못 읽을 때만 쓴다.
  async switchCharacter(originalName, ccfId) {
    const selectBtn =
      document.querySelector('[aria-label="캐릭터 선택"]') ||
      document.querySelector('[aria-label="キャラクター選択"]') ||
      [...document.querySelectorAll('button')].find(b => b.querySelector('img[src*="ccfolia"]'));
    if (!selectBtn) return false;
    if (document.querySelector('[class*="MuiPopover-paper"]')) return this.clickInPopover(originalName, ccfId);
    selectBtn.click();
    for (let attempts = 0; attempts < 15; attempts++) {
      await new Promise(r => setTimeout(r, 100));
      if (this.clickInPopover(originalName, ccfId)) return true;
    }
    // 못 찾았으면 우리가 연 선택 창이 화면을 가린 채 남지 않게 닫는다
    document.querySelector('[class*="MuiPopover-paper"]')?.parentElement
      ?.querySelector('[class*="MuiBackdrop-root"]')?.click();
    return false;
  }

  clickInPopover(originalName, ccfId) {
    const popover = document.querySelector('[class*="MuiPopover-paper"]');
    if (!popover) return false;
    if (ccfId) {
      window.dispatchEvent(new Event('__ccfolia_tag_speakers'));
      const tagged = [...popover.querySelectorAll('[data-ccf-char-id]')];
      const target = tagged.find(btn => btn.dataset.ccfCharId === ccfId);
      if (target) { target.click(); return true; }
      if (tagged.length > 0) return false; // ID는 읽히는데 없으면, 이름만 같은 다른 캐릭터를 고르지 않는다
    }
    for (const el of popover.querySelectorAll('[class*="MuiListItemText-primary"],[class*="ListItemText-primary"]')) {
      if (el.textContent.trim() === originalName) {
        const btn = el.closest('[role="button"]') || el.closest('[class*="MuiListItemButton"]') || el.closest('[class*="MuiButtonBase"]');
        if (btn) { btn.click(); return true; }
      }
    }
    return false;
  }

  // ── 캐릭터 데이터 동기화 ─────────────────────────────────────
  async syncAndSend(rawEntries) {
    if (!rawEntries || rawEntries.length === 0) return;
    const roomId = getRoomId();
    if (!roomId) return;
    const seq = ++this.syncSeq;

    // Redux store에서 faces 데이터 읽기 (재시도 포함)
    const storeData = await this.readAllCharactersFromStoreWithRetry();
    if (seq !== this.syncSeq || getRoomId() !== roomId) return; // 기다리는 사이 더 새로운 스캔이 있었거나 방을 나감

    chrome.storage.local.get([KEY.chars(roomId), KEY.folders(roomId), KEY.active(roomId)], result => {
      const existing = result[KEY.chars(roomId)] || [];
      // 폴더는 최근 편집을 반영하기 위해 메모리 상태(floatFolders)를 우선 쓰되,
      // 아직 로드되기 전(방 입장 직후 스캔이 먼저 실행된 경우)이면 메모리가 비어있을 수 있으므로
      // 그럴 땐 스토리지 값으로 폴백한다 — 그렇지 않으면 빈 배열이 저장되어 기존 폴더가 사라진다.
      const floatFolders = this.hooks.getFloatFolders();
      const folders  = floatFolders.length > 0 ? floatFolders : (result[KEY.folders(roomId)] || []);
      const active   = result[KEY.active(roomId)] || null;

      // 중복 이름 처리
      const nameCount = {};
      rawEntries.forEach(e => { nameCount[e.name] = (nameCount[e.name] || 0) + 1; });
      const nameIdx = {};
      const incoming = rawEntries.map((entry, i) => {
        let name = entry.name;
        if (nameCount[entry.name] > 1) {
          nameIdx[entry.name] = (nameIdx[entry.name] || 0) + 1;
          if (nameIdx[entry.name] > 1) name = `${entry.name} #${nameIdx[entry.name]}`;
        }
        return { originalName: entry.name, name, iconUrl: entry.iconUrl, ccfId: entry.ccfId || null, index: i };
      });

      // 1순위: CCFOLIA 고유 ID로 매칭 — 이름을 바꿔도 폴더/크롭/선택 상태가 유지된다.
      const matched = new Map();
      const used = new Set();
      incoming.forEach(inc => {
        const ex = inc.ccfId && existing.find(e => e.ccfId === inc.ccfId && !used.has(e));
        if (ex) { matched.set(inc, ex); used.add(ex); }
      });

      // 2순위(ID가 없는 예전 저장 데이터 등): 원본 이름(originalName) 기준 매칭 — 예전엔 배열 순서(인덱스)로 매칭했는데, 그러면
      // CCFOLIA 쪽 캐릭터 목록 순서가 스캔 사이에 바뀌기만 해도(추가/삭제/정렬 변경 등) 전혀
      // 상관없는 캐릭터의 faces/아이콘/크롭 영역이 엉뚱하게 붙어버리는 문제가 있었다.
      // 이름이 같은 캐릭터가 여러 명일 수도 있어 이름별로 큐를 만들어 순서대로 하나씩 소비한다.
      const existingByName = new Map();
      existing.forEach(ex => {
        if (used.has(ex)) return;
        const key = ex.originalName || ex.name;
        if (!existingByName.has(key)) existingByName.set(key, []);
        existingByName.get(key).push(ex);
      });

      const newChars = incoming.map(inc => {
        let ex = matched.get(inc) || null;
        if (!ex) {
          // 양쪽 다 ID가 있는데 서로 다르면 이름만 같은 다른 캐릭터이므로 제외한다
          const bucket = existingByName.get(inc.originalName) || [];
          const at = bucket.findIndex(e => !(e.ccfId && inc.ccfId));
          if (at >= 0) ex = bucket.splice(at, 1)[0];
        }
        const id = ex ? ex.id : `char_${inc.index}_${Date.now()}`;

        // Redux store에서 faces 읽기 (있으면 우선, 없으면 기존 유지)
        let faces = ex?.faces || [];
        const ccfId = inc.ccfId || ex?.ccfId || null;
        const stored = ccfId ? storeData?.byId[ccfId] : storeData?.byName[inc.originalName];
        if (stored) faces = stored.faces;

        // 목록의 아바타 이미지 — 이번 스캔에서 못 찾았으면(순간적 폴백 아이콘 등) 이전 값 유지
        const iconUrl = inc.iconUrl || ex?.iconUrl || null;
        // 스탠딩 미리보기 크롭 영역 — 스캔 때마다 새로 만들어지는 배열이라 명시적으로 이어받지 않으면
        // 사용자가 설정해둔 값이 재스캔/새로고침마다 조용히 사라진다.
        const cropRegion = ex?.cropRegion || null;

        return { id, ccfId, name: inc.name, originalName: inc.originalName, faces, iconUrl, cropRegion };
      });

      // 제거된 캐릭터 폴더에서도 정리
      const newIds = new Set(newChars.map(c => c.id));
      const removedIds = new Set(existing.filter(c => !newIds.has(c.id)).map(c => c.id));
      const cleanFolders = folders.map(f => ({ ...f, charIds: f.charIds.filter(id => !removedIds.has(id)) }));

      chrome.storage.local.set({
        [KEY.chars(roomId)]: newChars,
        [KEY.folders(roomId)]: cleanFolders,
      });

      // manager에 전달
      this.hooks.toManager({ type: "SYNC_DATA", roomId, characters: newChars, folders: cleanFolders, activeChar: active });
      // 플로팅 UI도 업데이트
      this.hooks.updateFloatUI(newChars, cleanFolders, active);
    });
  }

  // ── 패널 감시 ────────────────────────────────────────────────
  attachButtonWatchers() {
    document.querySelectorAll('button').forEach(btn => {
      if (this.watchedButtons.has(btn)) return;
      const hasClose  = !!btn.querySelector('[data-testid="CloseIcon"]') && btn.classList.contains('MuiIconButton-root');
      const isDelete  = btn.textContent.trim() === '삭제' && btn.classList.contains('MuiButton-textSecondary');
      const isDupe    = btn.textContent.trim() === '복제' && btn.classList.contains('MuiButton-textPrimary');
      if (!hasClose && !isDelete && !isDupe) return;
      this.watchedButtons.add(btn);
      btn.addEventListener('click', () => {
        if (hasClose) this.scheduleDialogCloseSync();
        else setTimeout(() => { if (this.isCharacterPanelOpen()) { const r = this.scanRawNames(); if (r.length) this.syncAndSend(r); }}, 800);
      });
    });
  }

  scheduleDialogCloseSync() {
    let wait = 0;
    const timer = setInterval(() => {
      wait++;
      if (!document.querySelector('.MuiDialog-container') && this.isCharacterPanelOpen()) {
        clearInterval(timer);
        setTimeout(() => { const r = this.scanRawNames(); if (r.length) this.syncAndSend(r); }, 300);
      } else if (wait >= 5) clearInterval(timer);
    }, 100);
  }

  startPanelWatcher(roomId) {
    if (this.panelScanObserver) this.panelScanObserver.disconnect();
    let lastOpen = this.isCharacterPanelOpen();
    let justOpened = false;
    this.panelScanObserver = new MutationObserver(() => {
      if (!isContextValid()) { this.panelScanObserver.disconnect(); return; }
      const nowOpen = this.isCharacterPanelOpen();
      if (!lastOpen && nowOpen) {
        justOpened = true; // 패널을 새로 열었으면 목록이 같아도 스탠딩까지 한 번 새로 읽는다
      }
      if (nowOpen) {
        this.attachButtonWatchers();
        clearTimeout(this.scanDebounceTimer);
        this.scanDebounceTimer = setTimeout(() => {
          if (!this.isCharacterPanelOpen()) return;
          const r = this.scanRawNames();
          chrome.storage.local.get([KEY.chars(roomId)], res => {
            const cur = res[KEY.chars(roomId)] || [];
            if (r.length > 0 && (justOpened || this.hasListChanged(r, cur))) {
              justOpened = false;
              this.syncAndSend(r);
            }
          });
        }, 600);
      } else if (this.rowsSeenRoomId === roomId) {
        clearTimeout(this.scanDebounceTimer);
        this.scanDebounceTimer = setTimeout(() => this.clearIfAllDeleted(roomId), 600);
      }
      lastOpen = nowOpen;
    });
    // 이름 변경은 텍스트 노드 값만, 아이콘 변경은 src만 바뀌므로 childList만으로는 감지되지 않는다
    this.panelScanObserver.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src'],
    });
  }

  // 편집창 열림 감시 → faces 저장
  startDialogWatcher() {
    if (this.dialogObserver) this.dialogObserver.disconnect();
    let lastOpen = !!document.querySelector('.MuiDialog-container');
    this.dialogObserver = new MutationObserver(() => {
      if (!isContextValid()) { this.dialogObserver.disconnect(); return; }
      const nowOpen = !!document.querySelector('.MuiDialog-container');
      if (!lastOpen && nowOpen) {
        setTimeout(() => {
          const data = this.extractFacesFromDialog();
          if (!data || data.faces.length === 0) return;
          const roomId = getRoomId();
          if (!roomId) return;
          chrome.storage.local.get([KEY.chars(roomId)], r => {
            const chars = r[KEY.chars(roomId)] || [];
            // 편집창에서는 이름만 알 수 있으므로 동명이인이면 건너뛴다 (창을 닫을 때 고유 ID로 다시 읽는다)
            const same = chars.filter(c => (c.originalName || c.name) === data.charName);
            const c = same.length === 1 ? same[0] : null;
            if (c) { c.faces = data.faces; chrome.storage.local.set({ [KEY.chars(roomId)]: chars }); }
          });
        }, 600);
      }
      lastOpen = nowOpen;
    });
    this.dialogObserver.observe(document.body, { childList: true, subtree: true });
  }

  // 확장 ON/OFF 적용 — 꺼지면 감시/자동동작을 전부 중지, 켜지면 현재 방 기준으로 재시작
  stopWatchers() {
    if (this.panelScanObserver) { this.panelScanObserver.disconnect(); this.panelScanObserver = null; }
    if (this.dialogObserver) { this.dialogObserver.disconnect(); this.dialogObserver = null; }
  }
}
