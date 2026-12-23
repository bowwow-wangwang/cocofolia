// ============================================================
// CCFOLIA 캐릭터 매니저 — 플로팅 UI(캐릭터 매니저 패널)
// ============================================================
"use strict";

class FloatingPanel {
  constructor(hooks) {
    this.hooks = hooks;
    this.$float = null;
    this.$floatContent = null;
    this.floatState = { minimized: false, externalMode: false };
    this.isExternalMode = false;

    // 플로팅 UI 전용 상태 (manager와 별개로 유지)
    this.floatChars = [];
    this.floatFolders = [];
    this.floatActive = null;
    this.floatSearch = '';
    this.floatToastTimer = null;
    this.floatDraggingCharId = null;

    // 스탠딩 크롭 영역 편집기 상태
    this.cropEditorChar = null;
    this.cropState = { x: 0, y: 0, size: 1, nw: 0, nh: 0 }; // x,y,size는 원본 이미지 "너비" 기준 0~1 비율
    this.cropDragMode = null;
    this.cropStartPointer = null;
    this.cropStartState = null;
  }

  createFloatingUI() {
    if (document.getElementById('ccf-float')) return;

    // 사용자 커스텀 색상 테마 적용 — CSS 변수로 문서 루트에 걸어두면, #ccf-float 본체뿐
    // 아니라 형제로 따로 붙는 캡처바/배경조절창/캡처편집창/이미지확대창까지 전부 물려받는다.
    loadAndApplyTheme();
    watchThemeChanges();

    const style = document.createElement('style');
    style.textContent = `
      #ccf-float {
        position:fixed;bottom:20px;right:20px;width:380px;
        background:var(--bg);border:1px solid rgba(var(--text-rgb),0.12);
        border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,0.5);
        z-index:999999;font-family:'Segoe UI','Noto Sans KR',sans-serif;
        font-size:12px;color:var(--text);display:flex;flex-direction:column;
        height:420px;min-width:320px;min-height:260px;
      }
      #ccf-float-resize {
        position:absolute;right:2px;bottom:2px;width:14px;height:14px;
        cursor:nwse-resize;z-index:2;
        background:linear-gradient(135deg, transparent 0 40%, rgba(var(--text-rgb),0.35) 40% 46%, transparent 46% 60%, rgba(var(--text-rgb),0.35) 60% 66%, transparent 66% 100%);
      }
      #ccf-float.minimized #ccf-float-resize { display:none; }
      #ccf-float.minimized { min-height:0 !important; }
      #ccf-float-header {
        display:flex;align-items:center;gap:7px;padding:9px 10px;
        background:var(--bg2);border-radius:12px 12px 0 0;cursor:move;
        border-bottom:1px solid rgba(var(--text-rgb),0.08);flex-shrink:0;user-select:none;
      }
      #ccf-float.minimized #ccf-float-header { border-radius:12px; border-bottom:none; }
      #ccf-float.minimized #ccf-float-body { display:none; }
      .ccf-fb { background:none;border:none;cursor:pointer;color:var(--text3);font-size:12px;padding:2px 4px;border-radius:4px;line-height:1;display:inline-flex;align-items:center;justify-content:center; }
      .ccf-fb:hover { color:var(--text);background:rgba(var(--text-rgb),0.08); }
      #ccf-float-update { color:#3ba55d;font-size:16px; }
      #ccf-float-update:hover { color:#4fc373;background:rgba(59,165,93,0.18); }
      #ccf-float-update[hidden] { display:none; }
      .ccf-fb.accent:hover { color:var(--accent);background:rgba(var(--accent-rgb),0.15); }
      .ccf-icon { width:1em;height:1em;display:inline-block;vertical-align:middle; }
      #ccf-float-body { display:flex;flex-direction:column;flex:1;min-height:0;border-radius:0 0 12px 12px;overflow:hidden; }
      #ccf-float-search-row { display:flex;gap:5px;padding:6px 8px;background:var(--bg2);border-bottom:1px solid rgba(var(--text-rgb),0.08);flex-shrink:0; }
      #ccf-float-search { flex:1;background:var(--surface);border:1px solid rgba(var(--text-rgb),0.14);border-radius:4px;padding:3px 7px;color:var(--text);font-size:11px;outline:none; }
      #ccf-float-search::placeholder { color:var(--text3); }
      #ccf-float-search:focus { border-color:var(--accent); }
      #ccf-float-addfolder { background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:4px;padding:3px 7px;color:var(--text2);font-size:11px;cursor:pointer;white-space:nowrap; }
      #ccf-float-addfolder:hover { background:rgba(var(--accent-rgb),0.18);border-color:var(--accent);color:var(--accent2); }
      #ccf-float-list { flex:1;overflow-y:auto;padding:6px;scrollbar-width:thin;scrollbar-color:var(--surface2) transparent; }
      #ccf-float-list::-webkit-scrollbar { width:3px; }
      #ccf-float-list::-webkit-scrollbar-thumb { background:var(--surface2);border-radius:3px; }
      #ccf-float-chars { width:150px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid rgba(var(--text-rgb),0.08);overflow:hidden; }
      .ccff-empty { text-align:center;padding:20px 10px;color:var(--text3);font-size:11px;line-height:1.7; }
      .ccff-empty-icon { font-size:26px;opacity:0.5;margin-bottom:6px; }
      .ccff-folder { margin-bottom:3px; }
      .ccff-folder-header { display:flex;align-items:center;gap:5px;padding:5px 7px;border-radius:5px;background:var(--surface);border:1px solid rgba(var(--text-rgb),0.08);cursor:pointer;user-select:none; }
      .ccff-folder-header:hover { background:var(--surface2); }
      .ccff-folder-arrow { font-size:9px;color:var(--text3);transition:transform .2s;flex-shrink:0;display:inline-flex;align-items:center; }
      .ccff-folder.open .ccff-folder-arrow { transform:rotate(90deg); }
      .ccff-folder-name { flex:1;font-size:11px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
      .ccff-folder-count { font-size:10px;color:var(--text3);background:var(--bg3);padding:1px 4px;border-radius:6px; }
      .ccff-fbtn { background:none;border:none;cursor:pointer;color:var(--text3);font-size:10px;padding:1px 3px;border-radius:3px; }
      .ccff-fbtn:hover { color:var(--text); }
      .ccff-folder-body { padding:2px 0 2px 10px;display:none; }
      .ccff-folder.open .ccff-folder-body { display:block; }
      .ccff-char { display:flex;align-items:center;gap:6px;padding:5px 7px;border-radius:4px;cursor:pointer;margin-bottom:1px;border:1px solid transparent; }
      .ccff-char:hover { background:var(--surface);border-color:rgba(var(--text-rgb),0.08); }
      .ccff-char.active { background:rgba(var(--accent-rgb),0.18);border-color:var(--accent); }
      .ccff-avatar { width:20px;height:20px;border-radius:50%;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:600;flex-shrink:0;color:var(--accent2);overflow:hidden; }
      .ccff-avatar-img { width:100%;height:100%;object-fit:cover;object-position:top center; }
      .ccff-name { flex:1;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
      .ccff-label { font-size:10px;color:var(--text3);font-style:italic; }
      .ccff-unfoldered-lbl { font-size:10px;color:var(--text3);padding:3px 4px 1px; }
      #ccf-float-toast { position:absolute;bottom:6px;left:50%;transform:translateX(-50%) translateY(6px);background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:5px;padding:4px 10px;font-size:10px;opacity:0;transition:all .2s;pointer-events:none;white-space:nowrap;display:flex;align-items:center;gap:4px; }
      #ccf-float-toast.show { opacity:1;transform:translateX(-50%) translateY(0); }
      #ccf-float-toast.on-page { position:fixed;bottom:32px;z-index:1000004;max-width:90vw;padding:8px 16px;font-size:13px;font-family:'Segoe UI','Noto Sans KR',sans-serif;color:var(--text); }
      #ccf-float-toast.success { border-color:var(--accent);color:var(--accent); }
      #ccf-float-toast.error { border-color:#ff6b5b;color:#ff6b5b; }
      #ccf-float.external-mode, #ccf-float.user-closed { display:none !important; }
      .ccff-char.dragging { opacity:0.4; }
      .ccff-folder-header.drag-over { background:rgba(var(--accent-rgb),0.25) !important; border-color:var(--accent) !important; }
      .ccff-folder-body.drag-over { background:rgba(var(--accent-rgb),0.08); }
      .ccff-unfoldered-lbl.drag-over { background:rgba(var(--text-rgb),0.08);border-radius:4px; }

      /* 스탠딩 서브패널 */
      #ccf-float-main { display:flex;flex:1;min-height:0; }
      #ccf-float-chars { width:140px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid rgba(var(--text-rgb),0.08); }
      #ccf-float-sub { flex:1;display:flex;flex-direction:column;min-width:0; }
      #ccf-float-sub-header { padding:4px 7px;font-size:10px;font-weight:600;color:var(--accent2);background:var(--surface);border-bottom:1px solid rgba(var(--text-rgb),0.08);flex-shrink:0;display:flex;align-items:center;gap:3px; }
      #ccf-float-sub-title { flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
      #ccf-float-sub-list { flex:1;overflow-y:auto;padding:4px;display:grid;grid-template-columns:repeat(auto-fill, minmax(64px, 1fr));gap:3px;align-content:start;scrollbar-width:thin;scrollbar-color:var(--surface2) transparent; }
      #ccf-float-sub-list::-webkit-scrollbar { width:3px; }
      #ccf-float-sub-list::-webkit-scrollbar-thumb { background:var(--surface2);border-radius:3px; }
      .ccff-face-item { display:flex;flex-direction:column;align-items:center;gap:3px;padding:3px;border-radius:5px;background:rgba(var(--text-rgb),0.03);border:1px solid transparent;cursor:pointer; }
      .ccff-face-item:hover { background:var(--surface);border-color:rgba(var(--text-rgb),0.08); }
      .ccff-face-thumb-wrap { width:100%;aspect-ratio:1/1;border-radius:4px;overflow:hidden;background:var(--bg3);position:relative; }
      .ccff-face-thumb { width:100%;height:100%;object-fit:cover;object-position:top center;display:block; }
      .ccff-face-thumb-empty { width:100%;aspect-ratio:1/1;border-radius:4px;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-size:14px; }
      .ccff-face-label { font-size:9px;color:var(--text);text-align:center;word-break:break-all;line-height:1.2;width:100%; }
      .ccff-face-label.empty { color:var(--text3);font-style:italic; }
      .ccff-sub-empty { padding:12px 6px;text-align:center;font-size:10px;color:var(--text3);line-height:1.6;grid-column:1/-1; }
      #ccf-float-crop-btn { background:none;border:none;color:var(--text3);cursor:pointer;padding:2px;border-radius:4px;flex-shrink:0;display:flex;align-items:center;font-size:11px; }
      #ccf-float-crop-btn:hover { color:var(--text);background:rgba(var(--text-rgb),0.1); }
      #ccf-float-crop-btn:disabled { opacity:0.3;cursor:default; }
      #ccf-float-crop-btn:disabled:hover { background:none; }

      /* 스탠딩 크롭 영역 설정 오버레이 (플로팅용) */
      #ccf-float-crop-overlay { display:none;position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:1000001;align-items:center;justify-content:center; }
      #ccf-float-crop-overlay.show { display:flex; }
      .ccff-crop-modal { background:var(--bg2);border:1px solid rgba(var(--text-rgb),0.16);border-radius:12px;padding:16px;width:min(280px, 90vw);box-shadow:0 8px 40px rgba(0,0,0,0.6); }
      .ccff-crop-modal-title { font-size:12px;font-weight:700;margin-bottom:10px;color:var(--text); }
      .ccff-crop-modal-title span { color:var(--accent2); }
      .ccff-crop-source-frame { position:relative;width:100%;touch-action:none;line-height:0; }
      .ccff-crop-source-frame img { width:100%;height:auto;display:block;border-radius:6px; }
      .ccff-crop-box { position:absolute;border:2px solid var(--accent);box-shadow:0 0 0 2000px rgba(0,0,0,0.45);cursor:move;border-radius:3px; }
      .ccff-crop-box .ccff-crop-handle { position:absolute;right:-7px;bottom:-7px;width:14px;height:14px;border-radius:50%;background:var(--accent);border:2px solid var(--bg2);cursor:nwse-resize; }
      .ccff-crop-hint { font-size:10px;color:var(--text3);margin-top:10px;line-height:1.6; }
      .ccff-crop-actions { display:flex;align-items:center;gap:6px;margin-top:12px; }
      .ccff-crop-actions button { background:rgba(var(--text-rgb),0.06);border:1px solid rgba(var(--text-rgb),0.14);border-radius:5px;padding:5px 9px;color:var(--text2);font-size:11px;cursor:pointer; }
      .ccff-crop-actions button:hover { background:rgba(var(--text-rgb),0.12); }
      .ccff-crop-actions .ccff-crop-save { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600; }
      .ccff-crop-actions .ccff-crop-save:hover { background:var(--accent2); }

      /* 이미지 확대 오버레이 (플로팅용) */
      #ccf-float-imgoverlay { display:none;position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:1000000;align-items:center;justify-content:center;flex-direction:column;cursor:pointer; }
      #ccf-float-imgoverlay.show { display:flex; }
      #ccf-float-imgoverlay img { max-width:80vw;max-height:80vh;object-fit:contain;object-position:top;border-radius:8px;cursor:default; }
      #ccf-float-imgoverlay-label { margin-top:8px;font-size:12px;color:rgba(255,255,255,0.7);pointer-events:none; }

      /* 장면 캡처 — 채팅 메시지에 주입되는 체크박스 */
      .ccf-capchk {
        position:absolute;top:6px;left:6px;width:20px;height:20px;z-index:5;
        border:2px solid rgba(255,255,255,0.4);border-radius:5px;cursor:pointer;
        background:rgba(18,18,18,0.85);padding:0;
      }
      .ccf-capchk { touch-action:none; }
      .ccf-cap-dragging, .ccf-cap-dragging * { user-select:none !important; }
      .ccf-capchk.checked { background:var(--accent);border-color:var(--accent); }
      /* CSS content:url()만으로 표시 — JS로 DOM(textContent/innerHTML)을 건드리면
         채팅 로그 감시용 MutationObserver가 재트리거돼 무한 루프에 빠지므로(과거에 겪음),
         체크 표시는 클래스 토글(속성 변경, 감시 대상 아님)만으로 CSS가 그리게 한다.
         아이콘 색은 항상 포인트 색 배경 위 흰색이라 currentColor 대신 고정값(%23ffffff)을 박아넣었다. */
      .ccf-capchk.checked::after {
        content:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="%23ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>');
        position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
      }
      /* 클릭순 모드에서는 체크마크 대신 몇 번째로 선택했는지 번호를 보여준다.
         data-rank 속성 + content:attr()로 표시 — 채팅 로그 감시용 MutationObserver가
         텍스트 노드 변경을 감지해 무한 재스캔 루프에 빠지는 걸 피하기 위해 textContent 대신 이 방식을 쓴다. */
      .ccf-capchk.numbered::after {
        content:attr(data-rank);position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
        color:#fff;font-size:11px;font-weight:700;line-height:1;
      }
      #ccf-capbar {
        position:fixed;bottom:24px;left:50%;transform:translateX(-50%);
        background:var(--bg2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:10px;
        box-shadow:0 8px 32px rgba(0,0,0,0.5);padding:8px 12px;display:none;align-items:center;gap:10px;
        flex-wrap:wrap;justify-content:center;max-width:92vw;
        z-index:999998;font-family:'Segoe UI','Noto Sans KR',sans-serif;font-size:12px;color:var(--text);
      }
      #ccf-capbar .ccf-capcount { color:var(--accent2);font-weight:600;white-space:nowrap; }
      #ccf-capbar button {
        background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:5px 10px;color:var(--text);font-size:12px;cursor:pointer;white-space:nowrap;
      }
      #ccf-capbar button:hover { background:rgba(var(--accent-rgb),0.18);border-color:var(--accent); }
      #ccf-capbar button.primary { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600; }
      #ccf-capbar button.primary:hover { background:var(--accent2); }
      .ccf-capordertoggle { display:flex;gap:4px; }
      .ccf-capordertoggle button.active { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600; }
      .ccf-capordertoggle button.active::before {
        content:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="%23ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>');
        display:inline-block;vertical-align:-1px;margin-right:3px;
      }
      .ccf-capordertoggle button.active:hover { background:var(--accent2); }
      #ccf-cap-toast {
        position:fixed;bottom:78px;left:50%;transform:translateX(-50%) translateY(6px);
        background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:6px 14px;font-size:11px;color:var(--text);opacity:0;transition:all .2s;
        pointer-events:none;white-space:nowrap;z-index:999999;
      }
      #ccf-cap-toast.show { opacity:1;transform:translateX(-50%) translateY(0); }
      #ccf-cap-editor-toast {
        position:fixed;bottom:5vh;left:50%;transform:translateX(-50%) translateY(6px);
        background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:7px 16px;font-size:12px;color:var(--text);opacity:0;transition:all .2s;
        pointer-events:none;white-space:nowrap;z-index:1000002;
      }
      #ccf-cap-editor-toast.show { opacity:1;transform:translateX(-50%) translateY(0); }

      /* 배경 이미지 위치·확대/축소 조절 단계 */
      #ccf-bgcrop {
        display:none;position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:1000003;
        align-items:center;justify-content:center;font-family:'Segoe UI','Noto Sans KR',sans-serif;
      }
      #ccf-bgcrop.show { display:flex; }
      #ccf-bgcrop-panel {
        background:var(--bg);border:1px solid rgba(var(--text-rgb),0.14);border-radius:12px;
        box-shadow:0 8px 40px rgba(0,0,0,0.6);width:90vw;max-width:520px;
        height:75vh;max-height:75vh;
        display:flex;flex-direction:column;overflow:hidden;
      }
      #ccf-bgcrop-head {
        padding:10px 14px;background:var(--bg2);border-bottom:1px solid rgba(var(--text-rgb),0.08);
        color:var(--text);font-size:13px;font-weight:600;flex-shrink:0;
      }
      #ccf-bgcrop-canvas-wrap {
        flex:1;min-height:0;overflow:auto;background:var(--bg3);display:flex;align-items:center;justify-content:center;padding:14px;
      }
      #ccf-bgcrop-canvas { width:auto;height:auto;max-width:100%;max-height:60vh;border-radius:6px;cursor:grab; }
      #ccf-bgcrop-controls { padding:12px 14px;display:flex;flex-direction:column;gap:8px;border-top:1px solid rgba(var(--text-rgb),0.08);flex-shrink:0; }
      #ccf-bgcrop-hint { font-size:10px;color:var(--text3);line-height:1.4; }
      .ccf-bgcrop-actions { display:flex;gap:6px;margin-top:4px; }
      .ccf-bgcrop-actions button {
        flex:1;background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:7px 0;color:var(--text);font-size:12px;cursor:pointer;
      }
      .ccf-bgcrop-actions button.primary { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600; }
      .ccf-bgcrop-actions button.primary:hover { background:var(--accent2); }
      .ccf-bgcrop-actions button:not(.primary):hover { background:rgba(var(--text-rgb),0.08); }

      #ccf-capeditor {
        display:none;position:fixed;inset:0;background:rgba(0,0,0,0.75);z-index:1000001;
        align-items:center;justify-content:center;font-family:'Segoe UI','Noto Sans KR',sans-serif;
      }
      #ccf-capeditor.show { display:flex; }
      #ccf-capeditor-panel {
        background:var(--bg);border:1px solid rgba(var(--text-rgb),0.14);border-radius:12px;
        box-shadow:0 8px 40px rgba(0,0,0,0.6);width:90vw;max-width:760px;max-height:88vh;
        display:flex;flex-direction:column;overflow:hidden;
      }
      #ccf-capeditor-head {
        padding:10px 14px;background:var(--bg2);border-bottom:1px solid rgba(var(--text-rgb),0.08);
        display:flex;align-items:center;gap:8px;color:var(--text);font-size:13px;font-weight:600;flex-shrink:0;
      }
      #ccf-capeditor-body { display:flex;flex:1;min-height:0; }
      #ccf-cap-canvas-wrap { position:relative;flex:1;min-height:0;overflow:auto;background:var(--bg3);display:flex;align-items:center;justify-content:center;padding:14px; }
      /* width/height:auto + max-width/max-height 조합으로 비율을 유지한 채 화면 안에
         맞춰 축소된다(메시지가 많아 캔버스가 아주 길어져도 스크롤 없이 전체가 보임).
         실제 저장 파일 해상도는 canvas.width/height 그대로라 영향 없다. */
      #ccf-cap-canvas { width:auto;height:auto;max-width:100%;max-height:75vh;box-shadow:0 4px 20px rgba(0,0,0,0.5);border-radius:6px; }
      #ccf-cap-canvas-wrap.masking { align-items:flex-start; }
      #ccf-cap-canvas-wrap.masking #ccf-cap-canvas { width:100%;max-height:none; }
      #ccf-cap-canvas-wrap.masking #ccf-cap-canvas { user-select:none; }
      .ccf-cap-mask-hover { position:absolute;pointer-events:none;outline:2px solid var(--accent2);background:rgba(var(--accent-rgb),0.2);z-index:2;border-radius:2px; }
      .ccf-cap-mask-hover.dragging { outline:none;border-radius:0;background:rgba(var(--accent-rgb),0.55); }
      #ccf-cap-mask-hint { font-size:10px;color:var(--text2);line-height:1.5; }
      #ccf-cap-mask-hint[hidden] { display:none; }
      .ccf-cap-gif-overlay { position:absolute;pointer-events:none; }
      #ccf-capeditor-controls {
        width:200px;flex-shrink:0;border-left:1px solid rgba(var(--text-rgb),0.08);padding:12px;
        display:flex;flex-direction:column;gap:14px;overflow-y:auto;color:var(--text);
      }
      .ccf-cap-field { display:flex;flex-direction:column;gap:6px; }
      .ccf-cap-field label { font-size:11px;color:var(--text2);font-weight:600; }
      .ccf-cap-bgcolor-row { display:flex;gap:6px; }
      #ccf-cap-bgcolor-hex {
        flex:1;min-width:0;height:30px;background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:0 8px;color:var(--text);font-size:12px;font-family:monospace;outline:none;
      }
      #ccf-cap-bgcolor-hex:focus { border-color:var(--accent); }
      .ccf-cap-bgpalette { display:flex;gap:6px; }
      .ccf-cap-swatch {
        position:relative;width:22px;height:22px;border-radius:5px;cursor:pointer;
        border:1px solid rgba(var(--text-rgb),0.14);padding:0;
      }
      /* 지금 배경색으로 적용된 칸을 표시 — updatePaletteActiveState()가 색이 바뀔 때마다 토글 */
      .ccf-cap-swatch.active { border-color:var(--accent);box-shadow:0 0 0 2px rgba(var(--accent-rgb),0.5); }
      .ccf-cap-swatch.empty {
        background:rgba(var(--text-rgb),0.04);display:flex;align-items:center;justify-content:center;
        color:var(--text3);font-size:14px;line-height:1;
      }
      .ccf-cap-swatch.empty:hover { background:rgba(var(--text-rgb),0.1);color:var(--text); }
      .ccf-cap-swatch-del {
        position:absolute;top:-5px;right:-5px;width:14px;height:14px;border-radius:50%;
        background:#ff6b5b;color:#fff;border:none;display:none;align-items:center;justify-content:center;
        cursor:pointer;padding:0;
      }
      .ccf-cap-swatch-del .ccf-icon { width:9px;height:9px; }
      .ccf-cap-swatch:hover .ccf-cap-swatch-del { display:flex; }
      .ccf-cap-textbtns { display:flex;gap:6px; }
      .ccf-cap-textbtns button {
        flex:1;background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:6px 0;color:var(--text);font-size:11px;cursor:pointer;
      }
      .ccf-cap-textbtns button.active { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700; }
      #ccf-capeditor input[type=color] {
        width:44px;flex-shrink:0;height:30px;border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        background:none;cursor:pointer;padding:0;
      }
      #ccf-capeditor input[type=file] { font-size:10px;color:var(--text2);width:100%; }
      .ccf-cap-bgimage-btns { display:flex;gap:6px; }
      .ccf-cap-bgimage-btns button {
        flex:1;background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:5px 0;color:var(--text);font-size:11px;cursor:pointer;
      }
      .ccf-cap-bgimage-btns button:hover { background:rgba(var(--text-rgb),0.08); }
      .ccf-cap-actions { margin-top:auto;display:flex;flex-direction:column;gap:6px; }
      .ccf-cap-actions button {
        background:var(--surface2);border:1px solid rgba(var(--text-rgb),0.14);border-radius:6px;
        padding:7px 0;color:var(--text);font-size:12px;cursor:pointer;
      }
      .ccf-cap-actions button.primary { background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600; }
      .ccf-cap-actions button.primary:hover { background:var(--accent2); }
      .ccf-cap-actions button:not(.primary):hover { background:rgba(var(--text-rgb),0.08); }
    `;
    document.head.appendChild(style);

    const el = document.createElement('div');
    el.id = 'ccf-float';
    el.innerHTML = `
      <div id="ccf-float-header">
        <button class="ccf-fb" id="ccf-float-update" title="업그레이드" hidden>${ICONS.download}</button>
        <img src="${chrome.runtime.getURL('icons/icon48.png')}" style="width:20px;height:20px;border-radius:5px;flex-shrink:0">
        <div style="flex:1;min-width:0">
          <div style="font-size:11px;font-weight:600">캐릭터 매니저</div>
          <div id="ccf-float-room" style="font-size:10px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">로딩 중...</div>
        </div>
        <button class="ccf-fb" id="ccf-float-rescan" title="재스캔">${ICONS.refresh}</button>
        <button class="ccf-fb" id="ccf-float-autofill" title="자동 라벨: ON (클릭하여 끄기)" style="color:var(--accent)">${ICONS.tag}</button>
        <button class="ccf-fb" id="ccf-float-capture" title="장면 캡처">${ICONS.camera}</button>
        <button class="ccf-fb accent" id="ccf-float-external" title="외부 창으로 열기">${ICONS.externalLink}</button>
        <button class="ccf-fb" id="ccf-float-minimize" title="접기">${ICONS.minimize}</button>
        <button class="ccf-fb" id="ccf-float-close" title="닫기 (툴바의 확장 아이콘을 누르면 다시 열림)">${ICONS.close}</button>
      </div>
      <div id="ccf-float-body">
        <div id="ccf-float-search-row">
          <input id="ccf-float-search" type="text" placeholder="캐릭터 검색..." />
          <button id="ccf-float-addfolder">＋ 폴더</button>
        </div>
        <div id="ccf-float-main">
          <div id="ccf-float-chars">
            <div id="ccf-float-list"></div>
          </div>
          <div id="ccf-float-sub">
            <div id="ccf-float-sub-header"><span id="ccf-float-sub-title">스탠딩</span><button id="ccf-float-crop-btn" title="이 캐릭터의 스탠딩 미리보기 크롭 영역 설정" disabled>${ICONS.crop}</button></div>
            <div id="ccf-float-sub-list">
              <div class="ccff-sub-empty">캐릭터를<br>클릭하세요</div>
            </div>
          </div>
        </div>
      </div>
      <div id="ccf-float-toast"></div>
      <div id="ccf-float-resize" title="크기 조절"></div>
    `;

    // 이미지 확대 오버레이 (body에 추가)
    const overlay = document.createElement('div');
    overlay.id = 'ccf-float-imgoverlay';
    overlay.innerHTML = `<img id="ccf-float-overlay-img" src="" alt=""><div id="ccf-float-overlay-label"></div>`;
    overlay.addEventListener('click', () => overlay.classList.remove('show'));
    document.body.appendChild(overlay);

    // 스탠딩 크롭 영역 설정 오버레이 (body에 추가 — 플로팅 패널 크기와 무관하게 화면 전체를 덮어야 해서)
    const cropOverlay = document.createElement('div');
    cropOverlay.id = 'ccf-float-crop-overlay';
    cropOverlay.innerHTML = `
      <div class="ccff-crop-modal">
        <div class="ccff-crop-modal-title">미리보기 영역 설정 — <span id="ccf-float-crop-charname"></span></div>
        <div class="ccff-crop-source-frame" id="ccf-float-crop-frame">
          <img id="ccf-float-crop-img" src="" alt="">
          <div class="ccff-crop-box" id="ccf-float-crop-box"><div class="ccff-crop-handle" id="ccf-float-crop-handle"></div></div>
        </div>
        <div class="ccff-crop-hint">박스 안을 드래그하면 이동, 손잡이(●)로 크기 조절 — 이 캐릭터의 모든 스탠딩에 함께 적용됩니다.</div>
        <div class="ccff-crop-actions">
          <button id="ccf-float-crop-reset">기본값으로</button>
          <span style="flex:1"></span>
          <button id="ccf-float-crop-cancel">취소</button>
          <button class="ccff-crop-save" id="ccf-float-crop-save">저장</button>
        </div>
      </div>
    `;
    document.body.appendChild(cropOverlay);
    document.body.appendChild(el);
    this.$float = el;
    this.$floatContent = el.querySelector('#ccf-float-list');

    // 스탠딩 크롭 영역 설정 — 편집기 조작(드래그 이동/손잡이 리사이즈)
    const cropBoxEl = document.getElementById('ccf-float-crop-box');
    cropBoxEl.addEventListener('pointerdown', e => {
      if (e.target.id === 'ccf-float-crop-handle') return;
      this.cropDragMode = 'move';
      this.cropStartPointer = { x: e.clientX, y: e.clientY };
      this.cropStartState = { ...this.cropState };
      cropBoxEl.setPointerCapture(e.pointerId);
    });
    document.getElementById('ccf-float-crop-handle').addEventListener('pointerdown', e => {
      e.stopPropagation();
      this.cropDragMode = 'resize';
      this.cropStartPointer = { x: e.clientX, y: e.clientY };
      this.cropStartState = { ...this.cropState };
      cropBoxEl.setPointerCapture(e.pointerId);
    });
    cropBoxEl.addEventListener('pointermove', e => {
      if (!this.cropDragMode) return;
      const frameW = document.getElementById('ccf-float-crop-frame').clientWidth;
      const dxFrac = (e.clientX - this.cropStartPointer.x) / frameW;
      const dyFrac = (e.clientY - this.cropStartPointer.y) / frameW;
      if (this.cropDragMode === 'move') {
        this.cropState.x = this.cropStartState.x + dxFrac;
        this.cropState.y = this.cropStartState.y + dyFrac;
      } else {
        this.cropState.size = this.cropStartState.size + Math.max(dxFrac, dyFrac);
      }
      this.clampCropState();
      this.renderCropBox();
    });
    cropBoxEl.addEventListener('pointerup', () => { this.cropDragMode = null; });
    cropBoxEl.addEventListener('pointercancel', () => { this.cropDragMode = null; });

    document.getElementById('ccf-float-crop-reset').addEventListener('click', () => {
      this.cropState.x = 0; this.cropState.y = 0; this.cropState.size = 1;
      this.renderCropBox();
    });
    document.getElementById('ccf-float-crop-cancel').addEventListener('click', () => this.closeCropEditor());
    cropOverlay.addEventListener('click', e => {
      if (e.target.id === 'ccf-float-crop-overlay') this.closeCropEditor();
    });
    document.getElementById('ccf-float-crop-save').addEventListener('click', () => {
      if (!this.cropEditorChar) return;
      const region = { x: this.cropState.x, y: this.cropState.y, size: this.cropState.size };
      this.saveCropRegion(this.cropEditorChar.id, region);
      this.closeCropEditor();
    });

    // 페이지 재로드 후 매니저 창이 열려 있으면 외부 모드 복원
    chrome.runtime.sendMessage({ type: "IS_MANAGER_OPEN" }, response => {
      if (response?.open) {
        el.classList.add('external-mode');
        this.isExternalMode = true;
      }
    });

    // 위치 복원
    chrome.storage.local.get(['float_pos'], r => {
      if (r.float_pos) { el.style.bottom = 'auto'; el.style.top = r.float_pos.top; el.style.left = r.float_pos.left; el.style.right = 'auto'; }
    });

    // 크기 복원 (리사이즈 핸들로 조절한 값)
    chrome.storage.local.get({ float_size: { width: 380, height: 420 } }, r => {
      el.style.width = r.float_size.width + 'px';
      el.style.height = r.float_size.height + 'px';
    });

    // 드래그
    let isDragging = false, ox = 0, oy = 0;
    el.querySelector('#ccf-float-header').addEventListener('mousedown', e => {
      if (e.target.tagName === 'BUTTON') return;
      isDragging = true;
      const r = el.getBoundingClientRect();
      ox = e.clientX - r.left; oy = e.clientY - r.top;
    });
    document.addEventListener('mousemove', e => {
      if (!isDragging) return;
      const x = Math.max(0, Math.min(e.clientX - ox, window.innerWidth - el.offsetWidth));
      const y = Math.max(0, Math.min(e.clientY - oy, window.innerHeight - el.offsetHeight));
      el.style.left = x+'px'; el.style.top = y+'px'; el.style.right = 'auto'; el.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', () => {
      if (!isDragging) return; isDragging = false;
      if (!isContextValid()) return;
      chrome.storage.local.set({ float_pos: { left: el.style.left, top: el.style.top } });
    });

    // 접기 (커스텀 리사이즈 높이는 보존했다가 펼칠 때 복원)
    el.querySelector('#ccf-float-minimize').addEventListener('click', () => {
      const isMin = el.classList.toggle('minimized');
      const btn = el.querySelector('#ccf-float-minimize');
      btn.innerHTML = isMin ? ICONS.maximize : ICONS.minimize;
      btn.title = isMin ? '펼치기' : '접기';
      if (isMin) {
        el.dataset.expandedHeight = el.style.height || '420px';
        el.style.height = 'auto';
      } else {
        el.style.height = el.dataset.expandedHeight || '420px';
      }
    });

    // 업그레이드 — 새 버전이 있을 때만 버튼이 보인다 (세션이 길어질 수 있어 1시간마다 다시 확인)
    const updateBtn = el.querySelector('#ccf-float-update');
    const checkUpdate = () => {
      if (!isContextValid()) return;
      chrome.runtime.sendMessage({ type: 'CHECK_UPDATE' }).then(info => {
        updateBtn.hidden = !info?.available;
        if (info?.available) updateBtn.title = `업그레이드 (새 버전 ${info.latest})`;
      }).catch(() => {});
    };
    checkUpdate();
    setInterval(checkUpdate, 60 * 60 * 1000);
    updateBtn.addEventListener('click', () => {
      if (!guardContext()) return;
      chrome.runtime.sendMessage({ type: 'OPEN_UPDATER' }).catch(() => {});
    });

    // 닫기 — 확장은 켜 둔 채 이 탭의 창만 숨긴다. 툴바의 확장 아이콘을 누르면
    // popup.js가 SHOW_FLOAT를 보내 다시 연다 (새로고침하거나 확장을 껐다 켜도 다시 보임).
    el.querySelector('#ccf-float-close').addEventListener('click', () => {
      el.classList.add('user-closed');
      this.showPageNotice('창을 닫았습니다. 브라우저 툴바의 확장 아이콘을 누르면 다시 열립니다.');
    });

    // 재스캔
    el.querySelector('#ccf-float-rescan').addEventListener('click', () => {
      if (!guardContext()) return;
      if (this.hooks.characterSync.isCharacterPanelOpen()) {
        const r = this.hooks.characterSync.scanRawNames();
        if (r.length > 0) {
          this.hooks.characterSync.syncAndSend(r);
          this.showToast(`${r.length}명 스캔됨`, 'success');
        } else {
          this.showToast('캐릭터 항목을 찾지 못했습니다 (DOM 구조 확인 필요)', 'error');
        }
      } else {
        const opened = this.hooks.characterSync.tryOpenCharacterPanel();
        if (!opened) this.showToast('캐릭터 패널을 찾지 못했습니다', 'error');
      }
    });

    // 리사이즈 — 스탠딩 그리드는 auto-fill이라 크기에 맞춰 열 수가 자동으로 조정됨
    let isResizing = false, rzStartX = 0, rzStartY = 0, rzStartW = 0, rzStartH = 0;
    const RESIZE_MIN_W = 320, RESIZE_MIN_H = 260;
    el.querySelector('#ccf-float-resize').addEventListener('mousedown', e => {
      e.preventDefault(); e.stopPropagation();
      isResizing = true;
      rzStartX = e.clientX; rzStartY = e.clientY;
      rzStartW = el.offsetWidth; rzStartH = el.offsetHeight;
    });
    document.addEventListener('mousemove', e => {
      if (!isResizing) return;
      const rect = el.getBoundingClientRect();
      const maxW = window.innerWidth - rect.left - 10;
      const maxH = window.innerHeight - rect.top - 10;
      const w = Math.max(RESIZE_MIN_W, Math.min(maxW, rzStartW + (e.clientX - rzStartX)));
      const h = Math.max(RESIZE_MIN_H, Math.min(maxH, rzStartH + (e.clientY - rzStartY)));
      el.style.width = w + 'px';
      el.style.height = h + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (!isResizing) return;
      isResizing = false;
      if (!isContextValid()) return;
      chrome.storage.local.set({ float_size: { width: parseInt(el.style.width), height: parseInt(el.style.height) } });
    });

    // 자동 라벨 토글
    el.querySelector('#ccf-float-autofill').addEventListener('click', () => {
      if (!guardContext()) return;
      const enabled = this.hooks.autofillLabeler.toggle();
      this.showToast(enabled ? '자동 라벨 ON' : '자동 라벨 OFF', enabled ? 'success' : '');
    });
    this.hooks.autofillLabeler.updateButton();

    // 장면 캡처 모드 토글
    el.querySelector('#ccf-float-capture').addEventListener('click', () => {
      if (!guardContext()) return;
      this.hooks.toggleCaptureMode();
    });

    // 외부 창 전환
    el.querySelector('#ccf-float-external').addEventListener('click', () => {
      if (!guardContext()) return;
      chrome.runtime.sendMessage({ type: "OPEN_MANAGER_WINDOW" }).catch(() => {});
      el.classList.add('external-mode');
      this.isExternalMode = true;
    });

    // 검색
    el.querySelector('#ccf-float-search').addEventListener('input', e => {
      this.floatSearch = e.target.value; this.renderFloat();
    });

    // 폴더 추가
    el.querySelector('#ccf-float-addfolder').addEventListener('click', () => {
      if (!guardContext()) return;
      const name = prompt('폴더 이름:');
      if (!name) return;
      this.floatFolders.push({ id: `f_${Date.now()}`, name: name.trim(), charIds: [], open: true });
      this.saveFloatState(); this.renderFloat();
    });
  }

  dropToFloatFolder(folderId) {
    if (!this.floatDraggingCharId) return;
    this.floatFolders.forEach(f => { f.charIds = f.charIds.filter(id => id !== this.floatDraggingCharId); });
    if (folderId !== null) {
      const folder = this.floatFolders.find(f => f.id === folderId);
      if (folder && !folder.charIds.includes(this.floatDraggingCharId)) {
        folder.charIds.push(this.floatDraggingCharId);
        folder.open = true;
      }
    }
    this.floatDraggingCharId = null;
    this.saveFloatState();
    this.renderFloat();
    this.showToast(folderId ? '폴더로 이동' : '미분류로 이동', 'success');
  }

  saveFloatState() {
    const roomId = getRoomId();
    if (!roomId) return;
    chrome.storage.local.set({ [`room_folders_${roomId}`]: this.floatFolders });
  }

  // 플로팅 패널이 닫혀 토스트를 쓸 수 없을 때 화면 하단에 잠깐 띄우는 안내
  showPageNotice(msg) {
    document.getElementById('ccf-page-notice')?.remove();
    const n = document.createElement('div');
    n.id = 'ccf-page-notice';
    n.textContent = msg;
    n.style.cssText = 'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;max-width:90vw;' +
      'padding:10px 16px;border-radius:8px;background:#222;color:#fff;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.5);pointer-events:none;';
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 5000);
  }

  showToast(msg, type = '') {
    const t = document.getElementById('ccf-float-toast');
    if (!t) return;
    // 외부 창을 쓰거나 창을 닫아 둬서 플로팅 창이 안 보이면 페이지에 직접 띄운다
    const onPage = !isVisible(this.$float);
    (onPage ? document.body : this.$float).appendChild(t);
    const icon = type === 'success' ? ICONS.check : type === 'error' ? ICONS.close : '';
    t.innerHTML = icon ? `${icon}${esc(msg)}` : esc(msg);
    t.className = `show ${type}${onPage ? ' on-page' : ''}`;
    clearTimeout(this.floatToastTimer);
    this.floatToastTimer = setTimeout(() => { t.classList.remove('show'); }, 2000);
  }

  renderFloat() {
    if (!this.$floatContent) return;
    const q = this.floatSearch.toLowerCase();
    const all = this.floatChars.filter(c => !q || c.name.toLowerCase().includes(q));

    // 방 라벨은 항상 업데이트 (캐릭터 유무와 무관)
    const roomEl = document.getElementById('ccf-float-room');
    if (roomEl) { const rid = getRoomId(); roomEl.textContent = rid ? `방: ${rid}` : '방에 입장해 주세요'; roomEl.style.color = rid ? 'var(--accent)' : 'var(--text3)'; }

    if (all.length === 0 && this.floatFolders.length === 0) {
      this.$floatContent.innerHTML = `<div class="ccff-empty"><div class="ccff-empty-icon">${ICONS.dice}</div>방에 입장하면<br>캐릭터가 스캔됩니다<br><br>스캔이 안 될 경우<br>재스캔 버튼을 눌러주세요</div>`;
      return;
    }

    this.$floatContent.innerHTML = '';
    const folderedIds = new Set(this.floatFolders.flatMap(f => f.charIds));

    this.floatFolders.forEach(folder => {
      const fChars = all.filter(c => folder.charIds.includes(c.id));
      const el = document.createElement('div');
      el.className = `ccff-folder ${folder.open !== false ? 'open' : ''}`;

      const hdr = document.createElement('div');
      hdr.className = 'ccff-folder-header';
      hdr.innerHTML = `<span class="ccff-folder-arrow">${ICONS.chevronRight}</span><span style="font-size:12px;display:inline-flex;align-items:center;">${ICONS.folder}</span><span class="ccff-folder-name">${esc(folder.name)}</span><span class="ccff-folder-count">${fChars.length}</span>`;
      hdr.addEventListener('click', () => { folder.open = !folder.open; this.saveFloatState(); this.renderFloat(); });
      hdr.addEventListener('dragover', e => { e.preventDefault(); hdr.classList.add('drag-over'); });
      hdr.addEventListener('dragleave', () => hdr.classList.remove('drag-over'));
      hdr.addEventListener('drop', e => { e.preventDefault(); hdr.classList.remove('drag-over'); this.dropToFloatFolder(folder.id); });

      const body = document.createElement('div');
      body.className = 'ccff-folder-body';
      fChars.forEach(c => body.appendChild(this.makeFloatChar(c)));
      body.addEventListener('dragover', e => { e.preventDefault(); body.classList.add('drag-over'); });
      body.addEventListener('dragleave', () => body.classList.remove('drag-over'));
      body.addEventListener('drop', e => { e.preventDefault(); body.classList.remove('drag-over'); this.dropToFloatFolder(folder.id); });

      el.appendChild(hdr); el.appendChild(body);
      this.$floatContent.appendChild(el);
    });

    const unfoldered = all.filter(c => !folderedIds.has(c.id));
    if (unfoldered.length > 0) {
      if (this.floatFolders.length > 0) {
        const lbl = document.createElement('div');
        lbl.className = 'ccff-unfoldered-lbl'; lbl.textContent = '미분류';
        lbl.addEventListener('dragover', e => { e.preventDefault(); lbl.classList.add('drag-over'); });
        lbl.addEventListener('dragleave', () => lbl.classList.remove('drag-over'));
        lbl.addEventListener('drop', e => { e.preventDefault(); lbl.classList.remove('drag-over'); this.dropToFloatFolder(null); });
        this.$floatContent.appendChild(lbl);
      }
      unfoldered.forEach(c => this.$floatContent.appendChild(this.makeFloatChar(c)));
    }

  }

  makeFloatChar(c) {
    const isActive = this.floatActive === c.id;
    const el = document.createElement('div');
    el.className = `ccff-char ${isActive ? 'active' : ''}`;
    el.draggable = true;
    el.innerHTML = `<div class="ccff-avatar">${esc(c.name.charAt(0))}</div><span class="ccff-name">${esc(c.name)}</span>`;
    if (c.iconUrl) {
      const avatar = el.querySelector('.ccff-avatar');
      const fallbackText = avatar.textContent;
      const img = document.createElement('img');
      img.className = 'ccff-avatar-img';
      img.src = c.iconUrl;
      img.onerror = () => { img.remove(); avatar.textContent = fallbackText; }; // 로드 실패 시 첫 글자로 복구
      avatar.textContent = '';
      avatar.appendChild(img);
    }
    el.addEventListener('dragstart', e => {
      this.floatDraggingCharId = c.id;
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => el.classList.add('dragging'), 0);
    });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    el.addEventListener('click', () => {
      if (!guardContext()) return;
      this.floatActive = c.id;
      const roomId = getRoomId();
      if (roomId) chrome.storage.local.set({ [`room_active_${roomId}`]: c.id });
      this.renderFloat();
      this.renderFloatSubPanel(c);
      this.hooks.characterSync.switchCharacter(c.originalName || c.name, c.ccfId).then(ok => {
        if (ok) this.showToast(c.name, 'success');
        else this.showToast(`${c.name} 전환 실패 — 재스캔해 주세요`, 'error');
      });
    });
    return el;
  }

  // 매니저 창에서 설정한 크롭 영역(원본 이미지 너비 기준 0~1 비율의 정사각형)을 적용한다.
  // region이 없으면 기본 CSS(object-fit:cover, object-position:top center)로 충분해 손대지 않는다.
  openCropEditor(c) {
    const face = (c.faces || []).find(f => f.imgSrc);
    if (!face) return;
    this.cropEditorChar = c;
    document.getElementById('ccf-float-crop-charname').textContent = c.name;
    const img = document.getElementById('ccf-float-crop-img');
    img.onload = () => this.initCropBox(c.cropRegion);
    img.src = face.imgSrc;
    document.getElementById('ccf-float-crop-overlay').classList.add('show');
  }

  closeCropEditor() {
    document.getElementById('ccf-float-crop-overlay').classList.remove('show');
    document.getElementById('ccf-float-crop-img').src = '';
    this.cropEditorChar = null;
  }

  initCropBox(region) {
    const img = document.getElementById('ccf-float-crop-img');
    this.cropState.nw = img.naturalWidth;
    this.cropState.nh = img.naturalHeight;
    if (region) {
      this.cropState.x = region.x; this.cropState.y = region.y; this.cropState.size = region.size;
    } else {
      // 기본값: 스탠딩 목록에서 쓰는 것과 같은 "상단 정중앙" 정사각형
      this.cropState.x = 0; this.cropState.y = 0; this.cropState.size = 1;
    }
    // 이미지가 세로보다 가로가 긴 경우 size=1(전체 너비)이 이미지 높이를 넘어설 수 있어 보정한다
    this.clampCropState();
    this.renderCropBox();
  }

  renderCropBox() {
    const frame = document.getElementById('ccf-float-crop-frame');
    const box = document.getElementById('ccf-float-crop-box');
    const frameW = frame.clientWidth;
    box.style.left = `${this.cropState.x * frameW}px`;
    box.style.top = `${this.cropState.y * frameW}px`;
    box.style.width = `${this.cropState.size * frameW}px`;
    box.style.height = `${this.cropState.size * frameW}px`;
  }

  clampCropState() {
    const CROP_MIN_FRAC = 0.1;
    const maxYFrac = this.cropState.nw ? (this.cropState.nh / this.cropState.nw) : 1;
    this.cropState.size = Math.max(CROP_MIN_FRAC, Math.min(1, maxYFrac, this.cropState.size));
    this.cropState.x = Math.max(0, Math.min(1 - this.cropState.size, this.cropState.x));
    this.cropState.y = Math.max(0, Math.min(maxYFrac - this.cropState.size, this.cropState.y));
  }

  // 매니저 창에도 있으면 그쪽도 새 값으로 갱신되도록 SYNC_DATA를 그대로 재사용한다
  // (매니저가 열려 있으면 플로팅 패널은 애초에 숨겨져 있어 동시에 조작될 일은 없지만, 대비 차원)
  saveCropRegion(charId, region) {
    const c = this.floatChars.find(c => c.id === charId);
    if (!c) return;
    c.cropRegion = region;
    const roomId = getRoomId();
    if (roomId) chrome.storage.local.set({ [`room_characters_${roomId}`]: this.floatChars });
    this.hooks.toManager({ type: "SYNC_DATA", roomId, characters: this.floatChars, folders: this.floatFolders, activeChar: this.floatActive });
    if (this.floatActive === charId) this.renderFloatSubPanel(c);
    this.showToast('크롭 영역 저장됨', 'success');
  }

  applyFaceCrop(imgEl, wrapEl, region) {
    if (!region) return;
    const apply = () => {
      const nw = imgEl.naturalWidth;
      const vw = wrapEl.clientWidth;
      if (!nw || !vw) return;
      const scale = vw / (region.size * nw);
      imgEl.style.position = 'absolute';
      imgEl.style.maxWidth = 'none';
      imgEl.style.width = `${nw * scale}px`;
      imgEl.style.height = 'auto';
      imgEl.style.left = `${-region.x * nw * scale}px`;
      imgEl.style.top = `${-region.y * nw * scale}px`;
    };
    if (imgEl.complete && imgEl.naturalWidth) apply();
    else imgEl.addEventListener('load', apply, { once: true });
  }

  renderFloatSubPanel(c) {
    const title  = document.getElementById('ccf-float-sub-title');
    const list   = document.getElementById('ccf-float-sub-list');
    if (!list) return;

    if (title) title.textContent = c ? c.name : '스탠딩';
    list.innerHTML = '';

    const cropBtn = document.getElementById('ccf-float-crop-btn');
    if (cropBtn) {
      cropBtn.disabled = !c || !(c.faces || []).some(f => f.imgSrc);
      cropBtn.onclick = () => { if (c) this.openCropEditor(c); };
    }

    if (!c || !c.faces || c.faces.length === 0) {
      list.innerHTML = '<div class="ccff-sub-empty">스탠딩 없음</div>';
      return;
    }

    c.faces.forEach(f => {
      const item = document.createElement('div');
      item.className = 'ccff-face-item';
      // applyFaceCrop()이 wrapEl.clientWidth로 크기를 계산하므로, DOM에 붙기 전(clientWidth=0)에
      // 호출하면 계산이 통째로 무시된다 — 먼저 붙이고 나서 안의 내용을 채운다.
      list.appendChild(item);

      if (f.imgSrc) {
        const wrap = document.createElement('div');
        wrap.className = 'ccff-face-thumb-wrap';
        const img = document.createElement('img');
        img.className = 'ccff-face-thumb';
        img.src = f.imgSrc;
        img.onerror = () => wrap.style.display = 'none';
        wrap.appendChild(img);
        item.appendChild(wrap);
        this.applyFaceCrop(img, wrap, c.cropRegion);
        // 클릭 시 확대
        item.addEventListener('click', () => {
          const ov = document.getElementById('ccf-float-imgoverlay');
          const ovImg = document.getElementById('ccf-float-overlay-img');
          const ovLbl = document.getElementById('ccf-float-overlay-label');
          if (ov && ovImg) { ovImg.src = f.imgSrc; if (ovLbl) ovLbl.textContent = f.label || ''; ov.classList.add('show'); }
        });
      } else {
        const empty = document.createElement('div');
        empty.className = 'ccff-face-thumb-empty';
        const emptyImg = document.createElement('img');
        emptyImg.src = chrome.runtime.getURL('icons/icon48.png');
        emptyImg.style.cssText = 'width:28px;height:28px;border-radius:6px;opacity:0.25';
        empty.appendChild(emptyImg);
        item.appendChild(empty);
      }

      const lbl = document.createElement('span');
      lbl.className = `ccff-face-label ${!f.label ? 'empty' : ''}`;
      lbl.textContent = f.label || '(없음)';
      item.appendChild(lbl);
    });
  }

  // syncAndSend 후 플로팅 UI도 업데이트
  updateFloatUI(chars, folders, activeChar) {
    this.floatChars = chars;
    this.floatFolders = folders;
    this.floatActive = activeChar;
    this.renderFloat();
  }

  // 닫기(×)로 숨긴 창을 다시 연다
  reopen() {
    if (!this.$float?.classList.contains('user-closed')) return;
    document.getElementById('ccf-page-notice')?.remove();
    this.setVisible(true);
  }

  setVisible(visible) {
    if (!this.$float) return;
    this.$float.style.display = visible ? '' : 'none';
    if (!visible) return;
    this.$float.classList.remove('user-closed');
    // 확장을 끌 때 외부 창도 닫히므로, 다시 켜면 플로팅 패널이 숨은 채로 남지 않게 복원한다
    if (this.$float.classList.contains('external-mode')) {
      this.restoreFromExternalMode();
    } else if (this.floatActive) {
      // 숨겨진 동안에는 너비가 0이라 크롭이 틀리게 그려졌을 수 있어 다시 그린다
      this.renderFloatSubPanel(this.floatChars.find(c => c.id === this.floatActive) || null);
    }
  }

  // 매니저 외부 창이 닫혔을 때 플로팅 패널을 원래 상태로 복원
  restoreFromExternalMode() {
    this.isExternalMode = false;
    if (!this.$float) return;
    this.$float.classList.remove('external-mode');
    if (this.$float.classList.contains('minimized')) {
      this.$float.classList.remove('minimized');
      this.$float.style.height = this.$float.dataset.expandedHeight || '420px';
    }
    const minBtn = document.getElementById('ccf-float-minimize');
    if (minBtn) { minBtn.innerHTML = ICONS.minimize; minBtn.title = '접기'; }
    this.hooks.autofillLabeler.updateButton();
    // 매니저 창이 열려있는 동안(display:none)에는 레이아웃이 없어 clientWidth가 항상 0이라
    // 그 사이에 들어온 크롭 적용이 무시된 채로 그려졌을 수 있다 — 다시 보이는 지금 시점에
    // 캐릭터 목록/서브패널을 한 번 더 그려서 정확한 크롭 값으로 맞춘다.
    this.renderFloat();
    if (this.floatActive) {
      const c = this.floatChars.find(c => c.id === this.floatActive);
      this.renderFloatSubPanel(c || null);
    }
  }
}
