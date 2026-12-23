// MAIN world에서 실행 — Redux store 직접 접근 후 content script로 전달
(function() {
  function findStore() {
    for (const el of document.querySelectorAll('*')) {
      const key = Object.keys(el).find(k => k.startsWith('__reactContainer'));
      if (!key) continue;
      let fiber = el[key];
      for (let d = 0; fiber && d < 8; d++) {
        const store = fiber.memoizedProps?.store || fiber.pendingProps?.store;
        if (store?.getState) return store;
        fiber = fiber.child;
      }
    }
    return null;
  }

  function readStore() {
    for (const el of document.querySelectorAll('*')) {
      const key = Object.keys(el).find(k => k.startsWith('__reactContainer'));
      if (!key) continue;
      try {
        let fiber = el[key];
        for (let d = 0; d < 8; d++) {
          if (!fiber) break;
          const store = fiber.memoizedProps?.store || fiber.pendingProps?.store;
          if (store?.getState) {
            const roomChars = store.getState()?.entities?.roomCharacters;
            if (!roomChars?.ids) return null;
            // byId: CCFOLIA 고유 ID 기준(이름이 바뀌거나 같아도 안전), byName: ID를 못 읽었을 때의 폴백
            const result = { byId: {}, byName: {} };
            roomChars.ids.forEach(id => {
              const c = roomChars.entities[id];
              if (!c) return;
              const faces = (c.faces || []).map(f => ({
                label: f.label || "",
                imgSrc: f.iconUrl || f.url || null,
              })).filter(f => f.label || f.imgSrc);
              result.byId[id] = { faces };
              if (faces.length > 0) result.byName[c.name] = { faces };
            });
            return result;
          }
          fiber = fiber.child;
        }
      } catch {}
    }
    return null;
  }

  // 캐릭터 목록의 각 행에 CCFOLIA 고유 ID를 표시 — React 내부 값은 MAIN world에서만 읽을 수 있다.
  // 이벤트는 동기로 처리되므로 content script는 dispatchEvent 직후 바로 data-ccf-char-id를 읽으면 된다.
  function findRowId(el, propName) {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber'));
    let fiber = key ? el[key] : null;
    for (let d = 0; fiber && d < 12; d++) {
      const id = fiber.memoizedProps?.[propName];
      if (typeof id === 'string' && id) return id;
      fiber = fiber.return;
    }
    return null;
  }
  window.addEventListener('__ccfolia_tag_rows', () => {
    document.querySelectorAll('li.MuiListItem-container').forEach(li => {
      let id = null;
      try { id = findRowId(li, 'characterId'); } catch {}
      if (id) li.dataset.ccfCharId = id;
      else delete li.dataset.ccfCharId;
    });
  });

  // 화자 선택 목록의 각 항목에도 고유 ID를 표시 — 이름이 같은 캐릭터를 구분할 수 있는 유일한 값이다
  window.addEventListener('__ccfolia_tag_speakers', () => {
    document.querySelectorAll('[class*="MuiPopover-paper"] [role="button"]').forEach(btn => {
      let id = null;
      try { id = findRowId(btn, 'characterId'); } catch {}
      if (id) btn.dataset.ccfCharId = id;
      else delete btn.dataset.ccfCharId;
    });
  });

  // 메시지에는 캐릭터 ID가 없으므로 이름 + 작성자로 찾고, 그래도 여러 명이면 프로필 이미지(모든 표정 포함)와
  // 색으로 좁힌다. 끝까지 구분되지 않으면 같은 작성자의 같은 이름을 한 묶음으로 본다.
  function findSpeaker(m, chars) {
    let found = chars.filter(c => c.name === m.name && c.owner === m.from);
    const icon = m.iconUrl || null;
    const narrow = test => {
      if (found.length < 2) return;
      const hit = found.filter(test);
      if (hit.length) found = hit;
    };
    narrow(c => (c.iconUrl || null) === icon || (icon && (c.faces || []).some(f => (f.iconUrl || f.url) === icon)));
    narrow(c => c.color === m.color);
    return found.length === 1 ? found[0]._id : `${m.from}|${m.name}`;
  }

  // 채팅 로그의 각 메시지에 고유 ID와 실제 작성 시각(ms)을 표시 — 화면에는 "오늘 16:11"이나 "2026/07/23"처럼
  // 잘린 시각만 나와서 정확한 시간순 정렬에 쓸 수 없다. (수정한 대사도 처음 쓴 시각 기준)
  function toMillis(t) {
    if (typeof t === 'number') return t;
    if (typeof t?.toMillis === 'function') return t.toMillis();
    if (typeof t?.seconds === 'number') return t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6);
    return null;
  }
  window.addEventListener('__ccfolia_tag_messages', () => {
    let messages = null, chars = [];
    try {
      const entities = findStore()?.getState()?.entities;
      messages = entities?.roomMessages?.entities;
      chars = Object.values(entities?.roomCharacters?.entities || {}).filter(Boolean);
    } catch {}
    document.querySelectorAll('ul[role="log"] [class*="MuiListItem-root"]').forEach(item => {
      let id = null, time = null, speaker = null;
      try { id = findRowId(item, 'messageId'); time = toMillis(messages?.[id]?.createdAt); } catch {}
      try { if (messages?.[id]) speaker = findSpeaker(messages[id], chars); } catch {}
      if (id) item.dataset.ccfMsgId = id;
      else delete item.dataset.ccfMsgId;
      if (speaker) item.dataset.ccfMsgSpeaker = speaker;
      else delete item.dataset.ccfMsgSpeaker;
      if (time !== null) item.dataset.ccfMsgTime = String(time);
      else delete item.dataset.ccfMsgTime; // 재활용된 요소에 이전 메시지의 시각이 남지 않게
    });
  });

  // BGM 창: 지금 불러온 곡과 탭, 재생 중인 곡을 알려주고, 탭 버튼과 곡 줄에 고유 ID를 표시한다
  window.addEventListener('__ccfolia_media_request', () => {
    let detail = null;
    try {
      const { entities, app } = findStore().getState();
      const list = e => Object.values(e?.entities || {}).filter(Boolean);
      const songs = list(entities.userMedia);
      const roomId = location.pathname.match(/\/rooms\/([^/?#]+)/)?.[1];
      const room = entities.rooms?.entities?.[roomId];
      const urls = [room?.mediaUrl, room?.soundUrl].filter(Boolean);
      detail = {
        group: app.state.userMediumListGroup,
        tab: app.state.userMediumListLibraryTab,
        selecting: !!app.state.selectingMedia,
        dirs: list(entities.userMediumDirectories).sort((a, b) => a.order - b.order).map(d => ({ id: d._id, name: d.name || '' })),
        songs: songs.sort((a, b) => a.order - b.order).map(m => ({ id: m._id, name: m.name || '', dir: m.dir })),
        playing: songs.filter(m => m.url && urls.includes(m.url)).map(m => m._id),
      };
      const tag = (el, prop, key) => {
        const id = findRowId(el, prop);
        if (id) el.dataset[key] = id;
        else delete el.dataset[key];
      };
      const drawer = document.querySelector('[class*="MuiDrawer-paper"] form input[name="url"]')?.closest('[class*="MuiDrawer-paper"]');
      drawer?.querySelectorAll('header [role="button"], header [role="tab"]').forEach(el => tag(el, 'value', 'ccfMediaDir'));
      drawer?.querySelectorAll('[class*="MuiDialogContent-root"] [class*="MuiListItem-root"]').forEach(el => tag(el, 'mediumId', 'ccfMediaId'));
    } catch {}
    window.dispatchEvent(new CustomEvent('__ccfolia_media_response', { detail }));
  });

  // content script의 요청을 받아 응답
  window.addEventListener('__ccfolia_store_request', () => {
    const data = readStore();
    window.dispatchEvent(new CustomEvent('__ccfolia_store_response', {
      detail: data
    }));
  });
})();
