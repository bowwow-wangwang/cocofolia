// ============================================================
// CCFOLIA 캐릭터 매니저 — 업그레이드 공통 설정 (background.js, updater.html에서 사용)
// ============================================================
"use strict";

const UPDATE_REPO = "bowwow-wangwang/cocofolia";
const UPDATE_BRANCH = "main";

// 크롬용/웨일용은 manifest.json의 homepage_url 마지막 폴더 이름으로 구분한다.
// (사용 중인 브라우저가 아니라 "어느 쪽을 설치했는지"가 기준이라 서로 섞이지 않는다)
const UPDATE_PACKAGES = {
  "ccfolia-extension": { label: "크롬용", extensionsUrl: "chrome://extensions" },
  "ccfolia-extension-whale": { label: "웨일용", extensionsUrl: "whale://extensions" },
};
function getPackageDir(manifest) {
  const dir = (manifest.homepage_url || "").split("/").filter(Boolean).pop();
  return Object.hasOwn(UPDATE_PACKAGES, dir) ? dir : null;
}

// "5.10.0" > "5.9.0" 처럼 숫자로 비교
function isNewerVersion(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0;
  }
  return false;
}
