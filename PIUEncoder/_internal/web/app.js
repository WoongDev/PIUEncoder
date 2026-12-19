const $ = (s) => document.querySelector(s);
const state = { vid: null, info: null, name: "", ready: false, segments: [], encoders: [], cfg: {}, devices: {},
previewEnd: null, activeId: null, roi: null, roiMethod: "", jobs: {}, analyzing: false, tlDirty: false, step: 1,
src: null, recId: null, recStatus: null };
async function api(url, body) {
const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
const r = await fetch(url, opt);
const j = await r.json().catch(() => ({}));
if (!r.ok) {
const d = j.detail;
const e = new Error(j.error || (typeof d === "string" ? d : d && d.error ? d.error : JSON.stringify(d)) || r.statusText);
if (d && d.ytdlp) e.ytdlp = true;
throw e;
}
return j;
}
function failMsg(e) {
status(e.message, true);
if (e.ytdlp && !failMsg.asked) {
failMsg.asked = true; setTimeout(() => { failMsg.asked = false; }, 30000);
if (confirm("yt-dlp(유튜브 받기 도구)가 오래되었거나 문제가 있는 것 같아요.\n" +
"유튜브가 바뀌면 yt-dlp를 새 버전으로 바꿔야 할 때가 많습니다.\n\n기본설정에서 yt-dlp를 확인하고 업데이트할까요?")) {
goStep(4); $("#ytdlpBox").scrollIntoView({ block: "center" }); $("#ytdlpBox").classList.add("flash");
setTimeout(() => $("#ytdlpBox").classList.remove("flash"), 2500);
}
}
}
function status(msg, err) { const s = $("#status"); s.textContent = msg || ""; s.title = msg || ""; s.style.color = err ? "#f87171" : "var(--muted)"; }
let toastTimer = null;
function toast(msg, ok) {
const t = $("#toast"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : "");
clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add("hidden"), 6000);
}
function fmt(t) {
if (t == null || isNaN(t)) return "";
const neg = t < 0; t = Math.abs(t);
const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = (t % 60).toFixed(1).padStart(4, "0");
return (neg ? "-" : "") + (h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`);
}
function parseT(s) {
s = String(s).trim(); if (!s) return NaN;
const p = s.split(":").map(Number); let t = 0; for (const v of p) t = t * 60 + v; return t;
}
function esc(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
function setProg(el, p, msg) { el.classList.remove("hidden"); el.querySelector(".bar").style.width = `${Math.round(p * 100)}%`; el.querySelector("span").textContent = msg || ""; }
const PALETTE = ["#ff4fa3", "#39c6ff", "#facc15", "#4ade80", "#a78bfa", "#fb923c", "#2dd4bf", "#f87171", "#60a5fa", "#e879f9", "#a3e635", "#fbbf24"];
const segColor = (i) => PALETTE[i % PALETTE.length];
const KIND_TAG = { fail: ["fail", "실패"], audio: ["audio", "리절트 멜로디로 찾음"], open: ["open", "끝 미확인"] };
function plateFail(s) { return s.end_kind !== "fail" && !!s.plate_box && !s.plate; }
function kindTag(s) { return plateFail(s) ? KIND_TAG.fail : KIND_TAG[s.end_kind]; }
const GAP_SEC = 180;
function needChecks(s) {
if (s.manual) return [];
const out = [];
if (s.end_kind === "open" && !s.edited_end) out.push("끝 확인 필요");
if (s.score_check && !s.score_edited) out.push("점수 확인 필요");
if (!s.edited_title && s.id_method !== "thumb") out.push("곡명 확인 필요");
return out;
}
function addSegAt(t) {
const id = "m" + Date.now().toString(36);
state.segments.push({ id, song_start: t, result_start: t + 120, result_end: t + 130, title: "", level: "",
title_conf: 0, checked: true, pre_pad: 0, post_pad: 0, manual: true, edited: true, ocr_candidates: [],
orig_start: t, orig_end: t + 130 });
state.segments.sort((a, b) => a.song_start - b.song_start);
renderSegments(); autoSave();
}
function gapRow(a, b) {
const el = document.createElement("div"); el.className = "seg-gap";
el.innerHTML = `<span>${Math.round((b - a) / 60)}분 동안 분석된 곡이 없어요 (${fmt(a)} ~ ${fmt(b)})</span>
<button title="이 구간 시작에 곡 추가">+ 여기에 곡 추가</button><button title="이 구간으로 이동">이동</button>`;
const [bAdd, bGo] = el.querySelectorAll("button");
bAdd.onclick = () => addSegAt(a + 5);
bGo.onclick = () => seekPause(a);
return el;
}
function goStep(n) {
if (n === 2 && !state.vid) return;
if (n === 3 && !state.segments.length) return;
state.step = n;
document.querySelectorAll(".mtab").forEach((b) => {
const k = +b.dataset.step; b.classList.toggle("active", k === n || (k === 2 && n === 3));
});
$("#stepper").classList.toggle("hide", !(n === 2 || n === 3));
if (n === 1) showPrevJob();
if (n === 2) showJobFiles();
document.querySelectorAll(".screen").forEach((el, i) => {
el.classList.remove("left", "right", "active");
el.classList.add(i + 1 < n ? "left" : i + 1 > n ? "right" : "active");
});
document.querySelectorAll(".stepbtn").forEach((b) => {
const k = +b.dataset.step; b.classList.toggle("active", k === n); b.classList.toggle("done", k < n);
});
const slot = n === 3 ? $("#slot3") : $("#slot2");
if ($("#playerBox").parentElement !== slot) slot.appendChild($("#playerBox"));
applyPreview();
setTimeout(drawTimeline, 50);
}
var PV = { 2: localStorage.getItem("piu_pv2") !== "0", 3: localStorage.getItem("piu_pv3") !== "0" };
function applyPreview() {
if (!PV) return;
for (const k of [2, 3]) {
$("#pv" + k).checked = PV[k];
const roiOpen = k === 2 && !$("#roiBox").classList.contains("hidden");
document.querySelector(`#step${k} .split`).classList.toggle("nopv", !PV[k] && !roiOpen);
}
if ((state.step === 2 || state.step === 3) && !PV[state.step]) $("#player").pause();
}
for (const k of [2, 3]) $("#pv" + k).onchange = (e) => {
PV[k] = e.target.checked; localStorage.setItem("piu_pv" + k, PV[k] ? "1" : "0"); applyPreview(); setTimeout(drawTimeline, 50);
};
function updateStepper() {
$("#curTab").disabled = !state.vid;
document.querySelector('.stepbtn[data-step="2"]').disabled = !state.vid;
document.querySelector('.stepbtn[data-step="3"]').disabled = !state.segments.length;
$("#go2").classList.toggle("hidden", !state.vid);
$("#go3").disabled = !state.segments.length;
}
document.querySelectorAll(".stepbtn").forEach((b) => b.onclick = () => goStep(+b.dataset.step));
document.querySelectorAll(".mtab").forEach((b) => b.onclick = () => goStep(+b.dataset.step === 2 && state.step === 3 ? 3 : +b.dataset.step));
async function showPrevJob() {
const box = $("#prevJob");
if (!state.vid) { box.classList.add("hidden"); return; }
const f = await api(`/api/job/files/${state.vid}`).catch(() => null);
if (!f || (!f.lq && !f.hq)) { box.classList.add("hidden"); return; }
box.classList.remove("hidden");
$("#prevName").textContent = f.name || "";
$("#prevDelLq").parentElement.classList.toggle("hidden", !f.lq);
$("#prevDelHqLbl").classList.toggle("hidden", !f.hq);
$("#prevDelLq").parentElement.lastChild.textContent = ` 새 작업을 시작하면 이전 작업의 분석용 360p 영상 지우기 (${f.lq_mb}MB)`;
$("#prevDelHqLbl").lastChild.textContent = ` 받아 둔 원본 화질 영상 파일도 지우기 (${f.hq_mb}MB)`;
}
async function showJobFiles() {
if (!state.vid) return;
const f = await api(`/api/job/files/${state.vid}`).catch(() => null);
if (!f) return;
$("#delLqBtn").classList.toggle("hidden", !f.lq);
$("#delHqBtn").classList.toggle("hidden", !f.hq);
$("#jobFilesInfo").textContent = f.local ? "PC에서 직접 연 영상이라 지울 파일이 없습니다 (원본은 지우지 않습니다)."
: [f.lq ? `분석용 360p ${f.lq_mb}MB` : "", f.hq ? `원본 화질 파일 ${f.hq_mb}MB` : ""].filter(Boolean).join(" · ") || "지울 파일이 없습니다.";
}
async function cleanupJob(vid, lq, hq, ask) {
if (!lq && !hq) return;
if (ask && !confirm(`${[lq ? "분석용 360p 영상" : "", hq ? "원본 화질 영상 파일" : ""].filter(Boolean).join("과 ")}을 지울까요?\n지운 파일은 되돌릴 수 없습니다. (잘라서 내보낸 곡 파일은 그대로 둡니다)`)) return false;
try { const r = await api("/api/job/cleanup", { vid, lq, hq }); toast(`${r.removed.length ? "지웠습니다" : "지울 파일이 없었습니다"}`, true); return true; }
catch (e) { failMsg(e); return false; }
}
async function beginNewJob() {
if (state.analyzing || state.jobs.dlRunning) {
if (!confirm("진행 중인 다운로드/분석이 있습니다. 중지하고 새 작업을 시작할까요?")) return false;
for (const id of [state.jobs.dl, state.jobs.an]) if (id) await api(`/api/jobs/${id}/cancel`, {}).catch(() => 0);
}
if (state.vid && !$("#prevJob").classList.contains("hidden")) {
const lq = $("#prevDelLq").checked && !$("#prevDelLq").parentElement.classList.contains("hidden");
const hq = $("#prevDelHq").checked && !$("#prevDelHqLbl").classList.contains("hidden");
if (lq || hq) {
$("#player").removeAttribute("src"); $("#player").load();
if (hq && !confirm("이전 작업의 원본 화질 영상 파일을 지웁니다. 되돌릴 수 없습니다. 계속할까요?")) return false;
await cleanupJob(state.vid, lq, hq, false);
}
}
return true;
}
$("#delLqBtn").onclick = async () => { $("#player").removeAttribute("src"); $("#player").load(); if (await cleanupJob(state.vid, true, false, true)) { state.ready = false; updateLocks(); showJobFiles(); } };
$("#delHqBtn").onclick = async () => { $("#player").removeAttribute("src"); $("#player").load(); if (await cleanupJob(state.vid, false, true, true)) { state.ready = false; updateLocks(); showJobFiles(); } };
$("#go2").onclick = () => goStep(2);
$("#go3").onclick = () => goStep(3);
document.querySelectorAll(".ptab").forEach((b) => b.onclick = () => {
document.querySelectorAll(".ptab").forEach((x) => x.classList.toggle("active", x === b));
document.querySelectorAll(".ppane").forEach((p) => p.classList.toggle("hidden", p.id !== `p-${b.dataset.p}`));
});
class Cancelled extends Error {}
async function waitJob(id, progEl, hooks = {}) {
let roiAsked = false;
while (true) {
const j = await api(`/api/jobs/${id}`);
setProg(progEl, j.progress, j.message);
if (j.partial && hooks.partial) hooks.partial(j.partial);
if (j.status === "need_roi" && !roiAsked && hooks.needRoi) { roiAsked = true; hooks.needRoi(j.roi_request); }
if (j.status !== "need_roi") roiAsked = false;
if (j.status === "done") return j.result;
if (j.status === "cancelled") { setProg(progEl, j.progress, "중지됨"); throw new Cancelled(j.message || "중지됨"); }
if (j.status === "error") {
setProg(progEl, 1, "오류: " + j.error); const e = new Error(j.error); if (j.ytdlp_suspect) e.ytdlp = true;
if (j.partial_dl) e.partialDl = j.partial_dl;
if (j.report_id) setTimeout(() => askReport({ id: j.report_id, message: j.error, stage: j.kind }), 400);
throw e;
}
await new Promise((r) => setTimeout(r, 700));
}
}
async function cancelJobs(ids, question) {
ids = ids.filter(Boolean); if (!ids.length) return false;
if (!confirm(question)) return false;
for (const id of ids) { try { await api(`/api/jobs/${id}/cancel`, {}); } catch (e) { /* 이미 끝남 */ } }
toast("중지 요청을 보냈습니다. 잠시 후 멈춥니다.");
return true;
}
document.querySelectorAll(".tab").forEach((b) => b.onclick = () => {
document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
$("#tab-yt").classList.toggle("hidden", b.dataset.tab !== "yt");
$("#tab-local").classList.toggle("hidden", b.dataset.tab !== "local");
if (b.dataset.tab === "local") loadRecent();
});
$("#ytInfoBtn").onclick = async () => {
const url = $("#ytUrl").value.trim(); if (!url) return;
status("영상 정보 확인 중…");
try {
const i = await api("/api/yt/info", { url });
$("#ytInfo").classList.remove("hidden");
$("#ytThumb").src = i.thumbnail || "";
$("#ytTitle").textContent = i.title;
$("#ytSub").textContent = `${i.uploader || ""} · ${fmt(i.duration)}`;
const sel = $("#ytQuality"); sel.innerHTML = "";
i.qualities.forEach((q) => {
const o = document.createElement("option"); o.value = q.height;
o.textContent = `${q.height}p${q.fps > 30 ? q.fps : ""}${q.avc1 ? "" : " (H.264 없음)"}`;
sel.appendChild(o);
});
const want = +(state.cfg.default_height || 1080);
const pref = i.qualities.find((q) => q.height <= want) || i.qualities[i.qualities.length - 1];
if (pref) sel.value = pref.height;
status("");
} catch (e) { failMsg(e); }
};
$("#ytDlBtn").onclick = async () => {
if (!$("#ytUrl").value.trim()) return;
if (!(await beginNewJob())) return;
setDlButtons(true);
try {
const src = { kind: "youtube", url: $("#ytUrl").value.trim(), height: +$("#ytQuality").value, prefer_avc: $("#ytAvc").checked, title: $("#ytTitle").textContent };
const r = await api("/api/yt/download", { url: src.url, height: src.height, prefer_avc: src.prefer_avc, analyze: true });
state.jobs.dl = r.job; state.jobs.an = r.analysis_job; state.jobs.dlRunning = true;
$("#dlStop").classList.remove("hidden");
openVideo({ vid: r.vid, name: r.name, info: r.info, ready: false });
state.src = src; state.recId = null; state.recStatus = null;
status("분석용 영상을 받는 중이에요. 다 받으면 바로 분석을 시작해요.");
runAnalysisJob(r.analysis_job, true);
const v = await waitJob(r.job, $("#dlProg"));
$("#dlStop").classList.add("hidden"); state.jobs.dlRunning = false;
if (state.vid === v.vid) markReady(v);
toast("다운로드 완료 · 이제 내보낼 수 있어요", true);
} catch (e) {
$("#dlStop").classList.add("hidden"); state.jobs.dlRunning = false;
if (e instanceof Cancelled) { status("다운로드를 중지했습니다"); toast("다운로드를 중지했습니다"); }
else if (e.partialDl) { setDlButtons(false); return askPartialDl(e, () => $("#ytDlBtn").onclick(), () => saveRecord("pending")); }
else failMsg(e);
}
setDlButtons(false);
};
async function askPartialDl(e, retry, save) {
const p = e.partialDl || {};
status(`영상을 일부만 받았어요 (${fmt(p.got)} / ${fmt(p.exp)})`, true);
const again = confirm(`유튜브에서 아직 처리 중인 영상이라 제대로 받아지지 않은 것 같아요.\n받은 길이 ${fmt(p.got)} / 영상 길이 ${fmt(p.exp)} (두 번 받아 봤어요)\n\n` +
`[확인] 지금 다시 받기\n[취소] 작업 저장해 두기 (나중에 지난 작업에서 열면 다시 받아요)`);
if (again) return retry();
if (await save()) toast("작업을 저장해 뒀어요 · 잠시 뒤 지난 작업에서 열면 다시 받아요", true);
}
$("#ytDlOnlyBtn").onclick = async () => {
if (!$("#ytUrl").value.trim()) return;
setDlButtons(true);
try {
const r = await api("/api/yt/download", { url: $("#ytUrl").value.trim(), height: +$("#ytQuality").value, prefer_avc: $("#ytAvc").checked, analyze: false });
state.jobs.dl = r.job; state.jobs.an = null; state.jobs.dlRunning = true;
$("#dlStop").classList.remove("hidden");
status("전체 영상을 받는 중입니다");
const v = await waitJob(r.job, $("#dlProg"));
$("#dlStop").classList.add("hidden"); state.jobs.dlRunning = false;
status(`저장했습니다: ${v.path}`);
toast("다운로드 완료 · PC 파일 탭에서 불러와 분석할 수 있어요", true);
} catch (e) {
$("#dlStop").classList.add("hidden"); state.jobs.dlRunning = false;
if (e instanceof Cancelled) { status("다운로드를 중지했습니다"); toast("다운로드를 중지했습니다"); }
else failMsg(e);
}
setDlButtons(false);
};
function setDlButtons(busy) { $("#ytDlBtn").disabled = busy; $("#ytDlOnlyBtn").disabled = busy; }
$("#dlStop").onclick = () => cancelJobs([state.jobs.dl, state.jobs.an],
"다운로드를 중지할까요?\n받으면서 하던 분석도 함께 멈추고, 받다 만 파일은 지웁니다.");
$("#pickBtn").onclick = async () => {
try { const v = await api("/api/local/pick", {}); if (!v.cancelled && (v.vid === state.vid || await beginNewJob())) openVideo(v); } catch (e) { failMsg(e); }
};
$("#openPathBtn").onclick = async () => {
try { const v = await api("/api/local/open", { path: $("#localPath").value }); if (v.vid === state.vid || await beginNewJob()) openVideo(v); } catch (e) { failMsg(e); }
};
async function loadRecent() {
const list = await api("/api/recent");
const el = $("#recent"); el.innerHTML = list.length ? "받아둔 영상: " : "";
list.forEach((f) => {
const a = document.createElement("a"); a.href = "#"; a.textContent = f.name; a.style.marginRight = "12px"; a.style.color = "var(--accent2)";
a.onclick = async (e) => { e.preventDefault(); const v = await api("/api/local/open", { path: f.path }); if (v.vid === state.vid || await beginNewJob()) openVideo(v); };
el.appendChild(a);
});
}
function showLoaded(v) {
const el = $("#loaded"); el.classList.remove("hidden");
const i = v.info || {};
el.innerHTML = state.ready
? `<b>${esc(v.name)}</b> · ${i.width}×${i.height} · ${Math.round(i.fps)}fps · ${fmt(i.duration)} <span class="muted">${i.vcodec || ""}</span>`
: `<b>${esc(v.name)}</b> · ${fmt(i.duration)} <span class="warn">다운로드 중 — 받는 대로 분석 중</span>`;
}
function openVideo(v) {
state.src = v.path && !v.remote ? { kind: "local", local_path: v.path, title: v.name } : null;
state.recId = null; state.recStatus = null;
state.vid = v.vid; state.info = v.info; state.name = v.name; state.ready = v.ready !== false; state.remote = v.remote || null;
showRemoteNote();
state.segments = []; state.roi = null; state.tlDirty = false;
showLoaded(v);
$("#player").removeAttribute("src");
if (state.ready) $("#player").src = `/api/video/${v.vid}`;
$("#roiBox").classList.add("hidden"); $("#playerBox").classList.remove("hidden");
$("#roiLine").classList.add("hidden"); $("#audioLine").classList.add("hidden");
renderSegments(); updateLocks(); updateStepper();
goStep(2);
if (state.ready) status("영상을 불러왔습니다. '자동 분석'을 누르세요.");
}
function showRemoteNote() {
const r = state.remote;
$("#lqNote").classList.toggle("hidden", !r);
$("#expRemote").classList.toggle("hidden", !r);
if (!r) return;
$("#lqNote").textContent = `이 미리보기는 분석용 ${r.analysis_height}p 저화질 영상입니다. 내보내는 영상은 고른 화질(${r.height}p)로, 유튜브 원본에서 곡 구간만 받아서 만듭니다.`;
$("#expRemote").textContent = `화질: ${r.height}p · 유튜브 원본에서 체크한 곡 구간만 받아서 자릅니다 (영상 전체를 받지 않음).`;
}
function markReady(v) {
state.ready = true; state.info = v.info; state.name = v.name; state.remote = v.remote || state.remote; showRemoteNote();
showLoaded(v);
const t = $("#player").currentTime || 0;
$("#player").src = `/api/video/${v.vid}`; $("#player").currentTime = t;
updateLocks(); renderSegments();
}
function updateLocks() {
$("#exportBtn").disabled = !state.ready;
$("#exLock").classList.toggle("hidden", state.ready);
$("#analyzeBtn").disabled = state.analyzing || !state.ready;
$("#addSegBtn").disabled = !state.ready;
}
function applyResult(res, partial) {
const old = Object.fromEntries(state.segments.map((s) => [s.id, s]));
const manual = state.segments.filter((s) => s.manual);
state.segments = res.segments.map((s) => {
const o = old[s.id];
if (o && o.edited && o.thumb === s.thumb) return o;
return { ...s, pre_pad: 0, post_pad: 0, checked: o ? o.checked : s.checked !== false,
orig_start: s.song_start, orig_end: s.result_end };
}).concat(manual).sort((a, b) => a.song_start - b.song_start);
state.roi = res.roi; state.roiMethod = res.roi_method;
showRoiLine(res);
renderSegments();
}
function showRoiLine(res) {
const info = res.roi_info || {};
const how = { auto: "자동 감지", auto_uncertain: "자동 감지(불확실)", manual: "직접 지정", full: "전체 화면" }[res.roi_method] || res.roi_method;
$("#roiLine").classList.remove("hidden");
$("#roiLine").classList.toggle("warn", res.roi_method === "auto_uncertain");
$("#roiTxt").textContent = `게임 화면 영역: ${how} (${res.roi.map((v) => v.toFixed(2)).join(", ")})` + (info.reason ? ` · ${info.reason}` : "")
+ (res.devices ? ` · 디코딩 ${res.devices.decode}, OCR ${res.devices.ocr}` : "") + (res.elapsed ? ` · ${Math.round(res.elapsed)}초` : "");
state.roiFrameT = info.frame_t || 0;
const a = res.audio;
if (a && (a.used || a.start_sound || a.reason)) {
$("#audioLine").classList.remove("hidden");
$("#audioLine").textContent = "소리 분석: " + [a.used ? `리절트 멜로디 ${a.melody_hits}곳 (${a.source}), 화면에서 놓친 곡 ${a.added}개 보충` : (a.reason || ""), a.start_sound || "", a.fail_sound || ""].filter(Boolean).join(" · ");
}
}
async function runAnalysisJob(jid, live) {
state.jobs.an = jid; state.analyzing = true; updateLocks();
$("#anStop").classList.remove("hidden"); $("#anStopSave").classList.toggle("hidden", !state.src); $("#anResume").classList.add("hidden");
try {
const res = await waitJob(jid, $("#anProg"), {
partial: (p) => applyResult(p, true),
needRoi: (req) => { goStep(2); openRoiEditor({ roi: req.roi, t: req.t, reason: req.reason, jid, confident: req.confident }); },
});
applyResult(res, false);
closeRoi();
if (state.segments.length) saveRecord("done").then((ok) => ok && toast(`${state.segments.length}곡을 찾았어요 · 지난 작업에 저장했어요`, true));
if (!state.segments.length) status("곡을 찾지 못했습니다. 화면 영역이나 감지 설정을 확인하거나 수동으로 추가해 보세요.", true);
else {
status(`${state.segments.length}곡 감지` + (state.ready ? "" : " · 다운로드가 끝나면 내보낼 수 있어요"));
toast(`${state.segments.length}곡을 찾았습니다`, true);
if (state.step === 2) goStep(3);
}
} catch (e) {
if (e instanceof Cancelled) { status("분석을 중지했습니다"); toast("분석을 중지했습니다"); }
else if (!/일부만 받았어요/.test(e.message || "")) failMsg(e);
closeRoi();
}
$("#anStop").classList.add("hidden"); $("#anStopSave").classList.add("hidden");
state.analyzing = false; updateLocks(); renderSegments();
}
$("#analyzeBtn").onclick = () => startAnalysis(null);
async function startAnalysis(roi) {
try {
const { job } = await api("/api/analyze", { vid: state.vid, force: $("#forceChk").checked || !!roi, roi });
goStep(2);
runAnalysisJob(job, false);
} catch (e) { failMsg(e); }
}
$("#anStop").onclick = () => cancelJobs([state.jobs.an], "분석을 중지할까요?" + (state.jobs.dlRunning ? "\n같이 받던 영상 다운로드도 멈춰요." : "") + "\n지금까지 찾은 곡을 남기려면 '중지하고 저장'을 누르세요.");
$("#anStopSave").onclick = async () => {
if (!confirm("분석을 멈추고 지금까지 찾은 곡을 지난 작업에 저장할까요?\n나중에 지난 작업에서 열어 이어서 분석할 수 있어요.")) return;
const jid = state.jobs.an;
const pct = Math.round(parseFloat($("#anProg .bar").style.width) || 0);
if (jid) await api(`/api/jobs/${jid}/cancel`, {}).catch(() => 0);
if (await saveRecord("stopped", { percent: pct, stage: $("#anProg span").textContent })) toast("중지하고 저장했어요 · 새 작업 화면의 지난 작업에서 다시 열 수 있어요", true);
};
$("#anResume").onclick = () => { $("#anResume").classList.add("hidden"); startAnalysis(state.roi); };
function recordFromState(status, extra = {}) {
const src = state.src || {};
return { id: state.recId || undefined, name: src.title || state.name, kind: src.kind || "local", url: src.url || null,
height: src.height || null, prefer_avc: src.prefer_avc !== false, local_path: src.local_path || null,
duration: state.info?.duration || 0, roi: state.roi, roi_method: state.roiMethod, status,
segments: state.segments.map((s) => ({ ...s })), ...extra };
}
async function saveRecord(status, extra) {
if (!state.src) return false;
try {
const r = await api("/api/records/save", { record: recordFromState(status, extra), vid: state.vid });
state.recId = r.id; state.recStatus = status; loadRecords();
return true;
} catch (e) { console.warn(e); return false; }
}
let _autoT = null;
function autoSave() {
if (!state.recId || state.analyzing) return;
clearTimeout(_autoT); _autoT = setTimeout(() => saveRecord(state.recStatus || "done"), 1500);
}
function fmtDate(sec) { const d = new Date(sec * 1000); const p = (v) => String(v).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }
async function loadRecords() {
let list = [];
try { list = await api("/api/records"); } catch (e) { return; }
const box = $("#recList"); box.innerHTML = list.length ? "" : `<span class="muted">저장한 작업이 없어요</span>`;
list.forEach((r) => {
const el = document.createElement("div"); el.className = "rec";
const st = r.status === "stopped" ? `<span class="st stopped">중지 ${r.percent || 0}%</span>`
: r.status === "pending" ? `<span class="st stopped">다시 받기 필요</span>` : `<span class="st done">완료</span>`;
el.innerHTML = `${r.thumb ? `<img src="/api/records/${r.id}/thumb?u=${r.updated}">` : `<img alt="">`}
<div class="info"><b>${esc(r.name || r.url || r.local_path || "작업")}</b>
<span class="muted">${fmtDate(r.updated)} · ${r.songs}곡 (체크 ${r.checked}) · ${r.kind === "youtube" ? `유튜브 ${r.height || ""}p` : "PC 파일"}</span> ${st}</div>
<button class="primary" data-a="open">${r.status === "stopped" ? "이어하기" : r.status === "pending" ? "다시 받기" : "열기"}</button><button data-a="del">삭제</button>`;
el.querySelector('[data-a="open"]').onclick = () => openRecord(r.id);
el.querySelector('[data-a="del"]').onclick = async () => {
if (!confirm(`'${r.name}' 작업 기록을 지울까요?\n(받은 영상이나 내보낸 파일은 지우지 않습니다)`)) return;
await api(`/api/records/${r.id}/delete`, {}); if (state.recId === r.id) state.recId = null; loadRecords();
};
box.appendChild(el);
});
}
async function openRecord(rid) {
let rec;
try { rec = await api(`/api/records/${rid}`); } catch (e) { return failMsg(e); }
if (!(await beginNewJob())) return;
let v;
try {
if (rec.kind === "youtube") {
try { v = await api(`/api/records/${rid}/open_video`, {}); } catch (e) { v = null; }
}
if (v) status("지난 작업: 저장해 둔 분석용 영상을 열었어요");
else if (rec.kind === "youtube") {
status("지난 작업: 분석용 영상을 다시 받는 중…");
const r = await api("/api/yt/download", { url: rec.url, height: rec.height || 1080, prefer_avc: rec.prefer_avc !== false, analyze: true, reopen: true });
if (r.job) {
state.jobs.dl = r.job; state.jobs.dlRunning = true; $("#dlStop").classList.remove("hidden");
try { v = await waitJob(r.job, $("#dlProg")); } finally { $("#dlStop").classList.add("hidden"); state.jobs.dlRunning = false; }
} else v = r;
} else {
v = await api("/api/local/open", { path: rec.local_path });
}
} catch (e) {
if (e instanceof Cancelled) return status("다시 받기를 중지했습니다");
if (e.partialDl) return askPartialDl(e, () => openRecord(rid), async () => true);
return failMsg(e);
}
openVideo(v);
state.src = { kind: rec.kind, url: rec.url, height: rec.height, prefer_avc: rec.prefer_avc, local_path: rec.local_path, title: rec.name };
state.recId = rec.id; state.recStatus = rec.status;
state.segments = (rec.segments || []).map((s) => ({ ...s, _rec: rec.id }));
state.roi = rec.roi; state.roiMethod = rec.roi_method || "manual";
renderSegments(); updateTimelineText(true);
if (rec.status === "pending") {
status("지난 작업: 영상을 다 받았어요. 분석을 시작해요");
startAnalysis(rec.roi || null);
} else if (rec.status === "stopped") {
$("#anResume").classList.remove("hidden"); goStep(2);
status(`지난 작업을 열었어요 (${state.segments.length}곡). '이어서 분석'을 누르면 저장한 게임 영역으로 분석을 다시 해요.`);
} else {
goStep(3); status(`지난 작업을 열었어요 (${state.segments.length}곡)`);
}
toast("지난 작업을 열었어요", true);
}
loadRecords();
$("#addSegBtn").onclick = () => addSegAt($("#player").currentTime || 0);
const roiEd = { roi: [0, 0, 1, 1], t: 0, jid: null, drag: null, preset: null };
let presets = { presets: [], last: null, max: 10 };
const sameRoi = (a, b) => a && b && a.every((v, i) => Math.abs(v - b[i]) < 0.004);
function renderPresets() {
const box = $("#roiPresets"); box.innerHTML = "";
presets.presets.forEach((p) => {
const b = document.createElement("span");
b.className = "pset" + (sameRoi(roiEd.roi, p.roi) ? " on" : "");
b.innerHTML = `${esc(p.name)} <span class="x" title="프리셋 지우기">✕</span>`;
b.onclick = (e) => {
if (e.target.classList.contains("x")) {
if (!confirm(`'${p.name}' 프리셋을 지울까요?`)) return;
api("/api/roi/presets/delete", { name: p.name }).then((d) => { presets = d; renderPresets(); });
return;
}
roiEd.roi = p.roi.slice(); roiEd.preset = p.name; drawRoiRect(); renderPresets();
};
box.appendChild(b);
});
}
async function loadPresets() { try { presets = await api("/api/roi/presets"); } catch (e) { /* 없으면 빈 목록 */ } }
function askPresetName(first) {
return new Promise((resolve) => {
const m = $("#presetModal");
$("#presetTitle").textContent = first ? "이 영역을 프리셋으로 저장할까요?" : "다른 영역으로 바꾸셨어요. 새 프리셋으로 저장할까요?";
$("#presetDesc").textContent = first ? "방송 화면 구성은 보통 같아서, 다음부터는 이 영역이 먼저 적용됩니다. 이름을 지어 주세요."
: `저장하면 미리보기 위 프리셋 버튼에 하나 더 생깁니다 (최대 ${presets.max}개).`;
$("#presetName").value = ""; m.classList.remove("hidden"); setTimeout(() => $("#presetName").focus(), 50);
const done = (v) => { m.classList.add("hidden"); resolve(v); };
$("#presetSkip").onclick = () => done(null);
$("#presetSave").onclick = () => { const n = $("#presetName").value.trim(); if (!n) return toast("이름을 넣어 주세요"); done(n); };
$("#presetName").onkeydown = (e) => { if (e.key === "Enter") $("#presetSave").click(); if (e.key === "Escape") done(null); };
});
}
async function rememberRoi(roi) {
const hit = presets.presets.find((p) => sameRoi(roi, p.roi));
if (hit) { presets = await api("/api/roi/presets/use", { name: hit.name }).catch(() => presets); return; }
const first = presets.presets.length === 0;
if (!first && presets.presets.length >= presets.max) {
toast(`프리셋은 ${presets.max}개까지예요. 새로 저장하려면 하나를 지워 주세요`); return;
}
const name = await askPresetName(first);
if (!name) return;
try { presets = await api("/api/roi/presets/save", { name, roi }); toast(`'${name}' 프리셋을 저장했어요`, true); }
catch (e) { toast(e.message); }
}
async function openRoiEditor({ roi, t, reason, jid, confident }) {
roiEd.roi = (roi || [0, 0, 1, 1]).slice(); roiEd.t = Math.max(0, t || 0); roiEd.jid = jid || null; roiEd.preset = null;
await loadPresets();
if (jid && presets.presets.length) {
const p = presets.presets.find((x) => x.name === presets.last) || presets.presets[0];
roiEd.roi = p.roi.slice(); roiEd.preset = p.name; confident = true;
}
renderPresets();
const box = $("#roiBox"); box.classList.remove("hidden"); $("#playerBox").classList.add("hidden"); applyPreview();
box.classList.toggle("ok", !jid);
$("#roiMsg").textContent = roiEd.preset && jid ? `프리셋 '${roiEd.preset}' 영역을 먼저 적용했어요. 맞으면 '이 영역으로 분석 시작', 다르면 다른 프리셋을 고르거나 사각형을 맞춰 주세요.`
: !jid ? "영역을 고친 뒤 '이 영역으로 다시 분석'을 누르면 이 영역으로 다시 분석합니다."
: confident ? "자동으로 찾은 게임 화면 영역입니다. 맞으면 '이 영역으로 분석 시작', 다르면 사각형을 맞춘 뒤 누르세요. 확정한 영역만 분석합니다."
: `5초 안에 경계를 찾지 못했어요 (${reason || ""}). 게임 화면에 맞게 사각형을 맞춘 뒤 '이 영역으로 분석 시작'을 누르세요.`;
box.classList.toggle("ok", !jid || !!confident);
$("#roiOk").textContent = jid ? "이 영역으로 분석 시작" : "이 영역으로 다시 분석";
loadRoiFrame();
if (jid) toast(confident ? "게임 화면 영역을 확인해 주세요" : "게임 화면 영역을 지정해 주세요");
}
function closeRoi() { $("#roiBox").classList.add("hidden"); $("#playerBox").classList.remove("hidden"); applyPreview(); setTimeout(drawTimeline, 30); }
function loadRoiFrame() {
$("#roiImg").src = `/api/frame/${state.vid}?t=${roiEd.t.toFixed(2)}&w=960&_=${Date.now()}`;
$("#roiT").textContent = fmt(roiEd.t);
}
$("#roiImg").onload = drawRoiRect;
$("#roiImg").onerror = () => { $("#roiT").textContent = `${fmt(roiEd.t)} 화면을 읽지 못함 (아직 안 받은 부분일 수 있어요)`; };
function drawRoiRect() {
const img = $("#roiImg"), r = $("#roiRect"), [x, y, w, h] = roiEd.roi;
r.style.left = `${x * img.clientWidth}px`; r.style.top = `${y * img.clientHeight}px`;
r.style.width = `${w * img.clientWidth}px`; r.style.height = `${h * img.clientHeight}px`;
}
window.addEventListener("resize", () => { if (!$("#roiBox").classList.contains("hidden")) drawRoiRect(); });
function stagePos(e) {
const b = $("#roiImg").getBoundingClientRect();
return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))];
}
$("#roiStage").addEventListener("pointerdown", (e) => {
e.preventDefault();
const [px, py] = stagePos(e);
const h = e.target.dataset && e.target.dataset.h;
if (h) roiEd.drag = { mode: h };
else if (e.target.id === "roiRect") roiEd.drag = { mode: "move", ox: px - roiEd.roi[0], oy: py - roiEd.roi[1] };
else { roiEd.drag = { mode: "new", sx: px, sy: py }; roiEd.roi = [px, py, 0, 0]; }
$("#roiStage").setPointerCapture(e.pointerId);
});
$("#roiStage").addEventListener("pointermove", (e) => {
const d = roiEd.drag; if (!d) return;
const [px, py] = stagePos(e);
let [x, y, w, h] = roiEd.roi;
if (d.mode === "move") {
x = Math.min(1 - w, Math.max(0, px - d.ox)); y = Math.min(1 - h, Math.max(0, py - d.oy));
} else if (d.mode === "new") {
x = Math.min(d.sx, px); y = Math.min(d.sy, py); w = Math.abs(px - d.sx); h = Math.abs(py - d.sy);
} else {
let x2 = x + w, y2 = y + h;
if (d.mode.includes("w")) x = Math.min(px, x2 - 0.02); else x2 = Math.max(px, x + 0.02);
if (d.mode.includes("n")) y = Math.min(py, y2 - 0.02); else y2 = Math.max(py, y + 0.02);
w = x2 - x; h = y2 - y;
}
roiEd.roi = [x, y, w, h]; drawRoiRect();
});
$("#roiStage").addEventListener("pointerup", () => renderPresets());
$("#roiStage").addEventListener("pointerup", () => {
if (roiEd.drag && roiEd.drag.mode === "new" && (roiEd.roi[2] < 0.03 || roiEd.roi[3] < 0.03)) roiEd.roi = [0, 0, 1, 1];
roiEd.drag = null; drawRoiRect();
});
$("#roiPrev").onclick = () => { roiEd.t = Math.max(0, roiEd.t - 30); loadRoiFrame(); };
$("#roiNext").onclick = () => { roiEd.t += 30; loadRoiFrame(); };
$("#roiFull").onclick = () => { roiEd.roi = [0, 0, 1, 1]; drawRoiRect(); renderPresets(); };
$("#roiClose").onclick = () => {
if (roiEd.jid) { if (!confirm("확정하지 않고 닫으면 자동으로 찾은 영역 그대로 분석합니다. 닫을까요?")) return;
api(`/api/jobs/${roiEd.jid}/roi`, { roi: null }); roiEd.jid = null; }
closeRoi();
};
$("#roiOk").onclick = async () => {
const roi = roiEd.roi.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000);
if (roi[2] < 0.05 || roi[3] < 0.05) return toast("영역이 너무 작아요");
await rememberRoi(roi);
closeRoi();
if (roiEd.jid) { await api(`/api/jobs/${roiEd.jid}/roi`, { roi }); roiEd.jid = null; status("지정한 영역으로 분석을 계속합니다"); }
else startAnalysis(roi);
};
$("#roiEditBtn").onclick = () => {
if (state.analyzing) return toast("분석이 끝난 뒤에 고칠 수 있어요 (지금은 중지 후 다시 분석)");
if (!state.ready) return toast("다운로드가 끝난 뒤에 영역을 고쳐 다시 분석할 수 있어요");
goStep(2);
openRoiEditor({ roi: state.roi, t: state.roiFrameT || (state.info?.duration || 0) * 0.3 });
};
function showDevices() {
const d = state.devices, gpuOk = d.gpu_ok;
const gpuRadio = document.querySelector('input[name=dev][value=gpu]');
gpuRadio.disabled = !gpuOk;
$("#devGpuLbl").classList.toggle("disabled", !gpuOk);
$("#devGpuLbl").lastChild.textContent = gpuOk ? ` GPU (${d.gpu_name || "사용 가능"})` : " GPU (없음)";
document.querySelector(`input[name=dev][value=${state.cfg.device === "gpu" && gpuOk ? "gpu" : "cpu"}]`).checked = true;
const nv = d.encoders.includes("h264_nvenc") ? "NVENC" : d.encoders.find((e) => e !== "libx264") || "";
const parts = [];
if (state.cfg.device === "gpu" && gpuOk) {
parts.push(`OCR: ${d.ocr_gpu ? "GPU(" + d.ocr_gpu + ")" : "CPU (GPU용 OCR 모듈 미설치)"}`);
parts.push(d.cpu_threads >= 12 ? "화면 디코딩: CPU 3개 병렬 (이 PC는 CPU가 GPU 디코더보다 빨라서)" : `화면 디코딩: GPU(${d.hw_decode}) + CPU 병렬`);
parts.push(`내보내기: ${nv ? nv + " + GPU 디코딩" : "CPU"}`);
} else {
parts.push(gpuOk ? "CPU만 사용 (느림)" : "GPU를 찾지 못해 CPU로 분석합니다");
}
$("#devInfo").textContent = parts.join(" · ");
const b = $("#devBadge");
b.textContent = gpuOk ? `GPU: ${d.gpu_name || d.hw_decode}` : "GPU 없음 · CPU";
b.classList.toggle("gpu", gpuOk && state.cfg.device === "gpu");
}
document.querySelectorAll("input[name=dev]").forEach((r) => r.onchange = async () => {
const c = await api("/api/config", { device: r.value }); state.cfg = c.config; showDevices();
toast(r.value === "gpu" ? "GPU 우선으로 분석합니다" : "CPU로만 분석합니다 (느림)", true);
});
async function loadConfig() {
const c = await api("/api/config");
state.cfg = c.config; state.encoders = c.encoders; state.devices = c.devices;
$("#cfg_analyze_failed").checked = c.config.analyze_failed !== false;
$("#setExportDir").value = c.config.export_dir || ""; $("#setExportDir").placeholder = c.export_dir;
$("#setHeight").value = String(c.config.default_height || 1080);
$("#setDelLq").checked = !!c.config.delete_prev_lq; $("#setDelHq").checked = !!c.config.delete_prev_hq;
$("#setReport").value = c.config.report_mode === "off" ? "off" : "ask";
$("#prevDelLq").checked = !!c.config.delete_prev_lq; $("#prevDelHq").checked = !!c.config.delete_prev_hq;
$("#expDir").placeholder = c.config.export_dir || c.export_dir;
const enc = $("#expEnc"); enc.innerHTML = `<option value="auto">자동 (${state.cfg.device === "gpu" ? c.encoders[0] : "libx264"})</option>` + c.encoders.map((e) => `<option>${e}</option>`).join("");
$("#verText").textContent = c.version || "";
$("#hdrVer").textContent = c.version ? "v" + c.version : "";
refreshYtdlp(false);
showDevices();
}
$("#saveCfgBtn").onclick = async () => {
const d = {};
d.analyze_failed = $("#cfg_analyze_failed").checked;
d.export_dir = $("#setExportDir").value.trim(); d.default_height = +$("#setHeight").value;
d.delete_prev_lq = $("#setDelLq").checked; d.delete_prev_hq = $("#setDelHq").checked;
d.report_mode = $("#setReport").value;
await api("/api/config", d); await loadConfig(); toast("기본설정을 저장했습니다", true);
};
function cutRange(s) { return [s.song_start, s.result_end]; }
function renderMini() {
const ol = $("#miniList"); ol.innerHTML = "";
$("#miniCount").textContent = state.segments.length ? `${state.segments.length}곡` + (state.analyzing ? " · 찾는 중" : "") : (state.analyzing ? "찾는 중…" : "");
state.segments.forEach((s, i) => {
const li = document.createElement("li");
const kt = kindTag(s);
li.innerHTML = `<i class="bar" style="background:${s.checked ? segColor(i) : "#3a3f4d"}"></i><span class="t">${fmt(s.song_start)}</span>
<span>${esc(s.title || "(제목 없음)")} <span class="muted">${esc(s.level || "")}</span></span>${kt ? `<span class="tag ${kt[0]}">${kt[1]}</span>` : ""}${s.interim ? `<span class="tag interim" title="받는 중에 먼저 읽은 제목이에요. 분석이 끝나면 다시 정해요">임시</span>` : ""}`;
li.onclick = () => { if (state.ready) { state.previewEnd = null; $("#player").currentTime = Math.max(0, s.song_start - 2); } };
ol.appendChild(li);
});
}
function nowT() { return $("#player")?.currentTime || 0; }
function timeLine(label, cls, v, orig) {
const moved = orig != null && Math.abs(v - orig) > 0.05 ? "moved" : "";
return `<div class="line tline nudge-${cls}"><span class="tl">${label}</span><input class="${cls} ${moved}" value="${fmt(v)}">
<button data-d="-5">-5</button><button data-d="-1">-1</button><button data-d="-0.1">-0.1</button><button data-d="0.1">+0.1</button><button data-d="1">+1</button><button data-d="5">+5</button>
<div class="posbtns"><button class="now" title="지금 영상 재생 위치로 맞추기">⏱ 현재 위치로 <span class="nowt">${fmt(nowT())}</span></button>
<button class="reset" title="분석이 잡았던 시각으로 되돌리기">↺ 원래 위치로 <span>${fmt(orig)}</span></button></div></div>`;
}
function seekPause(t) {
if (!state.ready) return;
const p = $("#player"); state.previewEnd = null; p.pause(); p.currentTime = Math.max(0, t);
}
function scoreText(v) { return v > 0 ? ` · 점수 ${Math.floor(v / 1000)}` : ""; }
function resultText(s) { return scoreText(s.score) + (s.grade ? ` · ${s.grade}` : "") + (s.plate ? ` · ${s.plate}` : ""); }
const GRADE_TABLE = [[995000, "SSS+"], [990000, "SSS"], [985000, "SS+"], [980000, "SS"], [975000, "S+"], [970000, "S"],
[960000, "AAA+"], [950000, "AAA"], [940000, "AA+"], [920000, "AA"], [900000, "A+"], [800000, "A"],
[700000, "B"], [600000, "C"], [500000, "D"]];
function gradeFor(score) {
if (!(score > 0)) return "";
for (const [lim, g] of GRADE_TABLE) if (score >= lim) return g;
return "F";
}
const PLATES = [["", "플레이트 없음"], ["PG", "PG 퍼펙트"], ["UG", "UG 얼티밋"], ["EG", "EG 익스트림"], ["SG", "SG 슈퍼브"],
["MG", "MG 마블러스"], ["TG", "TG 탤런티드"], ["FG", "FG 페어"], ["RG", "RG 러프"]];
function resultLine(s) {
const pl = PLATES.map(([v, n]) => `<option value="${v}" ${(s.plate || "") === v ? "selected" : ""}>${n}</option>`).join("");
return `<div class="line resline"><span class="tl">점수</span>
<input class="score" inputmode="numeric" maxlength="7" placeholder="예: 938762" value="${s.score > 0 ? s.score : ""}" title="점수 6자리 (1,000,000까지)">
<span class="grade-b ${s.grade ? "" : "empty"} ${plateFail(s) ? "fail" : ""}" title="등급은 점수로 정해져요. 플레이트가 없으면 실패(회색)">${esc(s.grade || "등급")}</span>
<select class="plate" title="플레이트">${pl}</select></div>`;
}
function resBadge(s) {
const parts = [s.score > 0 ? Math.floor(s.score / 1000) : "", s.grade || "", s.plate || ""].filter(Boolean);
return parts.length ? `<span class="resbadge" title="점수(앞 세 자리) · 등급 · 플레이트">${esc(parts.join(" "))}</span>` : "";
}
function thumbErr(s, tag, kind) {
const rid = s._rec || state.recId;
return rid ? `if(!this.dataset.f){this.dataset.f=1;this.src='/api/records/${rid}/t/${tag}_${kind}.jpg'}else this.remove()` : "this.remove()";
}
function renderSegments() {
const list = $("#segList"); list.innerHTML = "";
$("#segCount").textContent = `${state.segments.filter((s) => s.checked).length}/${state.segments.length}` + (state.analyzing ? " · 찾는 중" : "");
const canPlay = state.ready;
const dis = canPlay ? "" : "disabled";
const D = state.info?.duration || 0;
let prevEnd = 0;
state.segments.forEach((s, i) => {
if (!state.analyzing && s.song_start - prevEnd > GAP_SEC) list.appendChild(gapRow(prevEnd, s.song_start));
prevEnd = Math.max(prevEnd, s.result_end);
const row = document.createElement("div"); row.dataset.id = s.id;
row.className = "seg" + (s.checked ? "" : " off") + (s.id === state.activeId ? " active" : "");
row.style.setProperty("--c", segColor(i));
const tag = s.thumb || s.id;
const thumbs = s.manual ? `<span class="muted">수동</span>` :
`<img src="/api/thumb/${state.vid}/${tag}_select.jpg" title="곡 선택 화면 (클릭: 이동)" data-seek="${s.song_start - 6}" onerror="${thumbErr(s, tag, "select")}">
<img src="/api/thumb/${state.vid}/${tag}_result.jpg" title="끝 화면 (클릭: 이동)" data-seek="${s.result_start + 1}" onerror="${thumbErr(s, tag, "result")}">`;
const low = s.title_conf < 70 ? "conf-low" : "";
const kt = kindTag(s);
row.innerHTML = `
<div class="ckcol"><input type="checkbox" class="ck" ${s.checked ? "checked" : ""}><span>${i + 1}</span></div>
<div class="thumbs">${thumbs}</div>
<div>
<div class="line"><input class="title ${low}" value="${esc(s.title)}" placeholder="곡 제목 (글자를 치면 곡 목록에서 찾아요)" autocomplete="off"></div>
<div class="line"><input class="level" value="${esc(s.level)}" placeholder="레벨 (S18)">
${kt ? `<span class="tag ${kt[0]}">${kt[1]}</span>` : ""}${needChecks(s).map((x) => `<span class="tag chk">${x}</span>`).join("")}
<span class="meta">${s.manual ? "" : `신뢰도 ${s.title_conf}%${s.id_method === "jacket" ? " (곡 화면)" : s.id_method === "thumb" ? " (썸네일)" : s.id_method === "songdb" ? " (곡 목록)" : ""}${s.start_method === "sound" ? " · 시작 소리 기준" : ""}`}</span></div>
${resultLine(s)}
${timeLine("시작", "ts", s.song_start, s.orig_start)}
${timeLine("끝", "te", s.result_end, s.orig_end)}
<div class="line muted">길이 <span class="dur">${fmt(cutRange(s)[1] - cutRange(s)[0])}</span></div>
<div class="line"><button class="pv primary" ${canPlay ? "" : "disabled title='다운로드가 끝나면 미리볼 수 있어요'"}>▶ 미리보기</button>
<button class="pvS" title="시작 부분만 6초" ${dis}>시작</button><button class="pvE" title="끝 부분만 6초" ${dis}>끝</button>
<button class="del" title="삭제">✕ 삭제</button>
</div>
</div>`;
const edited = () => { s.edited = true; autoSave(); };
const upd = () => { edited(); row.querySelector(".dur").textContent = fmt(cutRange(s)[1] - cutRange(s)[0]); drawTimeline(); renderMini(); updateTimelineText(); };
row.querySelector(".ck").onchange = (e) => { s.checked = e.target.checked; edited(); renderSegments(); };
titleSearch(row.querySelector(".title"), s);
const scoreIn = row.querySelector(".score");
scoreIn.oninput = () => { scoreIn.value = scoreIn.value.replace(/\D/g, "").slice(0, 7); };
scoreIn.onchange = () => {
let v = parseInt(scoreIn.value, 10);
if (!(v > 0)) v = 0;
v = Math.min(v, 1000000);
scoreIn.value = v ? v : "";
s.score = v || null; s.grade = gradeFor(v) || null; s.score_edited = true;
edited(); renderSegments(); updateTimelineText(); tlfPreview();
};
row.querySelector(".plate").onchange = (e) => { s.plate = e.target.value || null; s.plate_edited = true; edited(); renderSegments(); updateTimelineText(); };
row.querySelector(".title").onchange = (e) => { s.title = e.target.value; s.title_conf = 100; s.edited_title = true; e.target.classList.remove("conf-low"); edited(); renderSegments(); renderMini(); updateTimelineText(); };
row.querySelector(".level").onchange = (e) => { s.level = e.target.value; edited(); renderMini(); updateTimelineText(); };
const setTime = (which, t) => {
if (isNaN(t)) return;
const D = state.info?.duration || Infinity;
if (which === "ts") s.song_start = Math.min(Math.max(0, t), s.result_end - 1);
else { s.result_end = Math.max(Math.min(D, t), s.song_start + 1); s.edited_end = true; }
const v = which === "ts" ? s.song_start : s.result_end;
row.querySelector(`.${which}`).value = fmt(v);
row.querySelector(`.${which}`).classList.toggle("moved", Math.abs(v - (which === "ts" ? s.orig_start : s.orig_end)) > 0.05);
upd(); seekPause(v);
};
["ts", "te"].forEach((w) => {
const cur = () => (w === "ts" ? s.song_start : s.result_end);
row.querySelector(`.${w}`).onchange = (e) => setTime(w, parseT(e.target.value));
row.querySelectorAll(`.nudge-${w} [data-d]`).forEach((b) => b.onclick = () => setTime(w, cur() + +b.dataset.d));
row.querySelector(`.nudge-${w} .reset`).onclick = () => setTime(w, w === "ts" ? s.orig_start : s.orig_end);
row.querySelector(`.nudge-${w} .now`).onclick = () => {
if (!state.ready) return toast("다운로드가 끝나면 쓸 수 있어요");
if (!PV[state.step]) return toast("미리보기를 켜고 영상 위치를 맞춘 뒤 눌러 주세요");
setTime(w, $("#player").currentTime || 0);
};
});
row.querySelector(".pv").onclick = () => { const [a, b] = cutRange(s); preview(s, a, b); };
row.querySelector(".pvS").onclick = () => { const [a2] = cutRange(s); preview(s, a2, a2 + 6); };
row.querySelector(".pvE").onclick = () => { const [, b2] = cutRange(s); preview(s, b2 - 6, b2); };
row.querySelector(".del").onclick = () => { state.segments = state.segments.filter((x) => x !== s); renderSegments(); };
row.querySelectorAll("[data-seek]").forEach((img) => img.onclick = () => { if (state.ready) $("#player").currentTime = +img.dataset.seek; });
list.appendChild(row);
if (typeof SD !== "undefined" && SD.id === s.id) SD.adoptRow(row);
});
if (!state.analyzing && state.segments.length && D - prevEnd > GAP_SEC) list.appendChild(gapRow(prevEnd, D));
renderMini();
updateStepper();
drawTimeline();
updateTimelineText();
}
$("#checkAll").onchange = (e) => { state.segments.forEach((s) => s.checked = e.target.checked); renderSegments(); };
function chapterTime(t, long) {
t = Math.max(0, Math.floor(t));
const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
const p2 = (v) => String(v).padStart(2, "0");
return long ? `${h}:${p2(m)}:${p2(s)}` : `${p2(m)}:${p2(s)}`;
}
const TLF_NAMES = { score: "점수", grade: "등급", plate: "플레이트" };
const TLF_DEFAULT = { order: ["score", "grade", "plate"], on: { score: true, grade: true, plate: true }, seps: [" | ", " ", " "] };
function tlfLoad() {
try { const v = JSON.parse(localStorage.getItem("piu_tlfmt") || "null"); if (v && v.order && v.seps) return v; } catch (e) {}
return JSON.parse(JSON.stringify(TLF_DEFAULT));
}
let TLF = tlfLoad();
function tlfSave() { localStorage.setItem("piu_tlfmt", JSON.stringify(TLF)); }
function tlfValue(s, k) {
if (k === "score") return s.score > 0 ? String(TLF.scoreFull ? s.score : Math.floor(s.score / 1000)) : "";
return (s[k] || "").trim();
}
function tlfSuffix(s) {
let out = "", j = 0;
TLF.order.forEach((k) => { const v = TLF.on[k] ? tlfValue(s, k) : ""; if (v) { out += (TLF.seps[j] ?? " ") + v; j++; } });
return out;
}
function tlfVis(t) { return esc(t).replace(/ /g, "<i>·</i>"); }
function renderTlfmt() {
const box = $("#tlFmtRows"); box.innerHTML = "";
TLF.order.forEach((k, i) => {
const row = document.createElement("div"); row.className = "tlfmt-row";
row.innerHTML = `<input type="checkbox" ${TLF.on[k] ? "checked" : ""}><span class="nm">${TLF_NAMES[k]}</span>${k === "score" ?
`<select class="sfull" title="점수 자리 수"><option value="0" ${TLF.scoreFull ? "" : "selected"}>앞 3자리</option><option value="1" ${TLF.scoreFull ? "selected" : ""}>6자리 전체</option></select>` : ""}
<label class="muted">앞 글자</label><input class="sep" maxlength="6" value="${esc(TLF.seps[i])}"><span class="vis">${tlfVis(TLF.seps[i])}</span>
<button data-m="-1" ${i === 0 ? "disabled" : ""}>▲</button><button data-m="1" ${i === TLF.order.length - 1 ? "disabled" : ""}>▼</button>`;
row.querySelector("input[type=checkbox]").onchange = (e) => { TLF.on[k] = e.target.checked; tlfChanged(); };
const sf = row.querySelector(".sfull"); if (sf) sf.onchange = () => { TLF.scoreFull = sf.value === "1"; tlfChanged(); };
const sep = row.querySelector("input.sep");
sep.oninput = () => { TLF.seps[i] = sep.value.slice(0, 6); row.querySelector(".vis").innerHTML = tlfVis(TLF.seps[i]); tlfChanged(false); };
row.querySelectorAll("button[data-m]").forEach((b) => b.onclick = () => {
const j = i + Number(b.dataset.m); [TLF.order[i], TLF.order[j]] = [TLF.order[j], TLF.order[i]]; tlfChanged();
});
box.appendChild(row);
});
tlfPreview();
}
function tlfPreview() {
const s = state.segments.find((x) => x.score || x.grade || x.plate) || { title: "곡명", level: "S21", score: 998399, grade: "SSS", plate: "MG" };
$("#tlFmtPrev").textContent = `${(s.title || "곡명").trim()}${s.level ? " " + s.level : ""}${tlfSuffix(s)}`;
}
function tlfChanged(rerender = true) { tlfSave(); if (rerender) renderTlfmt(); else tlfPreview(); updateTimelineText(true); }
$("#tlFmtReset").onclick = () => { TLF = JSON.parse(JSON.stringify(TLF_DEFAULT)); tlfChanged(); };
renderTlfmt();
function buildTimeline() {
const segs = state.segments.slice().sort((a, b) => a.song_start - b.song_start);
const long = (state.info?.duration || 0) >= 3600 || segs.some((s) => s.result_end >= 3600);
const pad = $("#tlBasis").value === "pad";
const lines = [];
const times = segs.map((s) => Math.max(0, pad ? cutRange(s)[0] : s.song_start));
if ($("#tlIntro").checked && segs.length && Math.floor(times[0]) > 0) lines.push(`${chapterTime(0, long)} ${$("#tlIntroText").value.trim() || "시작"}`);
segs.forEach((s, i) => {
const lv = $("#tlLevel").checked && s.level ? ` ${s.level}` : "";
lines.push(`${chapterTime(times[i], long)} ${(s.title || "").trim() || "(제목 없음)"}${lv}${tlfSuffix(s)}`);
});
return lines.join("\n");
}
function updateTimelineText(force) {
if (state.tlDirty && !force) { $("#tlMsg").textContent = "직접 고친 내용 유지 중 · ↻ 다시 만들기로 갱신"; return; }
$("#tlText").value = buildTimeline(); state.tlDirty = false; $("#tlMsg").textContent = ""; tlfPreview();
}
$("#tlText").oninput = () => { state.tlDirty = true; };
["#tlBasis", "#tlLevel", "#tlIntro", "#tlIntroText"].forEach((id) => $(id).addEventListener("change", () => updateTimelineText(true)));
$("#tlRegen").onclick = () => updateTimelineText(true);
$("#tlCopy").onclick = async () => {
const text = $("#tlText").value;
try { await navigator.clipboard.writeText(text); }
catch (e) { $("#tlText").select(); document.execCommand("copy"); }
$("#tlMsg").textContent = `복사했습니다 (${text.split("\n").filter(Boolean).length}줄)`;
};
$("#tlSave").onclick = async () => {
try {
const r = await api("/api/timeline/save", { text: $("#tlText").value, name: state.name || "timeline", out_dir: $("#expDir").value.trim() });
$("#tlMsg").textContent = `저장: ${r.path}`; toast("타임라인을 저장했습니다", true);
} catch (e) { failMsg(e); }
};
function preview(s, a, b) {
if (!state.ready) return toast("다운로드가 끝나면 미리볼 수 있어요");
if (!PV[state.step]) {
PV[state.step] = true; localStorage.setItem("piu_pv" + state.step, "1"); applyPreview(); setTimeout(drawTimeline, 50);
}
const p = $("#player");
state.activeId = s.id; state.previewEnd = b;
document.querySelectorAll(".seg").forEach((el) => el.classList.toggle("active", el.dataset.id === s.id));
p.currentTime = Math.max(0, a); p.play();
$("#previewInfo").innerHTML = `<b>${esc(s.title || "(제목 없음)")}</b> ${esc(s.level || "")} · ${fmt(a)} → ${fmt(b)} (${fmt(b - a)})`;
}
$("#player").addEventListener("timeupdate", () => {
const p = $("#player");
const nt = fmt(p.currentTime || 0);
document.querySelectorAll(".seg .nowt").forEach((el) => { if (el.textContent !== nt) el.textContent = nt; });
if (state.previewEnd != null && p.currentTime >= state.previewEnd) { p.pause(); state.previewEnd = null; $("#previewInfo").innerHTML += " · 끝"; }
drawTimeline();
});
$("#player").addEventListener("error", () => { if (state.ready && $("#player").getAttribute("src")) status("브라우저가 이 영상 코덱을 재생하지 못합니다. 유튜브는 'H.264 우선'으로 다시 받거나, 분석/내보내기는 그대로 가능합니다.", true); });
function drawTimeline() {
const c = $("#timeline"); const W = c.clientWidth; if (!W) return;
c.width = W * devicePixelRatio; c.height = 46 * devicePixelRatio;
const g = c.getContext("2d"); g.scale(devicePixelRatio, devicePixelRatio); g.clearRect(0, 0, W, 46);
const D = state.info?.duration || 1; const x = (t) => (t / D) * W;
g.fillStyle = "#1b1f2a"; g.fillRect(0, 14, W, 22);
state.segments.forEach((s, i) => {
const col = s.checked ? segColor(i) : "#3a3f4d";
const [a, b] = cutRange(s), rs = s.result_start ?? s.result_end;
g.globalAlpha = 0.35; g.fillStyle = col; g.fillRect(x(a), 14, Math.max(1, x(b) - x(a)), 22);
g.globalAlpha = 1; g.fillRect(x(s.song_start), 16, Math.max(1, x(rs) - x(s.song_start)), 18);
g.fillStyle = s.checked ? "rgba(255,255,255,.75)" : "#4a5060"; g.fillRect(x(rs), 16, Math.max(1, x(s.result_end) - x(rs)), 18);
if (s.id === state.activeId) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.strokeRect(x(a), 13, Math.max(2, x(b) - x(a)), 24); }
});
g.globalAlpha = 1; g.fillStyle = "#8b92a5"; g.font = "10px sans-serif";
const step = [60, 300, 600, 1800, 3600, 7200].find((s) => D / s <= 12) || 7200;
for (let t = 0; t < D; t += step) { g.fillRect(x(t), 36, 1, 4); g.fillText(fmt(t).replace(/\.\d$/, ""), x(t) + 2, 46); }
const cur = $("#player").currentTime || 0; g.fillStyle = "#fff"; g.fillRect(x(cur) - 1, 8, 2, 30);
}
$("#timeline").onclick = (e) => {
if (!state.ready) return;
const r = e.target.getBoundingClientRect(); const t = ((e.clientX - r.left) / r.width) * (state.info?.duration || 0);
state.previewEnd = null; $("#player").currentTime = t;
const hit = state.segments.find((s) => { const [a, b] = cutRange(s); return t >= a && t <= b; });
if (hit && state.step === 3) {
state.activeId = hit.id; renderSegments();
const el = document.querySelector(`.seg[data-id="${hit.id}"]`); if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
};
window.addEventListener("resize", drawTimeline);
$("#exportBtn").onclick = async () => {
if (!state.ready) return toast("다운로드(오디오 포함)가 끝나면 내보낼 수 있어요");
const segs = state.segments.filter((s) => s.checked);
if (!segs.length) return status("선택된 곡이 없습니다", true);
$("#exportBtn").disabled = true; $("#exList").innerHTML = "";
try {
const { job } = await api("/api/export", { vid: state.vid, segments: segs, mode: $("#expMode").value, encoder: $("#expEnc").value,
crf: +$("#expCrf").value, out_dir: $("#expDir").value.trim(), prefix: $("#expPrefix").value.trim() });
state.jobs.ex = job; $("#exStop").classList.remove("hidden");
const outs = await waitJob(job, $("#exProg"));
$("#exList").innerHTML = outs.map((o) => `<li>${esc(o)}</li>`).join("");
const nThumb = typeof exportThumbs === "function" ? await exportThumbs(segs).catch(() => 0) : 0;
status(`${outs.length}개 파일 저장 완료` + (nThumb ? ` · 썸네일 ${nThumb}장` : "")); toast(`${outs.length}개 파일 저장 완료` + (nThumb ? ` · 썸네일 ${nThumb}장` : ""), true);
} catch (e) {
if (e instanceof Cancelled) { status("내보내기를 중지했습니다 (만들던 파일은 지웠습니다)"); toast("내보내기를 중지했습니다"); }
else failMsg(e);
}
$("#exStop").classList.add("hidden");
$("#exportBtn").disabled = !state.ready;
};
$("#exStop").onclick = () => cancelJobs([state.jobs.ex], "내보내기를 중지할까요?\n이미 저장된 파일은 그대로 두고, 만들던 파일만 지웁니다.");
$("#openDirBtn").onclick = () => api("/api/open_folder", { path: $("#expDir").value.trim() });
$("#setExportPick").onclick = () => api("/api/open_folder", { path: $("#setExportDir").value.trim() });
async function chooseFolder(input) {
try {
const r = await api("/api/pick_folder", { initial: input.value.trim() || input.placeholder });
if (!r.cancelled) { input.value = r.path; input.dispatchEvent(new Event("change")); }
} catch (e) { failMsg(e); }
}
$("#setExportChoose").onclick = () => chooseFolder($("#setExportDir"));
$("#expDirChoose").onclick = () => chooseFolder($("#expDir"));
$("#expMode").onchange = () => { const copy = $("#expMode").value === "copy"; $("#expEnc").disabled = copy; $("#expCrf").disabled = copy; };
window.addEventListener("beforeunload", (e) => { if (state.analyzing || state.jobs.dlRunning) { e.preventDefault(); e.returnValue = ""; } });
goStep(1);
loadConfig().catch((e) => status(e.message, true));
const RP = { queue: [], cur: null };
const STAGE_NAME = { download: "다운로드", analyze: "분석", export: "내보내기", update: "업데이트", ytdlp: "yt-dlp 받기", startup: "지난 실행", manual: "직접 보고" };
function askReport(r) {
if (RP.queue.some((x) => x.id === r.id) || (RP.cur && RP.cur.id === r.id)) return;
RP.queue.push(r); if (!RP.cur) nextReport();
}
function nextReport() {
RP.cur = RP.queue.shift() || null;
if (!RP.cur) { $("#reportModal").classList.add("hidden"); return; }
const manual = RP.cur.manual;
$("#rpTitle").textContent = RP.cur.log ? "지난 기록 보내기" : manual ? "문제 보고하기" : RP.cur.stage === "startup" ? "지난번에 프로그램이 갑자기 꺼졌어요" : `${STAGE_NAME[RP.cur.stage] || "작업"} 중 오류가 났어요`;
$("#rpDesc").textContent = RP.cur.log ? `${RP.cur.summary} — 이 실행 기록을 개발자에게 보내요. 어떤 일이 있었는지 적어 주세요.` : manual ? "곡을 잘못 찾았거나 점수·제목을 틀리게 읽은 것처럼 고쳐야 할 점을 적어 주세요. 개발자에게 바로 전달돼요."
: "개발자에게 오류 보고를 보내면 원인을 찾아 고치는 데 도움이 돼요. 보낼까요?";
$("#rpMsg").textContent = manual || RP.cur.log ? "" : (RP.cur.message || "").slice(0, 600);
$("#rpMsg").classList.toggle("hidden", manual || !!RP.cur.log);
$("#rpLogLbl").classList.toggle("hidden", !manual);
$("#rpNote").value = ""; $("#rpNote").placeholder = manual ? "예) 2번째 곡 제목이 '시'로 나와요. 실제로는 ○○이에요." : "어떤 상황이었는지 적어 주시면 고치는 데 도움이 돼요 (선택)";
$("#rpSend").disabled = false;
$("#reportModal").classList.remove("hidden");
}
$("#rpSend").onclick = async () => {
const r = RP.cur; if (!r) return;
$("#rpSend").disabled = true;
try {
const res = r.log
? await api("/api/logs/send", { id: r.log, note: $("#rpNote").value })
: r.manual
? await api("/api/report/manual", { note: $("#rpNote").value, include_log: $("#rpLog").checked, context: r.context || "" })
: await api("/api/report/send", { id: r.id, note: $("#rpNote").value });
toast(res.ok ? "보냈어요. 고마워요!" : res.queued ? "지금은 보낼 수 없어 저장해 뒀어요. 다음에 켤 때 다시 보내요" : "보내지 못했어요", res.ok || res.queued);
} catch (e) { $("#rpSend").disabled = false; return failMsg(e); }
nextReport(); refreshReportQueued(); loadLogs();
};
$("#rpSkip").onclick = async () => { const r = RP.cur; if (r && !r.manual && !r.log) await api("/api/report/discard", { id: r.id }).catch(() => 0); nextReport(); };
$("#reportBtn").onclick = () => {
const ctx = [state.name ? `영상: ${state.name}` : "", state.src?.url ? `주소: ${state.src.url}` : "", state.segments.length ? `${state.segments.length}곡` : ""].filter(Boolean).join(" · ");
askReport({ id: "manual-" + Date.now(), manual: true, stage: "manual", context: ctx });
};
async function refreshReportQueued() {
const p = await api("/api/report/pending").catch(() => null); if (!p) return;
$("#reportQueued").textContent = p.queued ? `보내지 못해 저장된 보고 ${p.queued}개 (켤 때 다시 보내요)` : "";
return p;
}
async function loadLogs() {
const list = await api("/api/logs").catch(() => []);
const box = $("#logList");
box.innerHTML = list.length ? "" : `<span class="muted">기록이 없어요</span>`;
const p2 = (v) => String(v).padStart(2, "0");
list.forEach((l) => {
const d = new Date((l.start || 0) * 1000);
const el = document.createElement("div"); el.className = "logrow" + (l.bad ? " bad" : "");
el.innerHTML = `<span class="dot"></span><div class="info"><b>${esc(l.summary)}</b>
<span class="muted">${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())} · v${esc(l.version || "")}
${l.current ? " · 지금 실행 중" : l.status === "crash" ? " · 강제 종료" : l.bad ? " · 오류" : ""}${l.sent ? " · 보냄" : ""}</span></div>
<button data-a="send">보내기</button><button data-a="copy">복사</button><button data-a="view">보기</button><button data-a="del">지우기</button>`;
el.querySelector('[data-a="send"]').onclick = () => askReport({ id: "log-" + l.id, log: l.id, summary: l.summary });
el.querySelector('[data-a="copy"]').onclick = async () => {
try {
const text = await (await fetch(`/api/logs/${l.id}`)).text();
try { await navigator.clipboard.writeText(text); }
catch (e) { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
toast(`기록을 복사했어요 (${text.split("\n").length}줄)`, true);
} catch (e) { failMsg(e); }
};
el.querySelector('[data-a="view"]').onclick = () => window.open(`/api/logs/${l.id}`, "_blank");
if (l.current) el.querySelector('[data-a="del"]').remove();
else el.querySelector('[data-a="del"]').onclick = async () => { await api("/api/logs/delete", { id: l.id }); loadLogs(); };
box.appendChild(el);
});
}
document.querySelector('.mtab[data-step="4"]').addEventListener("click", () => { loadLogs(); refreshReportQueued(); });
setTimeout(async () => { const p = await refreshReportQueued(); for (const r of p?.pending || []) askReport(r); }, 2500);
async function checkUpdate(manual) {
const info = $("#updInfo");
if (manual) { $("#updCheckBtn").disabled = true; info.textContent = "확인 중…"; }
try {
const r = await api("/api/update/check");
if (r.error) { info.textContent = `확인하지 못했습니다 (${r.error})`; if (manual) toast("업데이트 정보를 가져오지 못했습니다"); return; }
info.textContent = r.latest ? `최신 버전 ${r.latest}${r.date ? " (" + r.date + ")" : ""} · ${r.source}에서 확인` : "";
if (r.failed) {
api("/api/update/failed_seen", {}).catch(() => 0);
if (confirm(`업데이트(${r.failed})가 적용되지 않았어요. 지금 버전은 ${r.current}이에요.\n\n`
+ "사이트에서 새 버전을 받아 PIUEncoder 폴더에 덮어쓰면 돼요 (설정·작업 기록은 그대로).\n지금 다운로드 페이지를 열까요?")) {
api("/api/open_site", {}).catch(() => 0);
}
return;
}
if (r.update) showUpdate(r);
else if (manual) toast(r.dev ? "개발용 실행에서는 업데이트하지 않습니다" : "최신 버전을 쓰고 있어요", true);
} catch (e) { info.textContent = "확인하지 못했습니다: " + e.message; }
finally { $("#updCheckBtn").disabled = false; }
}
function showUpdate(r) {
$("#updLatest").textContent = r.latest; $("#updCurrent").textContent = r.current;
$("#updNotes").innerHTML = (r.notes || []).map(([v, lines]) =>
`<h4>${esc(v)}</h4><ul>${(lines || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`).join("") || "<p>변경 내역이 없습니다</p>";
$("#updProg").classList.add("hidden"); $("#updGo").disabled = false; $("#updLater").disabled = false;
$("#updModal").classList.remove("hidden");
}
$("#updLater").onclick = () => $("#updModal").classList.add("hidden");
$("#updSite").onclick = (e) => { e.preventDefault(); api("/api/open_site", {}).catch(() => 0); };
$("#updCheckBtn").onclick = () => checkUpdate(true);
$("#updGo").onclick = async () => {
$("#updGo").disabled = true; $("#updLater").disabled = true;
try {
const r = await api("/api/update/apply", {});
await waitJob(r.job, $("#updProg"));
setProg($("#updProg"), 1, "업데이트 완료 · 다시 시작합니다");
await api("/api/update/restart", {});
} catch (e) {
setProg($("#updProg"), 1, "업데이트 실패: " + e.message);
$("#updLater").disabled = false; $("#updGo").disabled = false;
}
};
async function refreshYtdlp(withLatest) {
try {
const r = await api("/api/ytdlp/status");
$("#ytdlpVer").textContent = r.installed ? r.version : (r.dev_module ? r.version : "없음");
$("#ytdlpInfo").textContent = r.latest ? `최신 ${r.latest}` + (r.update ? " · 새 버전이 있어요" : r.installed ? " · 최신입니다" : "") : "";
return r;
} catch (e) { $("#ytdlpInfo").textContent = "확인하지 못했습니다: " + e.message; return null; }
}
async function installYtdlp(r) {
$("#ytdlpBtn").disabled = true;
try {
const j = r && r.installing ? r.installing : (await api("/api/ytdlp/update", {})).job;
toast("yt-dlp를 받는 중입니다…", true);
await waitJob(j, $("#ytdlpProg"));
toast("yt-dlp를 준비했습니다", true);
} catch (e) { toast("yt-dlp를 받지 못했습니다: " + e.message); }
$("#ytdlpBtn").disabled = false; refreshYtdlp();
}
$("#ytdlpBtn").onclick = async () => {
$("#ytdlpInfo").textContent = "확인 중…";
const r = await refreshYtdlp(true);
if (!r) return;
if (!r.installed || r.update) await installYtdlp(r);
else toast(r.dev_module ? "개발용 실행: 파이썬 yt-dlp 모듈을 쓰는 중입니다" : "yt-dlp가 최신입니다", true);
};
async function startupYtdlp() {
try {
const r = await api("/api/ytdlp/status?auto=true");
refreshYtdlp();
if (r.installing) { installYtdlp(r); return; }
if (r.update) {
while (!$("#updModal").classList.contains("hidden")) await new Promise((x) => setTimeout(x, 1000));
if (confirm(`yt-dlp(유튜브 받기 도구) 새 버전이 있어요.\n지금 ${r.version} → 새 버전 ${r.latest}\n\n지금 바꿀까요?`)) installYtdlp(r);
}
} catch (e) { /* 인터넷이 안 되면 다음에 */ }
}
if (!sessionStorage.getItem("piu_ytdlp_checked")) { sessionStorage.setItem("piu_ytdlp_checked", "1"); setTimeout(startupYtdlp, 3000); }
if (!sessionStorage.getItem("piu_upd_checked")) { sessionStorage.setItem("piu_upd_checked", "1"); setTimeout(() => checkUpdate(false), 1500); }
let SONG_TITLES = null;
async function songTitles() {
if (!SONG_TITLES) { try { SONG_TITLES = await api("/api/song_titles"); } catch (e) { SONG_TITLES = []; } }
return SONG_TITLES;
}
const _nk = (t) => (t || "").toLowerCase().replace(/\s+/g, "");
function searchTitles(list, q) {
const k = _nk(q);
if (!k) return [];
const pre = [], mid = [];
for (const x of list) {
const a = _nk(x.t), b = _nk(x.en);
if (a.startsWith(k) || (b && b.startsWith(k))) pre.push(x);
else if (a.includes(k) || (b && b.includes(k))) mid.push(x);
}
return pre.concat(mid).slice(0, 10);
}
let _ddBox = null;
function closeTitleDD() { if (_ddBox) { _ddBox.remove(); _ddBox = null; } }
document.addEventListener("mousedown", (e) => { if (_ddBox && !_ddBox.contains(e.target) && !e.target.classList.contains("title")) closeTitleDD(); });
function titleSearch(inp, s) {
let sel = -1, items = [];
const pick = (x) => {
inp.value = x.t; closeTitleDD();
inp.dispatchEvent(new Event("change"));
};
const show = async () => {
const list = await songTitles();
const q = inp.value.trim();
items = q ? searchTitles(list, q) : (s.ocr_candidates || []).slice(0, 8).map((t) => ({ t, en: "", lv: [] }));
closeTitleDD(); sel = -1;
if (!items.length || document.activeElement !== inp) return;
const r = inp.getBoundingClientRect();
_ddBox = document.createElement("div"); _ddBox.className = "title-dd";
_ddBox.style.left = r.left + "px"; _ddBox.style.top = (r.bottom + 2) + "px"; _ddBox.style.minWidth = r.width + "px";
items.forEach((x, i) => {
const it = document.createElement("div"); it.className = "dd-it";
const lv = s.level && x.lv && x.lv.includes(s.level) ? ` <span class="dd-lv">${esc(s.level)}</span>` : "";
it.innerHTML = `<b>${esc(x.t)}</b>${x.en ? ` <span class="muted">${esc(x.en)}</span>` : ""}${lv}`;
it.onmousedown = (e) => { e.preventDefault(); pick(x); };
_ddBox.appendChild(it);
});
document.body.appendChild(_ddBox);
};
const mark = () => _ddBox && _ddBox.querySelectorAll(".dd-it").forEach((el, i) => el.classList.toggle("on", i === sel));
inp.addEventListener("input", show);
inp.addEventListener("focus", show);
inp.addEventListener("blur", () => setTimeout(closeTitleDD, 150));
inp.addEventListener("keydown", (e) => {
if (!_ddBox) return;
if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); mark(); e.preventDefault(); }
else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); mark(); e.preventDefault(); }
else if (e.key === "Enter" && sel >= 0) { pick(items[sel]); e.preventDefault(); }
else if (e.key === "Escape") closeTitleDD();
});
}