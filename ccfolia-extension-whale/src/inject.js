// MAIN world에서 실행 — Redux store 직접 접근 후 content script로 전달
(function() {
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
  function findRowCharacterId(li) {
    const key = Object.keys(li).find(k => k.startsWith('__reactFiber'));
    let fiber = key ? li[key] : null;
    for (let d = 0; fiber && d < 12; d++) {
      const id = fiber.memoizedProps?.characterId;
      if (typeof id === 'string' && id) return id;
      fiber = fiber.return;
    }
    return null;
  }
  window.addEventListener('__ccfolia_tag_rows', () => {
    document.querySelectorAll('li.MuiListItem-container').forEach(li => {
      let id = null;
      try { id = findRowCharacterId(li); } catch {}
      if (id) li.dataset.ccfCharId = id;
      else delete li.dataset.ccfCharId;
    });
  });

  // content script의 요청을 받아 응답
  window.addEventListener('__ccfolia_store_request', () => {
    const data = readStore();
    window.dispatchEvent(new CustomEvent('__ccfolia_store_response', {
      detail: data
    }));
  });
})();
