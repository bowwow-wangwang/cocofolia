// ============================================================
// CCFOLIA 캐릭터 매니저 — 장면 캡처: 메시지 선택(체크박스 주입/파싱/선택바)
// ============================================================
"use strict";

function findChatLog() {
  return document.querySelector('ul[role="log"]');
}

// 방 제목 추출 — h6(subtitle2 + noWrap) 안에 시스템명 캡션(span)이 같이 있는 걸 찾아
// 첫 텍스트 노드(방 제목)만 취하고, 시스템명 span은 제외한다
// (capture-editor의 openCaptureEditor에서 쓰는 상태 없는 순수 함수라 전역으로 둔다)
function getRoomTitle() {
  for (const h of document.querySelectorAll('h6.MuiTypography-subtitle2.MuiTypography-noWrap')) {
    if (h.querySelector('span[class*="MuiTypography-caption"]')) {
      return (h.childNodes[0]?.textContent || '').trim();
    }
  }
  return '';
}

// 대사 본문만 읽는다. 수정한 대사 끝에 CCFOLIA가 붙이는 "[편집 완료]"는 본문 글자가 아니라
// 별도의 caption span이므로 그 요소만 뺀다 — 글자로 찾아 지우지 않기 때문에 사용자가 직접 친
// "[편집 완료]"나 괄호 지문은 그대로 남고, 다른 언어의 표시도 똑같이 빠진다.
function getMessageNodes(textEl) {
  const last = textEl.lastElementChild;
  const isEditedMark = last && last === textEl.lastChild &&
    last.matches('span[class*="MuiTypography-caption"]') && /^\s*\[[^\]]+\]\s*$/.test(last.textContent);
  const nodes = [...textEl.childNodes];
  return isEditedMark ? nodes.slice(0, -1) : nodes;
}
function getMessageText(textEl) {
  return getMessageNodes(textEl).map(n => n.textContent).join('');
}
// 주사위 결과("(1D100<=75) ... ＞ 56 ＞ 보통 성공")는 CCFOLIA가 본문 뒤에 별도의 body2 span으로 붙인다.
function isDiceResult(node) {
  return node.nodeType === Node.ELEMENT_NODE && node.matches('span[class*="MuiTypography-body2"]');
}

class CaptureSelection {
  constructor(hooks) {
    this.hooks = hooks;
    this.captureModeActive = false;
    this.chatLogObserver = null;
    this.captureSelections = new Map(); // syntheticId -> { name, color, segments, posOrder, timeOrder, clickOrder, faceImg }
    this.captureOrderFallback = 0;
    this.captureClickSeq = 0;
    this.captureOrderMode = 'time'; // 'time' | 'click' — 캡처 미리보기에서의 메시지 정렬 기준
    this.$capBar = null;
    this.capToastTimer = null;
    // 가리기 — 프로필/이름은 캐릭터(speaker) 단위로(모든 대사에 적용), 대사는 각 선택 항목의 maskRanges에 둔다
    this.maskedAvatars = new Set();
    this.maskedNames = new Set();
    this.drag = null; // 드래그 선택 중일 때의 상태 (startDragSelect 참고)
  }

  // 대사/지문 파싱 — 괄호 깊이만 추적, 안의 따옴표·대괄호는 무시하고 소괄호 짝만 본다
  parseMessageSegments(text) {
    const segments = [];
    let depth = 0, buf = '';
    for (const ch of text) {
      if (ch === '(') {
        if (depth === 0) {
          if (buf) segments.push({ type: 'dialogue', text: buf });
          buf = ''; depth = 1;
          continue;
        }
        depth++; buf += ch; continue;
      }
      if (ch === ')') {
        if (depth === 1) {
          if (buf) segments.push({ type: 'action', text: buf });
          buf = ''; depth = 0;
          continue;
        }
        if (depth > 1) { depth--; buf += ch; continue; }
        buf += ch; continue; // 짝 안 맞는 ')' → 그냥 텍스트
      }
      buf += ch;
    }
    if (buf) segments.push({ type: depth > 0 ? 'action' : 'dialogue', text: buf });
    return segments;
  }

  // 주사위 결과는 안에 괄호가 있어도 지문으로 나누지 않고 통째로 한 덩어리(dice)로 둔다
  buildSegments(textEl) {
    const segments = [];
    let buf = '';
    const flush = () => { if (buf.trim()) segments.push(...this.parseMessageSegments(buf)); buf = ''; };
    for (const node of getMessageNodes(textEl)) {
      if (!isDiceResult(node)) { buf += node.textContent; continue; }
      flush();
      // 반복 굴림(x3 1D4)은 "#1\n결과\n\n#2\n결과"로 오므로 "#1 결과"씩 한 줄로 붙인다
      const text = node.textContent.trim().replace(/^(#\d+)\n/gm, '$1 ').replace(/\n{2,}/g, '\n');
      if (text) segments.push({ type: 'dice', text });
    }
    flush();
    return segments;
  }

  // 채팅 로그 안에서의 순번 — 가상 스크롤 래퍼의 data-index(위에서부터 0, 1, 2...)를 쓴다.
  // 예전엔 translateY(Npx) 좌표를 읽었는데 CCFOLIA가 translate3d로 바꾸면서 읽지 못하게 됐다.
  extractMessageOrder(item) {
    const index = parseInt(item.closest('[data-index]')?.getAttribute('data-index'), 10);
    return Number.isFinite(index) ? index : null;
  }

  // 실제 작성 시각 — inject.js가 CCFOLIA 데이터에서 읽어 준 값을 우선 쓰고(이벤트는 동기로 처리된다),
  // 못 읽었을 때만 화면의 글자를 해석한다.
  getMessageTime(item, timeText) {
    const exact = Number(item.dataset.ccfMsgTime);
    return exact > 0 ? exact : this.parseMessageTimestamp(timeText);
  }

  // 화면에 보이는 "오늘/어제 HH:MM" 같은 상대 시각 텍스트를 실제 타임스탬프로 변환한다.
  // 오래된 메시지는 "2026/07/23"처럼 날짜만 나온다(그날 0시로 취급).
  // 같은 탭 안에서의 위치(data-index)는 탭이 다르면 서로 비교가 안 되므로,
  // 여러 탭에서 고른 메시지를 시간순으로 올바르게 섞으려면 이 값이 필요하다.
  // 분 단위까지만 파싱 가능(초 단위 정보는 화면에 없음) — 실패하면 null.
  parseMessageTimestamp(timeText) {
    if (!timeText) return null;
    const ymd = timeText.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?\s*$/);
    if (ymd) return new Date(+ymd[1], +ymd[2] - 1, +ymd[3], +(ymd[4] || 0), +(ymd[5] || 0)).getTime();
    const m = timeText.match(/(오늘|어제|今日|昨日)?\s*(\d{1,2}):(\d{2})\s*$/);
    if (!m) return null;
    const hour = parseInt(m[2], 10);
    const minute = parseInt(m[3], 10);
    if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
    const date = new Date();
    date.setHours(hour, minute, 0, 0);
    if (m[1] === '어제' || m[1] === '昨日') date.setDate(date.getDate() - 1);
    return date.getTime();
  }

  injectCaptureCheckbox(item) {
    const nameEl = item.querySelector('h6[class*="MuiListItemText-primary"]');
    const textEl = item.querySelector('p[class*="MuiListItemText-secondary"]');
    if (!nameEl || !textEl) return;

    let chk = item.querySelector('.ccf-capchk');
    // 내용을 지운 대사는 캡처하면 이름만 있는 빈칸이 되므로 선택할 수 없게 한다
    if (!getMessageText(textEl).trim()) {
      if (chk) { this.captureSelections.delete(chk.dataset.capId); chk.remove(); this.updateCaptureBar(); }
      return;
    }
    if (!chk) {
      if (!item.style.position) item.style.position = 'relative';
      chk = document.createElement('button');
      chk.type = 'button';
      chk.className = 'ccf-capchk';
      chk.title = '캡처에 포함 (누른 채 위아래로 끌면 한 번에 선택)';
      item.appendChild(chk);
      chk.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        this.startDragSelect(item, e);
      });
      // 마우스는 pointerdown에서 이미 처리했으므로 키보드(Enter/Space)로 누른 경우만 처리한다
      chk.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        if (e.detail !== 0) return;
        this.tagMessages();
        this.setItemSelected(item, !this.captureSelections.has(this.getMessageId(item)));
        this.updateCaptureBar();
        this.refreshCheckboxNumbers();
      });
    }

    // 탭 전환 시 CCFOLIA가 같은 위치의 DOM 요소를 재활용해 내용만 바꿔치기하는 경우가 있어서,
    // "이미 체크박스가 있으니 끝"이 아니라 매번 지금 메시지 기준으로 체크 표시를 다시 맞춘다.
    // 이렇게 안 하면 재활용된 요소에 이전(다른 탭) 메시지의 체크 상태가 그대로 남는다.
    const id = this.getMessageId(item);
    chk.dataset.capId = id;
    chk.classList.toggle('checked', this.captureSelections.has(id));
  }

  scanChatLogForCheckboxes() {
    const log = findChatLog();
    if (!log) return;
    this.tagMessages();
    log.querySelectorAll('[class*="MuiListItem-root"]').forEach(item => this.injectCaptureCheckbox(item));
    this.refreshCheckboxNumbers();
  }

  // 클릭순 모드에서 체크박스에 몇 번째로 선택했는지 번호를 보여준다 — 나중에 미리보기에서
  // 어떤 순서로 캡처될지 헷갈리지 않게 하기 위함. captureSelections는 Map이라 체크한 순서
  // 그대로 순회되므로 그 순서를 그대로 순번으로 쓴다(중간에 해제했다가 다시 체크해도,
  // 해제된 항목은 Map에서 빠졌다가 맨 뒤에 다시 붙으므로 순번이 자동으로 맞게 갱신된다).
  // textContent로 넣으면 채팅 로그 감시용 MutationObserver(childList/characterData)가
  // 그 변경을 다시 감지해서 재스캔 → 재표시 → 재감지로 무한 루프에 빠진다 — 그래서 텍스트
  // 노드 대신 data-rank 속성 + CSS content(attr)로 표시한다(속성 변경은 이 옵저버가 안 봄).
  refreshCheckboxNumbers() {
    const showNumbers = this.captureOrderMode === 'click';
    const rankMap = new Map();
    if (showNumbers) {
      let rank = 0;
      for (const id of this.captureSelections.keys()) rankMap.set(id, ++rank);
    }
    document.querySelectorAll('.ccf-capchk').forEach(chk => {
      const rank = rankMap.get(chk.dataset.capId);
      if (rank) {
        chk.dataset.rank = String(rank);
        chk.classList.add('numbered');
      } else {
        delete chk.dataset.rank;
        chk.classList.remove('numbered');
      }
    });
  }

  startChatCaptureObserver() {
    const log = findChatLog();
    if (!log) return;
    if (this.chatLogObserver) this.chatLogObserver.disconnect();
    this.chatLogObserver = new MutationObserver(() => {
      if (!this.captureModeActive) return;
      if (!isContextValid()) { this.chatLogObserver.disconnect(); return; }
      this.scanChatLogForCheckboxes();
    });
    // characterData까지 감시해야 한다 — 탭 전환 시 CCFOLIA가 노드를 새로 추가/삭제하지 않고
    // 재활용된 요소의 텍스트 노드 내용만 바꿔치기하는 경우가 있는데, 그건 childList가 아니라
    // characterData 변이라서 이것도 켜두지 않으면 탭 전환을 아예 감지하지 못한다.
    this.chatLogObserver.observe(log, { childList: true, subtree: true, characterData: true });
  }

  // inject.js가 화면의 각 메시지에 고유 ID와 작성 시각을 표시하게 한다 (이벤트는 동기로 처리된다)
  tagMessages() {
    window.dispatchEvent(new Event('__ccfolia_tag_messages'));
  }

  readMessage(item) {
    const nameEl = item.querySelector('h6[class*="MuiListItemText-primary"]');
    const textEl = item.querySelector('p[class*="MuiListItemText-secondary"]');
    return {
      nameEl,
      textEl,
      name: (nameEl.childNodes[0]?.textContent || '').trim(),
      timeText: nameEl.querySelector('span')?.textContent.trim() || '',
      text: getMessageText(textEl),
    };
  }

  // 고유 ID를 못 읽었을 때만 이름+시각+내용을 합쳐 쓴다 — 오래된 메시지는 날짜만 표시돼서
  // 같은 사람이 같은 날 같은 말("ㅋㅋ" 등)을 여러 번 하면 서로 구분되지 않기 때문.
  getMessageId(item) {
    if (item.dataset.ccfMsgId) return item.dataset.ccfMsgId;
    const m = this.readMessage(item);
    return `${m.name}__${m.timeText}__${m.text}`;
  }

  buildSelection(item) {
    const { nameEl, textEl, name, timeText } = this.readMessage(item);
    const posOrder = this.extractMessageOrder(item);
    // 대화에 실제로 표시되는 프로필(아바타) 이미지를 그대로 사용 — 빈 아바타(blank.gif)는 제외
    const avatarImg = item.querySelector('img[class*="MuiAvatar-img"]');
    const faceImg = (avatarImg && avatarImg.src && !/\/blank\.gif$/.test(avatarImg.src)) ? avatarImg.src : null;
    return {
      name,
      speaker: item.dataset.ccfMsgSpeaker || name, // 이름이 같은 다른 캐릭터와 구분하는 값
      color: nameEl.style.color || null,
      // 비밀 주사위도 화면에 보이는 그대로 담는다 (굴린 사람은 결과, 다른 참가자는 "Secret dice")
      segments: this.buildSegments(textEl),
      posOrder: posOrder !== null ? posOrder : 1e9 + (this.captureOrderFallback++),
      timeOrder: this.getMessageTime(item, timeText),
      clickOrder: this.captureClickSeq++,
      faceImg,
      maskRanges: [], // 가린 글자 범위 { seg, start, end, group } — 한 번에 가린 범위끼리 group이 같다
    };
  }

  setItemSelected(item, selected) {
    const id = this.getMessageId(item);
    if (selected && !this.captureSelections.has(id)) this.captureSelections.set(id, this.buildSelection(item));
    if (!selected) this.captureSelections.delete(id);
    item.querySelector('.ccf-capchk')?.classList.toggle('checked', selected);
  }

  // ── 드래그 선택 ───────────────────────────────────────────────
  // 체크박스를 누른 채 끌면 시작 대사부터 지금 대사까지를 시작 대사와 같은 상태로 맞춘다
  // (빈 체크박스에서 시작하면 선택, 체크된 곳에서 시작하면 해제). 끌었다가 되돌아오면
  // 범위에서 빠진 대사는 원래 상태로 돌아간다. 끌지 않고 떼면 하나만 바뀌므로 클릭과 같다.
  startDragSelect(item, e) {
    this.endDragSelect();
    const log = findChatLog();
    if (!log) return;
    this.tagMessages();
    // 스크롤하면 위쪽 메시지가 더 불려와 순번(data-index)이 밀릴 수 있으므로 작성 시각을 우선 쓴다
    const useTime = !!item.dataset.ccfMsgTime;
    const keyOf = el => useTime ? (Number(el.dataset.ccfMsgTime) || null) : this.extractMessageOrder(el);
    const anchor = keyOf(item);
    const selected = !this.captureSelections.has(this.getMessageId(item));
    if (anchor === null) { // 순서를 알 수 없으면 하나만 바꾼다
      this.setItemSelected(item, selected);
      this.updateCaptureBar();
      this.refreshCheckboxNumbers();
      return;
    }
    const abort = new AbortController();
    const opt = { signal: abort.signal };
    // touched: 이번 드래그가 건드린 메시지 id -> { key, before(원래 선택 데이터 또는 undefined) }
    this.drag = { log, keyOf, anchor, selected, touched: new Map(), y: e.clientY, abort, frame: 0 };
    log.classList.add('ccf-cap-dragging');
    document.addEventListener('pointermove', ev => {
      if (!(ev.buttons & 1)) { this.endDragSelect(); return; } // 창 밖에서 버튼을 뗀 경우
      this.drag.y = ev.clientY;
      this.updateDragSelect();
    }, opt);
    document.addEventListener('pointerup', () => this.endDragSelect(), opt);
    document.addEventListener('pointercancel', () => this.endDragSelect(), opt);
    window.addEventListener('blur', () => this.endDragSelect(), opt);
    this.applyDragRange(anchor);
    const tick = () => {
      if (!this.drag) return;
      this.autoScrollDrag();
      this.drag.frame = requestAnimationFrame(tick);
    };
    this.drag.frame = requestAnimationFrame(tick);
  }

  // 채팅창 위/아래 끝에 가까이 대고 있으면 그쪽으로 스크롤하며 계속 선택한다
  autoScrollDrag() {
    const { log, y } = this.drag;
    const r = log.getBoundingClientRect();
    const EDGE = 36, MAX = 14;
    const over = y < r.top + EDGE ? y - (r.top + EDGE) : y > r.bottom - EDGE ? y - (r.bottom - EDGE) : 0;
    if (!over) return;
    const before = log.scrollTop;
    log.scrollTop += Math.max(-MAX, Math.min(MAX, Math.sign(over) * Math.ceil(Math.abs(over) / 4)));
    if (log.scrollTop !== before) this.updateDragSelect();
  }

  // 지금 마우스 높이에 있는 메시지까지 범위를 맞춘다
  updateDragSelect() {
    const { log, keyOf, y } = this.drag;
    const lr = log.getBoundingClientRect();
    const cy = Math.max(lr.top + 1, Math.min(lr.bottom - 1, y));
    this.scanChatLogForCheckboxes(); // 스크롤로 새로 나타난 메시지에도 ID/시각/체크박스를 붙인다
    let nearest = null, dist = Infinity;
    log.querySelectorAll('.ccf-capchk').forEach(chk => {
      const r = chk.parentElement.getBoundingClientRect();
      const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
      if (d < dist && keyOf(chk.parentElement) !== null) { dist = d; nearest = chk.parentElement; }
    });
    if (nearest) this.applyDragRange(keyOf(nearest));
  }

  applyDragRange(current) {
    const { log, keyOf, anchor, selected, touched } = this.drag;
    const from = Math.min(anchor, current), to = Math.max(anchor, current);
    // 범위에서 빠진 메시지는 원래대로 — 스크롤로 화면에서 사라진 것도 id로 되돌린다
    for (const [id, t] of touched) {
      if (t.key >= from && t.key <= to) continue;
      if (t.before) this.captureSelections.set(id, t.before);
      else this.captureSelections.delete(id);
      touched.delete(id);
    }
    log.querySelectorAll('.ccf-capchk').forEach(chk => {
      const item = chk.parentElement;
      const key = keyOf(item);
      const id = this.getMessageId(item);
      if (key !== null && key >= from && key <= to && !touched.has(id)) {
        touched.set(id, { key, before: this.captureSelections.get(id) });
        this.setItemSelected(item, selected);
      }
      chk.classList.toggle('checked', this.captureSelections.has(id));
    });
    this.updateCaptureBar();
    this.refreshCheckboxNumbers();
  }

  endDragSelect() {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    cancelAnimationFrame(drag.frame);
    drag.abort.abort();
    drag.log.classList.remove('ccf-cap-dragging');
    // 아래에서 위로 끌었어도 클릭순에서는 대화 순서대로 번호가 붙도록, 이번에 추가된 것만 다시 매긴다
    const added = [...drag.touched]
      .filter(([id, t]) => drag.selected && !t.before && this.captureSelections.has(id))
      .sort((a, b) => a[1].key - b[1].key);
    for (const [id] of added) {
      const sel = this.captureSelections.get(id);
      this.captureSelections.delete(id);
      sel.clickOrder = this.captureClickSeq++;
      this.captureSelections.set(id, sel);
    }
    this.refreshCheckboxNumbers();
  }

  toggleCaptureMode() {
    this.captureModeActive = !this.captureModeActive;
    const btn = document.getElementById('ccf-float-capture');
    if (this.captureModeActive) {
      const log = findChatLog();
      if (!log) {
        this.captureModeActive = false;
        showFloatToast('채팅창을 먼저 열어주세요', 'error');
        return;
      }
      if (btn) btn.style.color = 'var(--accent)';
      this.scanChatLogForCheckboxes();
      this.startChatCaptureObserver();
      this.showCaptureBar();
      this.showCapToast('체크박스를 누른 채 위아래로 끌면 한 번에 선택됩니다');
    } else {
      if (btn) btn.style.color = '';
      this.stopCaptureMode();
    }
  }

  stopCaptureMode() {
    this.endDragSelect();
    this.clearMasks();
    if (this.chatLogObserver) { this.chatLogObserver.disconnect(); this.chatLogObserver = null; }
    document.querySelectorAll('.ccf-capchk').forEach(el => el.remove());
    this.captureSelections.clear();
    this.captureOrderMode = 'time'; // 다음 캡처 세션은 항상 기본값(시간순)으로 시작
    this.hideCaptureBar();
    this.broadcastCaptureState();
  }

  clearMasks() {
    this.maskedAvatars.clear();
    this.maskedNames.clear();
    this.captureSelections.forEach(it => { it.maskRanges.length = 0; });
  }

  // 정렬 기준(시간순/클릭순) 변경 — 캡처바 버튼과 매니저 외부창의 SET_CAPTURE_ORDER 메시지
  // 둘 다 여기로 들어온다.
  setCaptureOrderMode(mode) {
    if (this.captureOrderMode === mode) return;
    this.captureOrderMode = mode;
    if (this.$capBar) {
      this.$capBar.querySelector('#ccf-cap-order-time').classList.toggle('active', mode === 'time');
      this.$capBar.querySelector('#ccf-cap-order-click').classList.toggle('active', mode === 'click');
    }
    // 정렬 기준이 바뀌면 이전 선택이 헷갈릴 수 있어 초기화한다
    this.captureSelections.clear();
    this.scanChatLogForCheckboxes();
    this.updateCaptureBar();
    this.showCapToast(mode === 'time' ? '시간순으로 변경되었습니다 (선택 초기화됨)' : '클릭순으로 변경되었습니다 (선택 초기화됨)');
  }

  // 매니저 외부창에도 캡처 상태(켜짐 여부/선택 개수/정렬 방식)를 실시간으로 보여주기 위한 동기화.
  broadcastCaptureState() {
    this.hooks.toManager({
      type: 'CAPTURE_STATE',
      active: this.captureModeActive,
      count: this.captureSelections.size,
      orderMode: this.captureOrderMode,
    });
  }

  // ── 선택바 ────────────────────────────────────────────────────
  // 캡처바 근처 전용 토스트 — showFloatToast는 (드래그로 어디 있을지 모르는) 작은 플로팅
  // 패널 안에 뜨기 때문에, 캡처바 버튼을 눌렀을 때 반응이 엉뚱한 곳에서 나타나 보였다.
  showCapToast(msg) {
    let t = document.getElementById('ccf-cap-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'ccf-cap-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.capToastTimer);
    this.capToastTimer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  ensureCaptureBar() {
    if (this.$capBar) return this.$capBar;
    const bar = document.createElement('div');
    bar.id = 'ccf-capbar';
    bar.innerHTML = `
      <div class="ccf-capordertoggle">
        <button id="ccf-cap-order-time" class="active" title="여러 탭에 나눠 친 채팅도 실제 시각 순서로 정렬됩니다">시간순으로 캡처</button>
        <button id="ccf-cap-order-click" title="체크한 순서 그대로 정렬됩니다">클릭순으로 캡처</button>
      </div>
      <span class="ccf-capcount">0개 선택됨</span>
      <button id="ccf-cap-preview">미리보기</button>
      <button id="ccf-cap-cancel">취소</button>
    `;
    document.body.appendChild(bar);

    bar.querySelector('#ccf-cap-order-time').addEventListener('click', () => this.setCaptureOrderMode('time'));
    bar.querySelector('#ccf-cap-order-click').addEventListener('click', () => this.setCaptureOrderMode('click'));

    bar.querySelector('#ccf-cap-preview').addEventListener('click', () => this.hooks.openCaptureEditor());
    bar.querySelector('#ccf-cap-cancel').addEventListener('click', () => {
      this.captureModeActive = false;
      const btn = document.getElementById('ccf-float-capture');
      if (btn) btn.style.color = '';
      this.stopCaptureMode();
    });
    this.$capBar = bar;
    return bar;
  }
  showCaptureBar() {
    const bar = this.ensureCaptureBar();
    bar.querySelector('#ccf-cap-order-time').classList.toggle('active', this.captureOrderMode === 'time');
    bar.querySelector('#ccf-cap-order-click').classList.toggle('active', this.captureOrderMode === 'click');
    bar.style.display = 'flex';
    this.updateCaptureBar();
  }
  hideCaptureBar() { if (this.$capBar) this.$capBar.style.display = 'none'; }
  updateCaptureBar() {
    if (this.$capBar) this.$capBar.querySelector('.ccf-capcount').textContent = `${this.captureSelections.size}개 선택됨`;
    this.broadcastCaptureState();
  }
}
