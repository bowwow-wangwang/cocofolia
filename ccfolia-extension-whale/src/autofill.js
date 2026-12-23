// ============================================================
// CCFOLIA 캐릭터 매니저 — 스탠딩 자동 라벨
// ============================================================
"use strict";

class AutofillLabeler {
  constructor() {
    this.enabled = true;
    this.pending = null;
    this.timer = null;

    // 자동 라벨 초기 상태 로드
    chrome.storage.local.get({ autofill_enabled: true }, d => {
      this.enabled = d.autofill_enabled;
      this.updateButton();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.autofill_enabled != null) {
        this.enabled = changes.autofill_enabled.newValue;
        this.updateButton();
      }
    });

    // 새로 추가된 스탠딩 라벨 입력란 감지
    new MutationObserver(mutations => {
      if (!this.pending) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const inputs = node.matches('input') ? [node] : [...node.querySelectorAll('input')];
          for (const input of inputs) {
            if (/^faces\.\d+\.label$/.test(input.name) && input.value === '') {
              this.setReactInputValue(input, this.pending);
              this.pending = null;
              clearTimeout(this.timer);
              return;
            }
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });

    // 이미지 라이브러리에서 이미지 클릭 시 파일명 캡처
    document.addEventListener('click', e => {
      if (!this.enabled) return;
      const item = e.target.closest('.sc-bfmQuL[aria-label]') || this.findImageLibraryItem(e.target);
      if (!item) return;
      const label = item.getAttribute('aria-label');
      if (!label) return;
      this.pending = '@' + label.replace(/\.[^/.]+$/, '');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.pending = null; }, 3000);
    }, true);
  }

  // sc-bfmQuL는 CCFOLIA가 styled-components로 자동 생성하는 클래스명이라 사이트가 재배포되면
  // 예고 없이 바뀔 수 있다 — 그때를 대비해 "다이얼로그/팝오버 안에서, aria-label을 갖고 있고
  // 안에 이미지가 있는 클릭 가능한 요소"라는 더 느슨한 기준으로 한 번 더 찾아본다.
  findImageLibraryItem(target) {
    const container = target.closest('.MuiDialog-container, [class*="MuiPopover-paper"]');
    if (!container) return null;
    let el = target;
    while (el && el !== container) {
      if (el.hasAttribute('aria-label') && el.querySelector('img')) return el;
      el = el.parentElement;
    }
    return null;
  }

  // React controlled input에 값 주입
  setReactInputValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  toggle() {
    this.enabled = !this.enabled;
    chrome.storage.local.set({ autofill_enabled: this.enabled });
    this.updateButton();
    return this.enabled;
  }

  updateButton() {
    const btn = document.getElementById('ccf-float-autofill');
    if (!btn) return;
    btn.style.color = this.enabled ? 'var(--accent)' : 'var(--text3)';
    btn.title = this.enabled ? '자동 라벨: ON (클릭하여 끄기)' : '자동 라벨: OFF (클릭하여 켜기)';
  }
}
