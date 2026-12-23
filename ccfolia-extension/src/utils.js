// ============================================================
// CCFOLIA 캐릭터 매니저 — 순수 헬퍼 모음
// content.js 및 다른 모듈에서 공용으로 쓰는 상태 없는 함수들.
// (top-level function 선언이라 다음에 로드되는 스크립트에서 전역으로 바로 쓸 수 있다)
// ============================================================
"use strict";

const KEY = {
  chars:   r => `room_characters_${r}`,
  folders: r => `room_folders_${r}`,
  active:  r => `room_active_${r}`,
};

// 확장 프로그램 재로드/업데이트 시 컨텍스트 무효화 체크
function isContextValid() {
  try { return !!chrome.runtime?.id; } catch { return false; }
}
function guardContext() {
  if (isContextValid()) return true;
  showFloatToast('확장이 재로드됨 — 페이지를 새로고침해 주세요', 'error');
  return false;
}

// ── CCFOLIA 패널 감지 ────────────────────────────────────────
// 패널이 접혀있거나 화면 밖에 있어도 제목 텍스트(h6 등)는 DOM에 남아있을 수 있으므로,
// 텍스트만 보지 말고 실제로 화면에 렌더링(가시)되어 있는지도 함께 확인한다.
function isVisible(el) {
  if (!el) return false;
  // visibility:hidden / opacity:0 인 요소는 offsetWidth/Height, getClientRects()가
  // 전부 0이 아니게 나온다(레이아웃 공간은 그대로 차지하므로) — checkVisibility()가
  // 되는 브라우저에선 그걸 우선 쓰고, 안 되면 offsetWidth로 폴백한다.
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }
  return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0;
}

// h6 등 제목 텍스트로 "열려있다"를 판단하면, CCFOLIA가 패널을 화면 밖으로 옮기거나
// 다른 요소 뒤에 깔아두는 방식으로 숨길 때 오판할 수 있다(그런 경우 텍스트는 여전히
// DOM에 남아있고 visibility/opacity/display도 안 바뀌기 때문). 그래서 "제목이 보이는가"가
// 아니라 "실제로 스캔 가능한 캐릭터 행이 화면에 진짜 떠 있는가"를 직접 확인한다.
// display/visibility/opacity는 멀쩡한데 transform 등으로 화면 밖에 그려두는 경우까지
// 잡아내기 위해, 뷰포트에 실제로 걸쳐 있는지도 함께 확인한다.
function isInViewport(el) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 &&
    r.right > 0 && r.bottom > 0 &&
    r.left < window.innerWidth && r.top < window.innerHeight;
}

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
