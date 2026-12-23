// ============================================================
// CCFOLIA 캐릭터 매니저 — 사용자 커스텀 색상 테마
// content script(floating-panel.js 등)와 manager.html, popup.html 양쪽에서
// <script>로 불러와 쓴다. 사용자는 4개 토큰(배경/표면/포인트/글자)만 직접 고르고,
// 나머지(배경2/3, 보조 텍스트, 테두리 등)는 여기서 자동으로 계산해서 만든다.
// ============================================================
"use strict";

const COCOFOLIA_THEME = { bg: '#121212', surface: '#1e1e1e', accent: '#dc004e', text: '#ffffff' };
const THEME_STORAGE_KEY = 'ccf_theme_state';
// activeSlot: 'cocofolia' | 0 | 1 | 2
// slots: 길이 3 배열, 각 칸은 { name, bg, surface, accent, text } 또는 아직 저장 안 됐으면 null
const DEFAULT_THEME_STATE = { activeSlot: 'cocofolia', slots: [null, null, null] };

// ── hex ↔ HSL 변환 ──────────────────────────────────────────
function hexToRgb(hex) {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return { r: 0, g: 0, b: 0 };
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}

function rgbToHex(r, g, b) {
  const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rr: h = ((gg - bb) / d + (gg < bb ? 6 : 0)); break;
      case gg: h = ((bb - rr) / d + 2); break;
      default: h = ((rr - gg) / d + 4); break;
    }
    h *= 60;
  }
  return { h, s, l };
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r, g, b;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

// 밝기를 delta만큼 조절(양수=밝게, 음수=어둡게), 0~1 범위로 클램프
function adjustLightness(hex, delta) {
  const { h, s, l } = hexToHsl(hex);
  return hslToHex(h, s, Math.max(0, Math.min(1, l + delta)));
}

// a와 b를 섞는다(t=0이면 a, t=1이면 b) — 보조 텍스트색을 만들 때, 글자색을 배경색 쪽으로
// 일부 섞어서 "톤다운된 글자색"을 만드는 데 쓴다(불투명도를 낮추는 것과 시각적으로 비슷하지만
// 어디에 올려놔도 항상 또렷하게 보인다는 장점이 있다).
function mixHex(a, b, t) {
  const ca = hexToRgb(a), cb = hexToRgb(b);
  return rgbToHex(
    ca.r + (cb.r - ca.r) * t,
    ca.g + (cb.g - ca.g) * t,
    ca.b + (cb.b - ca.b) * t
  );
}

function hexToRgbTriplet(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `${r},${g},${b}`;
}

// ── 사용자가 고른 4개 토큰으로 전체 팔레트를 만든다 ──────────────
function deriveTheme(base) {
  const { bg, surface, accent, text } = base;
  const isDark = hexToHsl(bg).l < 0.5;
  const dir = isDark ? 1 : -1; // 어두운 배경이면 밝히는 방향, 밝은 배경이면 어둡히는 방향으로 단계색을 만든다
  return {
    bg, surface, accent, text,
    bg2: adjustLightness(bg, dir * 0.05),
    bg3: adjustLightness(bg, dir * 0.11),
    surface2: adjustLightness(surface, dir * 0.06),
    accent2: adjustLightness(accent, isDark ? 0.1 : -0.1),
    text2: mixHex(text, bg, 0.25),
    text3: mixHex(text, bg, 0.55),
    accentRgb: hexToRgbTriplet(accent),
    textRgb: hexToRgbTriplet(text),
  };
}

// manager.html처럼 세밀한 합성(rgba(var(--text-rgb),X)) 대신 미리 합쳐진 값 몇 개만
// 쓰는 CSS를 위한 것 — 매번 다른 알파값을 쓰는 floating-panel.js는 accentRgb/textRgb를
// 직접 rgba()에 조합해서 쓴다.
function derivePresetRgba(theme) {
  return {
    accentSoft: `rgba(${theme.accentRgb},0.18)`,
    border: `rgba(${theme.textRgb},0.08)`,
    border2: `rgba(${theme.textRgb},0.14)`,
  };
}

// ── CSS 변수로 적용 ──────────────────────────────────────────
function applyThemeToDocument(theme, root) {
  root = root || document.documentElement;
  const preset = derivePresetRgba(theme);
  const vars = {
    '--bg': theme.bg, '--bg2': theme.bg2, '--bg3': theme.bg3,
    '--surface': theme.surface, '--surface2': theme.surface2,
    '--accent': theme.accent, '--accent2': theme.accent2,
    '--text': theme.text, '--text2': theme.text2, '--text3': theme.text3,
    '--accent-rgb': theme.accentRgb, '--text-rgb': theme.textRgb,
    '--accent-soft': preset.accentSoft, '--border': preset.border, '--border2': preset.border2,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

// ── 저장된 테마 상태 읽기/쓰기 ───────────────────────────────
function getThemeBase(state) {
  if (state.activeSlot === 'cocofolia') return COCOFOLIA_THEME;
  const slot = state.slots[state.activeSlot];
  return slot || COCOFOLIA_THEME;
}

let _currentTheme = deriveTheme(COCOFOLIA_THEME);
function getTheme() { return _currentTheme; }

// 테마 상태를 읽어 CSS 변수 적용 + 캐시(getTheme()) 갱신까지 한 번에 한다.
function loadAndApplyTheme(root) {
  chrome.storage.local.get({ [THEME_STORAGE_KEY]: DEFAULT_THEME_STATE }, d => {
    _currentTheme = deriveTheme(getThemeBase(d[THEME_STORAGE_KEY]));
    applyThemeToDocument(_currentTheme, root);
  });
}

// 다른 화면(팝업 등)에서 테마를 바꾸면 열려있는 다른 화면(플로팅 패널, 매니저 창)에도
// 실시간으로 반영되도록 감시한다.
function watchThemeChanges(root) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[THEME_STORAGE_KEY] != null) {
      _currentTheme = deriveTheme(getThemeBase(changes[THEME_STORAGE_KEY].newValue || DEFAULT_THEME_STATE));
      applyThemeToDocument(_currentTheme, root);
    }
  });
}
