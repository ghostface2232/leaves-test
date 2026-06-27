import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35";

const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";

const PINCH_ON_RATIO = 0.40;
const PINCH_OFF_RATIO = 0.55;
const LEAF_HIT_RADIUS = 70;
const DRAG_PLUCK_THRESHOLD = 120;
const STORAGE_KEY = 'leafdivinationHistory_v1';
const HISTORY_LIMIT = 50;

const DO_EMOJIS = ['✨', '🚀', '🌟', '💪', '🌱', '🔥'];
const DONT_EMOJIS = ['🥲', '🌧️', '😴', '☕', '🤔', '🌫️'];
const DO_TEXT = '한번 해 보세요';
const DONT_TEXT = '이번에는 하지 마세요';

const state = {
  screen: 'start',
  concern: '',
  leaves: [],
  pluckedCount: 0,
  startWith: 'do',
  isPinching: false,
  pinchPoint: null,
  heldLeaf: null,
  pinchStartPoint: null,
  lastVerdict: null,
};

let canvas, ctx, camVideo, camOverlay, camCtx;
let handLandmarker = null;
let lastVideoTime = -1;
let rafId = null;

document.addEventListener('DOMContentLoaded', init);

function init() {
  canvas = document.getElementById('leaf-canvas');
  ctx = canvas.getContext('2d');
  camVideo = document.getElementById('cam');
  camOverlay = document.getElementById('cam-overlay');
  camCtx = camOverlay.getContext('2d');

  document.getElementById('start-button').addEventListener('click', onStart);
  document.getElementById('again-button').addEventListener('click', onAgain);
  document.getElementById('concern-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') onStart();
  });

  window.addEventListener('resize', () => {
    if (state.screen === 'plucking') {
      resizeCanvas();
    }
  });

  renderHistory();
}

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  const map = { start: 'screen-start', plucking: 'screen-pluck', result: 'screen-result' };
  document.getElementById(map[name]).classList.add('active');
  state.screen = name;
}

async function onStart() {
  const input = document.getElementById('concern-input');
  const concern = input.value.trim();
  if (!concern) {
    flagEmptyInput(input);
    return;
  }
  state.concern = concern;
  state.pluckedCount = 0;
  state.startWith = Math.random() < 0.5 ? 'do' : 'dont';
  state.isPinching = false;
  state.pinchPoint = null;
  state.heldLeaf = null;
  state.pinchStartPoint = null;

  showScreen('plucking');
  resizeCanvas();
  state.leaves = generateLeaves();
  drawScene();

  const hint = document.getElementById('loading-hint');
  hint.classList.remove('hidden');

  try {
    hint.textContent = '웹캠 권한을 확인해 주세요…';
    await initWebcam();
    hint.textContent = '손 인식 모델 불러오는 중…';
    await initHandLandmarker();
    hint.classList.add('hidden');
    startLoop();
  } catch (err) {
    hint.textContent = '웹캠을 켤 수 없어요. 브라우저 권한을 확인해 주세요.';
    console.error(err);
  }
}

function resizeCanvas() {
  if (!canvas || !canvas.clientWidth) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  camOverlay.width = camOverlay.clientWidth;
  camOverlay.height = camOverlay.clientHeight;
}

async function initWebcam() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480 },
    audio: false,
  });
  camVideo.srcObject = stream;
  await new Promise(resolve => {
    if (camVideo.readyState >= 2) return resolve();
    camVideo.onloadedmetadata = () => {
      camVideo.play();
      resolve();
    };
  });
}

async function initHandLandmarker() {
  if (handLandmarker) return;
  const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: MODEL_URL,
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 1,
  });
}

function startLoop() {
  cancelAnimationFrame(rafId);
  const tick = () => {
    detectAndProcess();
    drawScene();
    drawCamOverlay();
    if (state.screen === 'plucking') {
      rafId = requestAnimationFrame(tick);
    }
  };
  tick();
}

function detectAndProcess() {
  if (!handLandmarker || !camVideo.videoWidth) return;
  if (camVideo.currentTime === lastVideoTime) return;
  lastVideoTime = camVideo.currentTime;

  const result = handLandmarker.detectForVideo(camVideo, performance.now());

  if (!result.landmarks || !result.landmarks.length) {
    if (state.isPinching) {
      state.isPinching = false;
      onPinchEnd();
    }
    state.pinchPoint = null;
    return;
  }

  const lm = result.landmarks[0];
  const thumbTip = lm[4];
  const indexTip = lm[8];
  const wrist = lm[0];
  const middleMcp = lm[9];

  const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
  const handSize = Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y) || 0.0001;
  const ratio = pinchDist / handSize;

  const midX = (thumbTip.x + indexTip.x) / 2;
  const midY = (thumbTip.y + indexTip.y) / 2;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  state.pinchPoint = {
    x: (1 - midX) * cw,
    y: midY * ch,
    thumbX: (1 - thumbTip.x) * cw,
    thumbY: thumbTip.y * ch,
    indexX: (1 - indexTip.x) * cw,
    indexY: indexTip.y * ch,
    landmarks: lm,
  };

  const wasPinching = state.isPinching;
  if (!wasPinching && ratio < PINCH_ON_RATIO) {
    state.isPinching = true;
    onPinchStart();
  } else if (wasPinching && ratio > PINCH_OFF_RATIO) {
    state.isPinching = false;
    onPinchEnd();
  }

  if (state.isPinching && state.heldLeaf && state.pinchStartPoint) {
    const ddx = state.pinchPoint.x - state.pinchStartPoint.x;
    const ddy = state.pinchPoint.y - state.pinchStartPoint.y;
    if (Math.hypot(ddx, ddy) > DRAG_PLUCK_THRESHOLD) {
      pluck(state.heldLeaf);
      state.heldLeaf = null;
      state.pinchStartPoint = null;
    }
  }
}

function leafSway(leaf, now) {
  const wind = 1 + Math.sin(now * 0.0016) * 0.4;
  const t = now * leaf.swaySpeed + leaf.swayPhase;
  const swayAngle = wind * leaf.swayAmp * (Math.sin(t) + 0.3 * Math.sin(t * 2.3));
  return {
    angle: leaf.angle + swayAngle,
    length: leaf.length * (1 + 0.015 * Math.sin(t * 1.7)),
  };
}

function leafCentroid(leaf, now) {
  const { angle, length } = leafSway(leaf, now);
  return {
    x: leaf.stemX + Math.cos(angle) * length * 0.55,
    y: leaf.stemY + Math.sin(angle) * length * 0.55,
  };
}

function onPinchStart() {
  if (!state.pinchPoint) return;
  const { x, y } = state.pinchPoint;
  const now = performance.now();
  let best = null;
  let bestDist = Infinity;
  for (const leaf of state.leaves) {
    if (leaf.plucked) continue;
    const c = leafCentroid(leaf, now);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < LEAF_HIT_RADIUS && d < bestDist) {
      best = leaf;
      bestDist = d;
    }
  }
  if (best) {
    state.heldLeaf = best;
    state.pinchStartPoint = { x, y };
  }
}

function onPinchEnd() {
  state.heldLeaf = null;
  state.pinchStartPoint = null;
}

function pluck(leaf) {
  leaf.plucked = true;
  leaf.pluckedAt = performance.now();
  state.pluckedCount += 1;

  const idx = state.pluckedCount - 1;
  const startIsDo = state.startWith === 'do';
  const isDo = (idx % 2 === 0) ? startIsDo : !startIsDo;
  const verdict = isDo ? 'do' : 'dont';
  showAltMessage(verdict);

  const remaining = state.leaves.filter(l => !l.plucked).length;
  if (remaining === 0) {
    setTimeout(() => goToResult(verdict), 900);
  }
}

let emptyInputTimer = null;
function flagEmptyInput(input) {
  input.classList.remove('shake');
  void input.offsetWidth; // restart animation
  input.classList.add('shake', 'invalid');
  input.focus();
  const helper = document.getElementById('input-helper');
  helper.textContent = '고민을 한 줄 적어 주세요.';
  helper.classList.add('visible');
  clearTimeout(emptyInputTimer);
  emptyInputTimer = setTimeout(() => {
    input.classList.remove('invalid');
    helper.classList.remove('visible');
  }, 2000);
}

let altMessageTimer = null;
function showAltMessage(verdict) {
  const el = document.getElementById('alt-message');
  el.textContent = verdict === 'do' ? '해 보자' : '하지 말자';
  el.classList.remove('do', 'dont');
  el.classList.add(verdict);
  el.classList.add('visible');
  clearTimeout(altMessageTimer);
  altMessageTimer = setTimeout(() => el.classList.remove('visible'), 800);
}

function goToResult(verdict) {
  state.lastVerdict = verdict;
  const emojis = verdict === 'do' ? DO_EMOJIS : DONT_EMOJIS;
  const emoji = emojis[Math.floor(Math.random() * emojis.length)];
  const text = verdict === 'do' ? DO_TEXT : DONT_TEXT;

  const emojiEl = document.getElementById('result-emoji');
  const msgEl = document.getElementById('result-message');
  const conEl = document.getElementById('result-concern');
  emojiEl.textContent = emoji;
  msgEl.textContent = text;
  msgEl.classList.remove('do', 'dont');
  msgEl.classList.add(verdict);
  conEl.textContent = `"${state.concern}"`;

  saveHistory({
    concern: state.concern,
    verdict,
    emoji,
    text,
    at: Date.now(),
  });
  renderHistory();

  showScreen('result');
  cancelAnimationFrame(rafId);
  stopWebcam();
}

function stopWebcam() {
  if (camVideo.srcObject) {
    camVideo.srcObject.getTracks().forEach(t => t.stop());
    camVideo.srcObject = null;
  }
}

function onAgain() {
  document.getElementById('concern-input').value = '';
  showScreen('start');
  document.getElementById('concern-input').focus();
}

function generateLeaves() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const count = 10 + Math.floor(Math.random() * 11);

  const baseX = w / 2;
  const baseY = h * 0.93;
  const tipX = w / 2 + (Math.random() - 0.5) * 80;
  const tipY = h * 0.16;
  const ctrlX = baseX + (tipX - baseX) * 0.4 + (Math.random() - 0.5) * 100;
  const ctrlY = (baseY + tipY) * 0.5;
  const stem = { baseX, baseY, ctrlX, ctrlY, tipX, tipY };

  const leaves = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / (count + 1) * 0.88 + 0.06;
    const sp = bezierAt(stem, t);
    const tan = bezierTangent(stem, t);
    const tanAngle = Math.atan2(tan.y, tan.x);
    const side = i % 2 === 0 ? -1 : 1;
    const angle = tanAngle + side * (Math.PI * 0.42 + (Math.random() - 0.5) * 0.18);
    const length = 90 + Math.random() * 40;
    const width = 24 + Math.random() * 8;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    leaves.push({
      stemX: sp.x,
      stemY: sp.y,
      angle,
      length,
      width,
      cx: sp.x + dirX * length * 0.55,
      cy: sp.y + dirY * length * 0.55,
      hue: 92 + Math.random() * 28,
      lightness: 36 + Math.random() * 10,
      plucked: false,
      pluckedAt: 0,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.0009 + Math.random() * 0.0006,
      swayAmp: 0.05 + Math.random() * 0.04,
    });
  }
  canvas._stem = stem;
  leaves.sort((a, b) => a.stemY - b.stemY);
  return leaves;
}

function bezierAt(s, t) {
  const u = 1 - t;
  return {
    x: u*u*s.baseX + 2*u*t*s.ctrlX + t*t*s.tipX,
    y: u*u*s.baseY + 2*u*t*s.ctrlY + t*t*s.tipY,
  };
}

function bezierTangent(s, t) {
  return {
    x: 2*(1-t)*(s.ctrlX - s.baseX) + 2*t*(s.tipX - s.ctrlX),
    y: 2*(1-t)*(s.ctrlY - s.baseY) + 2*t*(s.tipY - s.ctrlY),
  };
}

function drawScene() {
  if (!ctx) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w/2, h*0.94, 30, w/2, h*0.94, 320);
  grad.addColorStop(0, 'rgba(90,122,76,0.14)');
  grad.addColorStop(1, 'rgba(90,122,76,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const s = canvas._stem;
  if (s) {
    ctx.strokeStyle = '#5A7A4C';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.baseX, s.baseY);
    ctx.quadraticCurveTo(s.ctrlX, s.ctrlY, s.tipX, s.tipY);
    ctx.stroke();
  }

  const now = performance.now();
  for (const leaf of state.leaves) {
    drawLeaf(leaf, now);
  }

  if (state.pinchPoint) {
    drawPinchIndicator(state.pinchPoint, state.isPinching);
  }
}

function drawPinchIndicator(p, pinching) {
  ctx.save();
  if (pinching) {
    ctx.shadowColor = 'rgba(177, 115, 74, 0.45)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(232, 162, 110, 0.85)';
    ctx.strokeStyle = 'rgba(177, 115, 74, 1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = 'rgba(47, 58, 45, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(47, 58, 45, 0.18)';
    ctx.shadowBlur = 6;
    for (const [cx, cy] of [[p.thumbX, p.thumbY], [p.indexX, p.indexY]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawLeaf(leaf, now) {
  let alpha = 1;
  let drift = 0;
  let angle = leaf.angle;
  let length = leaf.length;

  if (leaf.plucked) {
    const t = (now - leaf.pluckedAt) / 600;
    if (t > 1) return;
    alpha = 1 - t;
    drift = t * 36;
  } else if (leaf === state.heldLeaf && state.pinchPoint) {
    const dx = state.pinchPoint.x - leaf.stemX;
    const dy = state.pinchPoint.y - leaf.stemY;
    angle = Math.atan2(dy, dx);
    length = Math.max(leaf.length * 0.85, Math.hypot(dx, dy));
  } else {
    ({ angle, length } = leafSway(leaf, now));
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  const ax = leaf.stemX + Math.cos(angle) * drift;
  const ay = leaf.stemY + Math.sin(angle) * drift;
  ctx.translate(ax, ay);
  ctx.rotate(angle);

  const l = length;
  const w = leaf.width;
  const grad = ctx.createLinearGradient(0, 0, l, 0);
  grad.addColorStop(0, `hsl(${leaf.hue}, 35%, ${leaf.lightness}%)`);
  grad.addColorStop(1, `hsl(${leaf.hue}, 50%, ${leaf.lightness + 18}%)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(l*0.3, -w, l*0.85, -w*0.55, l, 0);
  ctx.bezierCurveTo(l*0.85, w*0.55, l*0.3, w, 0, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = `hsla(${leaf.hue}, 40%, ${Math.max(15, leaf.lightness - 12)}%, 0.55)`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(l * 0.96, 0);
  ctx.stroke();
  ctx.restore();
}

function drawCamOverlay() {
  const w = camOverlay.width;
  const h = camOverlay.height;
  camCtx.clearRect(0, 0, w, h);
  if (!state.pinchPoint || !state.pinchPoint.landmarks) return;

  const lm = state.pinchPoint.landmarks;
  const tx = (x) => (1 - x) * w;
  const ty = (y) => y * h;

  camCtx.strokeStyle = state.isPinching ? '#E8B07A' : 'rgba(180,210,170,0.7)';
  camCtx.lineWidth = 2;
  camCtx.beginPath();
  camCtx.moveTo(tx(lm[4].x), ty(lm[4].y));
  camCtx.lineTo(tx(lm[8].x), ty(lm[8].y));
  camCtx.stroke();

  camCtx.fillStyle = state.isPinching ? '#E8B07A' : '#B4D2AA';
  for (const p of lm) {
    camCtx.beginPath();
    camCtx.arc(tx(p.x), ty(p.y), 3, 0, Math.PI * 2);
    camCtx.fill();
  }
}

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveHistory(entry) {
  const all = loadHistory();
  all.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all.slice(0, HISTORY_LIMIT)));
}

function renderHistory() {
  const list = document.getElementById('history-list');
  const items = loadHistory();
  if (items.length === 0) {
    list.innerHTML = '<li class="empty">아직 기록이 없어요.<br>첫 고민을 점쳐 보세요.</li>';
    return;
  }
  list.innerHTML = items.map(item => {
    const d = new Date(item.at);
    const dStr = `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
    return `
      <li>
        <span class="meta">${dStr}</span>
        <div>${escapeHtml(item.concern)}</div>
        <span class="verdict ${item.verdict}">${item.emoji} ${item.text}</span>
      </li>
    `;
  }).join('');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
