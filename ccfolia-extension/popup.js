const toggle = document.getElementById('toggle');
const status = document.getElementById('status');

chrome.storage.sync.get({ extension_enabled: true }, d => {
  toggle.checked = d.extension_enabled;
  updateStatus(d.extension_enabled);
});

// 툴바 아이콘을 누르면(= 이 팝업이 열리면) 현재 탭에서 닫아 둔 플로팅 창을 다시 연다.
// 더블클릭 이벤트는 브라우저가 제공하지 않지만, 첫 클릭에 열리므로 더블클릭해도 똑같이 동작한다.
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  if (tab?.id) return chrome.tabs.sendMessage(tab.id, { type: 'SHOW_FLOAT' });
}).catch(() => {}); // CCFOLIA가 아닌 탭이면 받을 곳이 없으므로 무시

toggle.addEventListener('change', () => {
  const enabled = toggle.checked;
  chrome.storage.sync.set({ extension_enabled: enabled });
  updateStatus(enabled);
});

function updateStatus(enabled) {
  status.textContent = enabled ? '활성화됨' : '비활성화됨';
  status.style.color = enabled ? 'var(--accent)' : 'var(--text3)';
}

// ── 색상 테마 설정 ────────────────────────────────────────────
const FIELDS = ['bg', 'surface', 'accent', 'text'];
let themeState = DEFAULT_THEME_STATE;
let editingSlot = null; // null(에디터 닫힘) | 0 | 1 | 2
let draft = null; // 에디터에서 편집 중인 값 { name, bg, surface, accent, text }

const $chips = document.getElementById('theme-chips');
const $editor = document.getElementById('theme-editor');
const $name = document.getElementById('theme-name');

function renderChips() {
  $chips.innerHTML = '';
  $chips.appendChild(makeChip('cocofolia', '코코포리아', COCOFOLIA_THEME.accent, themeState.activeSlot === 'cocofolia', false));
  themeState.slots.forEach((slot, i) => {
    $chips.appendChild(makeChip(i, slot ? slot.name : '빈 슬롯', slot ? slot.accent : null, themeState.activeSlot === i, !slot));
  });
}

function makeChip(id, name, dotColor, selected, empty) {
  const el = document.createElement('div');
  el.className = `theme-chip${selected ? ' selected' : ''}${empty ? ' empty' : ''}`;
  const dot = document.createElement('div');
  dot.className = 'dot';
  dot.style.background = dotColor || 'transparent';
  const label = document.createElement('div');
  label.className = 'chip-name';
  label.textContent = name;
  el.appendChild(dot);
  el.appendChild(label);
  el.addEventListener('click', () => onChipClick(id));
  return el;
}

function onChipClick(id) {
  if (id === 'cocofolia') {
    themeState.activeSlot = 'cocofolia';
    saveThemeState();
    hideEditor();
    renderChips();
    return;
  }
  const slot = themeState.slots[id];
  if (slot) {
    // 저장된 슬롯 — 바로 적용하고, 에디터도 이 값으로 열어서 계속 다듬을 수 있게 한다
    themeState.activeSlot = id;
    saveThemeState();
    openEditor(id, slot);
  } else {
    // 빈 슬롯 — 아직 활성화하지 않고, 지금 화면에 보이는 테마를 시작값으로 에디터만 연다
    const current = getTheme();
    openEditor(id, { name: `슬롯 ${id + 1}`, bg: current.bg, surface: current.surface, accent: current.accent, text: current.text });
  }
  renderChips();
}

function openEditor(slotIndex, values) {
  editingSlot = slotIndex;
  draft = { name: values.name, bg: values.bg, surface: values.surface, accent: values.accent, text: values.text };
  $name.value = draft.name;
  FIELDS.forEach(f => {
    document.getElementById(`c-${f}`).value = draft[f];
    document.getElementById(`c-${f}-hex`).value = draft[f];
  });
  $editor.classList.add('show');
  previewDraft();
}

function hideEditor() {
  editingSlot = null;
  draft = null;
  $editor.classList.remove('show');
}

// 저장 전까지는 storage에 쓰지 않고, 이 팝업 화면에만 즉시 반영해서 미리보기로 쓴다
function previewDraft() {
  applyThemeToDocument(deriveTheme(draft));
}

FIELDS.forEach(f => {
  const colorInput = document.getElementById(`c-${f}`);
  const hexInput = document.getElementById(`c-${f}-hex`);
  colorInput.addEventListener('input', e => {
    draft[f] = e.target.value;
    hexInput.value = e.target.value;
    previewDraft();
  });
  hexInput.addEventListener('input', e => {
    let v = e.target.value.trim();
    if (v && !v.startsWith('#')) v = '#' + v;
    if (/^#[0-9a-f]{6}$/i.test(v)) {
      draft[f] = v.toLowerCase();
      colorInput.value = draft[f];
      previewDraft();
    }
  });
});

document.getElementById('theme-save').addEventListener('click', () => {
  if (editingSlot === null) return;
  const name = $name.value.trim() || `슬롯 ${editingSlot + 1}`;
  themeState.slots[editingSlot] = { name, bg: draft.bg, surface: draft.surface, accent: draft.accent, text: draft.text };
  themeState.activeSlot = editingSlot;
  saveThemeState();
  renderChips();
});

function saveThemeState() {
  chrome.storage.local.set({ [THEME_STORAGE_KEY]: themeState });
}

function loadThemeState() {
  chrome.storage.local.get({ [THEME_STORAGE_KEY]: DEFAULT_THEME_STATE }, d => {
    themeState = d[THEME_STORAGE_KEY];
    renderChips();
  });
}

loadThemeState();
loadAndApplyTheme();
watchThemeChanges();
