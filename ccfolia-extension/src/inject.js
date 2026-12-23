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
            const result = {};
            roomChars.ids.forEach(id => {
              const c = roomChars.entities[id];
              if (!c) return;
              const faces = (c.faces || []).map(f => ({
                label: f.label || "",
                imgSrc: f.iconUrl || f.url || null,
              })).filter(f => f.label || f.imgSrc);
              if (faces.length > 0) result[c.name] = { faces };
            });
            return result;
          }
          fiber = fiber.child;
        }
      } catch {}
    }
    return null;
  }

  // content script의 요청을 받아 응답
  window.addEventListener('__ccfolia_store_request', () => {
    const data = readStore();
    window.dispatchEvent(new CustomEvent('__ccfolia_store_response', {
      detail: data
    }));
  });
})();
