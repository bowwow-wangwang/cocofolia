// ============================================================
// CCFOLIA 캐릭터 매니저 — BGM 창(업로드 탭)에 내 음악 검색칸 추가
// ============================================================
"use strict";

// CCFOLIA는 지금 보고 있는 탭의 곡만 불러오고 탭을 바꾸면 이전 탭의 곡을 버린다.
// 그래서 검색을 시작하면 탭을 한 바퀴 돌며 곡 이름을 모으고, 원래 탭으로 되돌려 놓는다.
class BgmSearch {
  constructor(hooks) {
    this.hooks = hooks;
    this.songs = new Map();   // 탭 id -> [{ id, name }]
    this.dirs = [];           // [{ id, name }] 화면 순서
    this.drawer = null;
    this.bar = null;
    this.scanned = false;     // 이번에 창을 연 뒤 모든 탭을 확인했는지
    this.task = 0;            // 탭을 움직이는 작업의 번호 — 새 작업이 시작되면 이전 작업은 멈춘다
    this.progress = null;
    this.updateTimer = null;

    // DOM이 바뀔 때마다 확인하되, 채팅 등으로 잦은 변경은 묶어서 처리한다
    new MutationObserver(() => {
      if (this.updateTimer) return;
      this.updateTimer = setTimeout(() => { this.updateTimer = null; this.update(); }, 150);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // MAIN world의 inject.js에 현재 상태를 요청한다 (이벤트는 동기로 처리된다)
  readState() {
    let state = null;
    const onResponse = e => { state = e.detail; };
    window.addEventListener('__ccfolia_media_response', onResponse);
    window.dispatchEvent(new Event('__ccfolia_media_request'));
    window.removeEventListener('__ccfolia_media_response', onResponse);
    return state;
  }

  findDrawer() {
    const input = document.querySelector('[class*="MuiDrawer-paper"] form input[name="url"]');
    const drawer = input?.closest('[class*="MuiDrawer-paper"]');
    return drawer?.querySelector('header') && drawer.querySelector('[class*="MuiDialogContent-root"]') ? drawer : null;
  }

  update() {
    const drawer = this.hooks.isEnabled() && isContextValid() ? this.findDrawer() : null;
    const state = drawer ? this.readState() : null;
    // 유료 라이브러리/사운드마스터 화면이거나 여러 곡을 고르는 중이면 검색칸을 두지 않는다
    if (!state || state.group !== 'library' || state.selecting || !state.dirs.length) { this.remove(); return; }
    this.dirs = state.dirs;
    this.remember(state);
    if (this.drawer !== drawer || !this.bar?.isConnected) this.insert(drawer);
    else if (this.getQuery()) this.render(state);
  }

  // 지금 열린 탭의 곡 목록을 기억해 둔다
  remember(state) {
    const songs = state.songs.filter(s => s.dir === state.tab);
    if (songs.length) this.songs.set(state.tab, songs);
  }

  insert(drawer) {
    this.remove();
    this.drawer = drawer;
    this.scanned = false;
    const bar = document.createElement('div');
    bar.id = 'ccf-bgm-search';
    bar.innerHTML = `
      <style>
        #ccf-bgm-search { flex:none;padding:10px 16px;box-sizing:border-box;color:inherit;font-family:inherit; }
        #ccf-bgm-search input { width:100%;box-sizing:border-box;padding:9px 12px;border-radius:4px;border:1px solid rgba(128,128,128,0.55);background:rgba(128,128,128,0.12);color:inherit;font:inherit;font-size:14px;outline:none; }
        #ccf-bgm-search input:focus { border-color:#f50057; }
        #ccf-bgm-search input::placeholder { color:inherit;opacity:0.6; }
        #ccf-bgm-status { font-size:12px;opacity:0.75;padding-top:8px; }
        #ccf-bgm-status:empty { display:none; }
        #ccf-bgm-results { overflow-y:auto;margin:6px -16px 0; }
        .ccf-bgm-song { display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:11px 16px;border:none;background:none;color:inherit;font:inherit;font-size:15px;text-align:left;cursor:pointer; }
        .ccf-bgm-song:hover, .ccf-bgm-song:focus-visible { background:rgba(128,128,128,0.22);outline:none; }
        .ccf-bgm-song.playing { color:#f50057;font-weight:bold; }
        .ccf-bgm-name { flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .ccf-bgm-dir { flex:none;font-size:12px;opacity:0.7; }
        [data-ccf-bgm-searching] > #ccf-bgm-search { flex:1;min-height:0;display:flex;flex-direction:column; }
        [data-ccf-bgm-searching] > #ccf-bgm-search #ccf-bgm-results { flex:1;min-height:0; }
        [data-ccf-bgm-searching] > [class*="MuiDialogContent-root"] { display:none !important; }
      </style>
      <input type="text" placeholder="내 음악 검색 (모든 탭)" aria-label="내 음악 검색" autocomplete="off" spellcheck="false">
      <div id="ccf-bgm-status" role="status"></div>
      <div id="ccf-bgm-results"></div>`;
    this.bar = bar;
    drawer.querySelector('header').after(bar);

    const input = bar.querySelector('input');
    input.addEventListener('input', () => this.onQueryChange());
    // CCFOLIA의 단축키가 글자 입력에 반응하지 않게 하고, Esc는 창을 닫기 전에 검색부터 지운다
    bar.addEventListener('keydown', e => {
      if (e.key === 'Tab' || (e.key === 'Escape' && !input.value)) return;
      e.stopPropagation();
      if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); this.clear(); input.focus(); }
    });
    // 사용자가 직접 탭을 누르면 검색을 끝내고 그 탭을 보여준다 (우리가 대신 누른 것은 isTrusted가 false)
    drawer.querySelector('header').addEventListener('click', e => {
      if (e.isTrusted && this.getQuery()) this.clear();
    }, { capture: true });
  }

  remove() {
    if (!this.bar) return;
    this.task++;
    this.progress = null;
    this.drawer?.removeAttribute('data-ccf-bgm-searching');
    this.bar.remove();
    this.bar = this.drawer = null;
  }

  getQuery() { return this.bar?.querySelector('input').value.trim() || ''; }

  clear() {
    this.bar.querySelector('input').value = '';
    this.onQueryChange();
  }

  onQueryChange() {
    const query = this.getQuery();
    this.drawer.toggleAttribute('data-ccf-bgm-searching', !!query);
    this.render();
    if (!query) { this.task++; this.progress = null; }
    else if (!this.scanned && !this.progress) this.scan();
  }

  // 대소문자, 그리고 맥에서 올린 파일의 분리된 한글(자모)을 맞춘다
  normalize(s) { return s.normalize('NFC').toLowerCase(); }

  findMatches() {
    const words = this.normalize(this.getQuery()).split(/\s+/);
    return this.dirs.flatMap(dir => (this.songs.get(dir.id) || [])
      .filter(song => { const name = this.normalize(song.name); return words.every(w => name.includes(w)); })
      .map(song => ({ ...song, dirId: dir.id, dirName: dir.name })));
  }

  render(state = this.readState()) {
    const status = this.bar.querySelector('#ccf-bgm-status');
    const results = this.bar.querySelector('#ccf-bgm-results');
    const matches = this.getQuery() ? this.findMatches() : [];
    const text = !this.getQuery() ? ''
      : this.progress ? `다른 탭의 곡을 불러오는 중… (${this.progress})`
      : matches.length ? `${matches.length}곡 — 누르면 바로 재생됩니다` : '일치하는 곡이 없습니다';
    if (status.textContent !== text) status.textContent = text;

    // 내용이 그대로면 다시 그리지 않는다 (DOM 감시가 스스로를 계속 깨우지 않게, 키보드 포커스도 유지되게)
    const playing = new Set(state?.playing || []);
    const key = JSON.stringify(matches.map(m => [m.id, m.name, m.dirName, playing.has(m.id)]));
    if (results.dataset.key === key) return;
    const focusedId = results.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    results.dataset.key = key;
    results.replaceChildren(...matches.map(m => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ccf-bgm-song' + (playing.has(m.id) ? ' playing' : '');
      btn.dataset.id = m.id;
      btn.innerHTML = '<span class="ccf-bgm-name"></span><span class="ccf-bgm-dir"></span>';
      btn.children[0].textContent = m.name;
      btn.title = m.name;
      btn.children[1].textContent = playing.has(m.id) ? `재생 중 · ${m.dirName}` : m.dirName;
      btn.addEventListener('click', () => this.play(m));
      return btn;
    }));
    if (focusedId) results.querySelector(`[data-id="${CSS.escape(focusedId)}"]`)?.focus();
  }

  // 조건이 맞을 때까지 상태를 다시 읽는다. 다른 작업이 시작되거나 창이 닫히면 null
  async waitState(task, test, ms) {
    const until = Date.now() + ms;
    for (;;) {
      if (task !== this.task) return null;
      const state = this.readState();
      if (state && test(state)) return state;
      if (Date.now() > until) return state;
      await new Promise(r => setTimeout(r, 30));
    }
  }

  // 이미 열린 탭을 한 번 더 누르면 CCFOLIA의 탭 편집 메뉴가 뜨므로, 다른 탭일 때만 누른다
  async openTab(task, dirId) {
    if (this.readState()?.tab !== dirId) {
      this.drawer.querySelector(`header [data-ccf-media-dir="${CSS.escape(dirId)}"]`)?.click();
    }
    const state = await this.waitState(task, s => s.tab === dirId, 1000);
    return state?.tab === dirId;
  }

  async scan() {
    const task = ++this.task;
    const startTab = this.readState()?.tab;
    const todo = this.dirs.filter(d => d.id !== startTab);
    for (const [i, dir] of todo.entries()) {
      this.progress = `${i + 1}/${todo.length}`;
      this.render();
      if (!await this.openTab(task, dir.id)) { if (task !== this.task) return; continue; }
      // 빈 탭은 "다 불러왔다"는 신호가 따로 없어서 잠시 기다려 보고 비어 있다고 본다
      const hasSongs = s => s.tab === dir.id && s.songs.some(m => m.dir === dir.id);
      let state = await this.waitState(task, hasSongs, 1200);
      if (!state) return;
      if (hasSongs(state)) {
        await new Promise(r => setTimeout(r, 60)); // 목록이 나뉘어 들어오는 경우
        if (task !== this.task) return;
        state = this.readState() || state;
        this.remember(state);
      } else this.songs.delete(dir.id);
    }
    if (startTab) await this.openTab(task, startTab);
    if (task !== this.task) return;
    this.progress = null;
    this.scanned = true;
    this.render();
  }

  // CCFOLIA의 원래 곡 버튼을 대신 눌러 재생한다 — 음량, 반복, 권한 처리를 그대로 따른다
  async play(song) {
    if (!guardContext()) return;
    const task = ++this.task;
    this.progress = null;
    const inTab = await this.openTab(task, song.dirId);
    if (task !== this.task) return;
    const findRow = () => this.drawer?.querySelector(`[data-ccf-media-id="${CSS.escape(song.id)}"] [class*="MuiListItemButton-root"]`);
    if (inTab) await this.waitState(task, () => !!findRow(), 3000);
    if (task !== this.task) return;
    const row = inTab && findRow();
    if (!row) {
      if (inTab) this.songs.set(song.dirId, (this.songs.get(song.dirId) || []).filter(s => s.id !== song.id));
      this.render();
      this.hooks.showToast(`'${song.name}' 곡을 찾지 못했습니다`, 'error');
      return;
    }
    row.click();
    const state = await this.waitState(task, s => s.playing.includes(song.id), 2500);
    if (task !== this.task || !this.bar) return;
    this.render(state);
    if (state?.playing.includes(song.id)) this.hooks.showToast(`재생: ${song.name}`, 'success');
  }
}
