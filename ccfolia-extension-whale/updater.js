// ============================================================
// CCFOLIA 캐릭터 매니저 — 업그레이드
// GitHub의 최신 파일을 모두 받아 검증한 뒤, 사용자가 허락한 설치 폴더에 덮어쓰고 확장을 다시 시작한다.
// (확장 프로그램은 쉘 명령을 실행할 수 없어서 git 대신 이 방식을 쓴다 — 사용자 PC에 git이 없어도 된다)
// ============================================================
"use strict";

loadAndApplyTheme();
watchThemeChanges();

const manifest = chrome.runtime.getManifest();
const PACKAGE_DIR = getPackageDir(manifest);
const $version = document.getElementById("version");
const $guide = document.getElementById("guide");
const $run = document.getElementById("run");
const $status = document.getElementById("status");

function setStatus(msg, type = "") {
  $status.textContent = msg;
  $status.className = type;
}

// 사용자에게 그대로 보여줄 오류
class UpdateError extends Error {}

// ── 선택한 폴더 기억하기 (폴더 핸들은 IndexedDB에만 저장할 수 있다) ──────
function withStore(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("ccf-updater", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("handles", mode);
      let req;
      try { req = fn(tx.objectStore("handles")); } catch (e) { db.close(); reject(e); return; }
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
const loadHandle = () => withStore("readonly", s => s.get("install-dir")).catch(() => null);
const saveHandle = h => withStore("readwrite", s => s.put(h, "install-dir")).catch(() => {});
const clearHandle = () => withStore("readwrite", s => s.delete("install-dir")).catch(() => {});

// ── GitHub에서 받기 ──────────────────────────────────────────
async function fetchOk(url, options) {
  let res;
  try { res = await fetch(url, { cache: "no-store", ...options }); }
  catch { throw new UpdateError("GitHub에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요."); }
  if (res.status === 403 || res.status === 429) throw new UpdateError("GitHub 요청이 잠시 제한되었습니다. 1시간쯤 뒤에 다시 시도해 주세요.");
  if (!res.ok) throw new UpdateError(`GitHub에서 파일을 받지 못했습니다 (${res.status}).`);
  return res;
}

// git이 파일마다 계산하는 해시와 같은 값 — 받은 파일이 깨지지 않았는지 확인한다
async function gitBlobSha(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head); all.set(bytes, head.length);
  const digest = await crypto.subtle.digest("SHA-1", all);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// 최신 커밋 하나를 기준으로 전부 받는다. 하나라도 실패하면 아무것도 덮어쓰지 않는다.
async function downloadLatest(onProgress) {
  const api = `https://api.github.com/repos/${UPDATE_REPO}`;
  const commit = (await (await fetchOk(`${api}/commits/${UPDATE_BRANCH}`, { headers: { Accept: "application/vnd.github.sha" } })).text()).trim();
  const tree = await (await fetchOk(`${api}/git/trees/${commit}?recursive=1`)).json();
  if (tree.truncated) throw new UpdateError("파일 목록을 전부 받지 못했습니다.");

  const prefix = `${PACKAGE_DIR}/`;
  const entries = tree.tree.filter(e => e.type === "blob" && e.path.startsWith(prefix));
  let done = 0;
  const abort = new AbortController(); // 하나라도 실패하면 나머지 다운로드도 멈춘다
  const files = await Promise.all(entries.map(async e => {
    const path = e.path.slice(prefix.length);
    if (path.split("/").some(p => !p || p === "." || p === "..")) throw new UpdateError("잘못된 파일 경로가 있어 중단했습니다.");
    const url = `https://raw.githubusercontent.com/${UPDATE_REPO}/${commit}/${e.path.split("/").map(encodeURIComponent).join("/")}`;
    const bytes = new Uint8Array(await (await fetchOk(url, { signal: abort.signal })).arrayBuffer());
    if (await gitBlobSha(bytes) !== e.sha) throw new UpdateError(`받은 파일이 손상되었습니다: ${path}`);
    if (!abort.signal.aborted) onProgress(++done, entries.length);
    return { path, bytes };
  })).catch(e => { abort.abort(); throw e; });

  const manifestFile = files.find(f => f.path === "manifest.json");
  let next = null;
  try { next = JSON.parse(new TextDecoder().decode(manifestFile.bytes)); } catch {}
  if (!next?.version) throw new UpdateError("새 버전의 manifest.json이 올바르지 않습니다.");
  // 크롬용/웨일용이 섞이면 설치하지 않는다
  if (getPackageDir(next) !== PACKAGE_DIR) throw new UpdateError(`${UPDATE_PACKAGES[PACKAGE_DIR].label} 파일이 아니어서 중단했습니다.`);
  if (!isNewerVersion(next.version, manifest.version)) throw new UpdateError("이미 최신 버전입니다.");
  return { version: next.version, files };
}

// ── 설치 폴더 확인 ───────────────────────────────────────────
// 고른 폴더에 임시 파일을 쓰고 실행 중인 확장 주소로 읽어 본다. 읽히면 지금 실행 중인 바로 그 폴더다.
async function isInstallDir(dir) {
  try { await dir.getFileHandle("manifest.json"); } catch { return false; }
  const name = `ccf-update-check-${crypto.randomUUID()}.txt`;
  await writeFile(dir, name, new TextEncoder().encode(name));
  try {
    const res = await fetch(chrome.runtime.getURL(name), { cache: "no-store" });
    return res.ok && await res.text() === name;
  } catch {
    return false;
  } finally {
    await dir.removeEntry(name).catch(() => {});
  }
}

// 바깥 폴더(압축을 푼 폴더 등)를 골랐어도 안쪽의 설치 폴더를 찾아 준다
async function findInstallDir(picked) {
  if (await isInstallDir(picked)) return picked;
  const inner = await picked.getDirectoryHandle(PACKAGE_DIR).catch(() => null);
  return inner && await isInstallDir(inner) ? inner : null;
}

async function getInstallDir() {
  const saved = await loadHandle();
  if (saved) {
    const opt = { mode: "readwrite" };
    const granted = await saved.queryPermission(opt) === "granted" || await saved.requestPermission(opt) === "granted";
    if (!granted) throw new UpdateError("파일 수정이 허용되지 않아 중단했습니다. 다시 눌러 '허용'을 선택해 주세요.");
    const dir = await findInstallDir(saved).catch(() => null);
    if (dir) return dir;
    await clearHandle();
    $guide.hidden = false;
    throw new UpdateError("기억해 둔 폴더가 지금 설치된 폴더와 다릅니다. 버튼을 다시 눌러 폴더를 선택해 주세요.");
  }
  let picked;
  try {
    picked = await window.showDirectoryPicker({ id: "ccf-install", mode: "readwrite" });
  } catch (e) {
    if (e.name === "AbortError") throw new UpdateError("폴더 선택이 취소되었습니다. 바뀐 파일은 없습니다.");
    throw e;
  }
  const dir = await findInstallDir(picked);
  if (!dir) throw new UpdateError(`'${picked.name}' 폴더는 이 확장이 설치된 폴더가 아닙니다. 바뀐 파일은 없습니다.\n안내를 확인하고 다시 선택해 주세요.`);
  await saveHandle(dir);
  return dir;
}

// ── 덮어쓰기 ─────────────────────────────────────────────────
async function resolveParent(dir, path, create) {
  const parts = path.split("/");
  const name = parts.pop();
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return { dir, name };
}
async function readFile(root, path) {
  try {
    const { dir, name } = await resolveParent(root, path, false);
    return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
  } catch (e) {
    if (e.name === "NotFoundError") return null;
    throw e;
  }
}
async function writeFile(root, path, bytes) {
  const { dir, name } = await resolveParent(root, path, true);
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(bytes);
  await w.close();
}

// 원래 내용을 모두 읽어 둔 뒤 덮어쓰고, 중간에 실패하면 되돌린다. 버전이 적힌 manifest.json은 맨 마지막에 쓴다.
async function installFiles(root, files) {
  const ordered = [...files].sort((a, b) => (a.path === "manifest.json") - (b.path === "manifest.json"));
  const backup = new Map();
  for (const f of ordered) backup.set(f.path, await readFile(root, f.path));
  const touched = [];
  try {
    for (const f of ordered) { touched.push(f.path); await writeFile(root, f.path, f.bytes); }
  } catch (e) {
    let restored = true;
    for (const path of touched) {
      const old = backup.get(path);
      try {
        if (old) await writeFile(root, path, old);
        else { const p = await resolveParent(root, path, false); await p.dir.removeEntry(p.name); }
      } catch (err) { if (old || err.name !== "NotFoundError") restored = false; }
    }
    console.error("[업그레이드] 덮어쓰기 실패", e);
    throw new UpdateError(restored
      ? "파일을 덮어쓰지 못해 원래대로 되돌렸습니다. 폴더가 읽기 전용이거나 다른 프로그램이 사용 중인지 확인해 주세요."
      : "파일을 덮어쓰다가 실패했고 일부는 되돌리지 못했습니다. GitHub에서 zip으로 다시 받아 설치해 주세요.");
  }
}

// ── 화면 ─────────────────────────────────────────────────────
async function runUpdate() {
  $run.disabled = true;
  try {
    // 폴더 선택창은 클릭 직후에만 열 수 있으므로 다운로드보다 먼저 한다
    setStatus("설치 폴더 확인 중...");
    const dir = await getInstallDir();
    setStatus("새 버전 받는 중...");
    const { version, files } = await downloadLatest((n, total) => setStatus(`새 버전 받는 중... (${n}/${total})`));
    setStatus("파일 바꾸는 중... 이 창을 닫지 마세요.");
    await installFiles(dir, files);
    await chrome.storage.local.set({ update_done: version });
    setStatus("완료! 확장을 다시 시작합니다...", "success");
    setTimeout(() => chrome.runtime.sendMessage({ type: "RESTART_EXTENSION" }).catch(() => {}), 800);
  } catch (e) {
    if (!(e instanceof UpdateError)) console.error("[업그레이드]", e);
    setStatus(e instanceof UpdateError ? e.message : `업그레이드하지 못했습니다: ${e.message}`, "error");
    $run.disabled = false;
  }
}

async function refreshCcfoliaTabs() {
  const tabs = await chrome.tabs.query({ url: ["https://ccfolia.com/*", "https://*.ccfolia.com/*"] });
  await Promise.all(tabs.map(t => chrome.tabs.reload(t.id)));
  window.close();
}

async function init() {
  if (new URLSearchParams(location.search).has("done")) {
    $version.textContent = `현재 버전 ${manifest.version}`;
    setStatus("업그레이드가 끝났습니다.\nCCFOLIA 탭을 새로고침하면 새 버전이 적용됩니다. 입력 중인 채팅이 있다면 먼저 보내 주세요.", "success");
    $run.textContent = "CCFOLIA 탭 새로고침";
    $run.disabled = false;
    $run.addEventListener("click", refreshCcfoliaTabs);
    return;
  }
  if (!PACKAGE_DIR || typeof window.showDirectoryPicker !== "function") {
    $version.textContent = `현재 버전 ${manifest.version}`;
    setStatus("이 환경에서는 자동 업그레이드를 쓸 수 없습니다. GitHub에서 zip으로 받아 주세요.", "error");
    return;
  }
  document.getElementById("guide-dir").textContent = PACKAGE_DIR;
  document.getElementById("guide-url").textContent = UPDATE_PACKAGES[PACKAGE_DIR].extensionsUrl;
  $guide.hidden = !!(await loadHandle());
  const info = await chrome.runtime.sendMessage({ type: "CHECK_UPDATE", force: true }).catch(() => null);
  const label = UPDATE_PACKAGES[PACKAGE_DIR].label;
  if (!info?.latest) {
    $version.textContent = `${label} · 현재 버전 ${manifest.version}`;
    setStatus("새 버전을 확인하지 못했습니다. 인터넷 연결을 확인하고 창을 다시 열어 주세요.", "error");
  } else if (!info.available) {
    $version.textContent = `${label} · 현재 버전 ${manifest.version}`;
    $guide.hidden = true;
    setStatus("이미 최신 버전입니다.", "success");
  } else {
    $version.textContent = `${label} · ${manifest.version} → ${info.latest}`;
    $run.disabled = false;
    $run.addEventListener("click", runUpdate);
  }
}
init();
