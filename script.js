// ===== STATE & ELEMENTS =====
let selectedRole = null;
let previousScreen = "role";
let countdownInterval = null;
let isFinale = false;
let autoTriggeredMidnight = false;
let soundEnabled = true;

let audioCtx = null;
let masterGain = null;
let activeBoomVoices = 0;
const MAX_BOOM_VOICES = 4; // prevents clipping and keeps volume steady
let lastSpawnTime = 0;
let burstQueue = [];

const TARGET_DATE = new Date("January 1, 2027 00:00:00").getTime();

const screens = {
  role: document.getElementById("screen-role"),
  verify: document.getElementById("screen-verify"),
  countdown: document.getElementById("screen-countdown"),
  stage: document.getElementById("screen-stage"),
};

const modal = document.getElementById("celebration-modal");
const modalCard = document.getElementById("modal-card");
const soundToggleBtn = document.getElementById("sound-toggle");

const verifyTitle = document.getElementById("verify-title");
const verifySubtitle = document.getElementById("verify-subtitle");
const verifyInput = document.getElementById("verify-input");
const verifyError = document.getElementById("verify-error");
const verifyBtn = document.getElementById("verify-btn");

const countdownTitle = document.getElementById("countdown-title");
const previewBtn = document.getElementById("preview-btn");
const previewLockNote = document.getElementById("preview-lock-note");
const stageTitle = document.getElementById("stage-title");
const reopenBtn = document.getElementById("reopen-btn");
const msgTitle = document.getElementById("msg-title");
const msgBody = document.getElementById("msg-body");

function hasNewYearPassed() {
  return Date.now() >= TARGET_DATE;
}

function showScreen(name, trackHistory = true) {
  const current = Object.keys(screens).find((k) => !screens[k].classList.contains("hidden"));
  if (trackHistory && current && current !== name) {
    previousScreen = current;
  }
  Object.values(screens).forEach((s) => s.classList.add("hidden"));
  screens[name].classList.remove("hidden");
  screens[name].style.animation = "none";
  void screens[name].offsetWidth;
  screens[name].style.animation = "";
}

function goBackFromVerify() {
  if (!hasNewYearPassed()) {
    showScreen(previousScreen || "role", false);
  } else {
    showScreen("role", false);
  }
}

function goHome() {
  clearInterval(countdownInterval);
  burstQueue = [];
  closeCelebrationModal();
  verifyInput.value = "";
  verifyError.textContent = "";
  showScreen("role", false);
}

// ===== SYNCED WEB AUDIO ENGINE (NO SEPARATE DRIFTING TIMER) =====
async function ensureAudio() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();

    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, audioCtx.currentTime);
    compressor.knee.setValueAtTime(18, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(6, audioCtx.currentTime);

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.85, audioCtx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);
    audioCtx._bus = compressor;
  }
  if (audioCtx.state === "suspended") {
    try {
      await audioCtx.resume();
    } catch (_) {}
  }
  return audioCtx;
}

function canPlayAudio() {
  return soundEnabled && audioCtx && audioCtx.state === "running" && audioCtx._bus;
}

function playLaunchWhoosh(durationSec) {
  if (!canPlayAudio()) return;

  const now = audioCtx.currentTime;
  const dur = Math.max(0.22, Math.min(durationSec, 0.75));
  const len = Math.floor(audioCtx.sampleRate * dur);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const ch = buf.getChannelData(0);

  for (let i = 0; i < len; i++) {
    const t = i / len;
    ch[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * 0.4;
  }

  const noise = audioCtx.createBufferSource();
  noise.buffer = buf;

  const bp = audioCtx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.setValueAtTime(5, now);
  bp.frequency.setValueAtTime(480, now);
  bp.frequency.exponentialRampToValueAtTime(2200, now + dur);

  const g = audioCtx.createGain();
  g.gain.setValueAtTime(0.06, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);

  noise.connect(bp);
  bp.connect(g);
  g.connect(audioCtx._bus);
  noise.start(now);
}

function playSyncedExplosion(big, isHeart) {
  if (!canPlayAudio() || activeBoomVoices >= MAX_BOOM_VOICES) return;
  activeBoomVoices++;

  const now = audioCtx.currentTime;
  const dur = big ? 1.15 : 0.68;
  const len = Math.floor(audioCtx.sampleRate * dur);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);

  for (let i = 0; i < len; i++) {
    const env = Math.pow(1 - i / len, big ? 1.7 : 2.1);
    data[i] = (Math.random() * 2 - 1) * env;
  }

  const noise = audioCtx.createBufferSource();
  noise.buffer = buf;

  const lp = audioCtx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(big ? 1600 : 1050, now);
  lp.frequency.exponentialRampToValueAtTime(90, now + dur);

  const nGain = audioCtx.createGain();
  nGain.gain.setValueAtTime(big ? 0.34 : 0.18, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  noise.connect(lp);
  lp.connect(nGain);
  nGain.connect(audioCtx._bus);
  noise.start(now);

  // Chest thump
  const sub = audioCtx.createOscillator();
  const subGain = audioCtx.createGain();
  sub.type = "sine";
  sub.frequency.setValueAtTime(big ? 96 : 120, now);
  sub.frequency.exponentialRampToValueAtTime(30, now + (big ? 0.38 : 0.22));
  subGain.gain.setValueAtTime(big ? 0.26 : 0.14, now);
  subGain.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.4 : 0.24));
  sub.connect(subGain);
  subGain.connect(audioCtx._bus);
  sub.start(now);
  sub.stop(now + (big ? 0.42 : 0.25));

  // Crisp spark crackle (scheduled relative to `now`, never drifting)
  const sparks = big ? (isHeart ? 12 : 9) : 5;
  for (let i = 0; i < sparks; i++) {
    const offset = 0.08 + (i / sparks) * (big ? 0.65 : 0.35) + Math.random() * 0.05;
    const sDur = 0.045;
    const sLen = Math.floor(audioCtx.sampleRate * sDur);
    const sBuf = audioCtx.createBuffer(1, sLen, audioCtx.sampleRate);
    const sCh = sBuf.getChannelData(0);
    for (let j = 0; j < sLen; j++) {
      sCh[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / sLen, 3);
    }

    const sSrc = audioCtx.createBufferSource();
    sSrc.buffer = sBuf;

    const hp = audioCtx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(2100 + Math.random() * 2200, now + offset);

    const sGain = audioCtx.createGain();
    sGain.gain.setValueAtTime(0.045, now + offset);

    sSrc.connect(hp);
    hp.connect(sGain);
    sGain.connect(audioCtx._bus);
    sSrc.start(now + offset);
  }

  setTimeout(() => {
    activeBoomVoices = Math.max(0, activeBoomVoices - 1);
  }, dur * 1000);
}

async function toggleSound() {
  soundEnabled = !soundEnabled;
  soundToggleBtn.textContent = soundEnabled ? "🔊 Fireworks Audio: ON" : "🔇 Fireworks Audio: OFF";
  if (soundEnabled) {
    await ensureAudio();
    burstFinaleNow();
  }
}

// ===== ROLE SELECTION =====
async function selectRole(role) {
  selectedRole = role;
  verifyInput.value = "";
  verifyError.textContent = "";

  if (role === "gf") {
    verifyTitle.textContent = "Hi Jeanah 💜";
    verifySubtitle.textContent = "Unlock your special New Year surprise:";
    verifyInput.type = "password";
    verifyInput.inputMode = "numeric";
    verifyInput.placeholder = "Enter your birth year...";
    verifyBtn.className = "btn-gf";
  } else {
    verifyTitle.textContent = "Hello Family 🏡";
    verifySubtitle.textContent = "Enter any lucky number you want to join the celebration:";
    verifyInput.type = "number";
    verifyInput.placeholder = "Enter any number...";
    verifyBtn.className = "btn-family";
  }

  showScreen("verify");
  await ensureAudio();
  setTimeout(() => verifyInput.focus(), 120);
}

verifyInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") verifyAccess();
});

// ===== VERIFICATION =====
async function verifyAccess() {
  await ensureAudio();
  const val = verifyInput.value.trim();

  if (selectedRole === "gf") {
    if (val === "2006") {
      enterAfterVerification();
    } else {
      verifyError.textContent = "Incorrect year — try again! 💜";
      screens.verify.classList.remove("shake");
      void screens.verify.offsetWidth;
      screens.verify.classList.add("shake");
    }
  } else {
    if (val !== "" && !isNaN(val)) {
      enterAfterVerification();
    } else {
      verifyError.textContent = "Please enter any number to continue!";
      screens.verify.classList.remove("shake");
      void screens.verify.offsetWidth;
      screens.verify.classList.add("shake");
    }
  }
}

function enterAfterVerification() {
  if (hasNewYearPassed()) {
    isFinale = true;
    setupStageForRole();
    showScreen("stage", false);
    openCelebrationModal(true);
  } else {
    startCountdown();
  }
}

function syncPreviewLockState() {
  const unlocked = hasNewYearPassed();
  if (unlocked) {
    previewBtn.classList.remove("hidden");
    previewLockNote.textContent = "🎉 New Year has arrived — preview & replay are unlocked!";
  } else {
    previewBtn.classList.add("hidden");
    previewLockNote.textContent = "🔒 Wait until the countdown is done to unlock the celebration preview.";
  }
}

// ===== COUNTDOWN =====
function startCountdown() {
  isFinale = false;
  countdownTitle.textContent =
    selectedRole === "gf"
      ? "Counting Down to 2027 With You, Jeanah 💜"
      : "Family Countdown to 2027 🎆";

  syncPreviewLockState();
  showScreen("countdown", false);
  updateTimer();
  clearInterval(countdownInterval);
  countdownInterval = setInterval(updateTimer, 1000);
}

function updateTimer() {
  const diff = TARGET_DATE - Date.now();

  if (diff <= 0) {
    clearInterval(countdownInterval);
    syncPreviewLockState();
    isFinale = true;
    setupStageForRole();
    showScreen("stage", false);
    if (!autoTriggeredMidnight) {
      autoTriggeredMidnight = true;
      openCelebrationModal(true);
    }
    return;
  }

  const d = Math.floor(diff / (1000 * 60 * 60 * 24));
  const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const m = Math.floor((diff / (1000 * 60)) % 60);
  const s = Math.floor((diff / 1000) % 60);

  document.getElementById("days").textContent = String(d).padStart(2, "0");
  document.getElementById("hours").textContent = String(h).padStart(2, "0");
  document.getElementById("minutes").textContent = String(m).padStart(2, "0");
  document.getElementById("seconds").textContent = String(s).padStart(2, "0");
}

// ===== POP-UP CELEBRATION MODAL =====
function setupStageForRole() {
  modalCard.classList.remove("theme-gf", "theme-family");
  reopenBtn.className = selectedRole === "gf" ? "btn-gf" : "btn-family";

  if (selectedRole === "gf") {
    stageTitle.textContent = "2027 With You, Jeanah 💜";
    modalCard.classList.add("theme-gf");
    msgTitle.textContent = "Happy New Year 2027, My Love! 💜";
    msgBody.textContent =
      "Every single day of 2026 was brighter simply because you were in it. Thank you for being my safe place, my favorite laugh, and the sweetest part of my life. As the fireworks light up the sky tonight, my only wish for 2027 is to keep holding your hand, making more memories with you, and loving you even deeper every day. I am so lucky to have you, Jeanah. Happy New Year, baby—I love you endlessly! 💜✨";
  } else {
    stageTitle.textContent = "Family 2027 Finale 🎆";
    modalCard.classList.add("theme-family");
    msgTitle.textContent = "Happy New Year 2027, Family! 🎆";
    msgBody.textContent =
      "Thank you for all the love, guidance, and support throughout 2026. Wishing everyone good health, peace, success, and endless blessings this 2027. Cheers to more memories together!";
  }
}

async function openCelebrationModal(burst = false) {
  if (!hasNewYearPassed() && !isFinale) return;
  isFinale = true;
  setupStageForRole();
  modal.classList.remove("hidden");
  await ensureAudio();
  if (burst) burstFinaleNow();
}

function closeCelebrationModal() {
  modal.classList.add("hidden");
}

async function burstFinaleNow() {
  await ensureAudio();
  const now = performance.now();
  for (let i = 0; i < 5; i++) {
    burstQueue.push({ at: now + i * 220, big: true, playAudio: true });
  }
}

// ===== CANVAS: STARS + FRAME-SYNCED FIREWORKS =====
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

let w = (canvas.width = window.innerWidth);
let h = (canvas.height = window.innerHeight);

window.addEventListener("resize", () => {
  w = canvas.width = window.innerWidth;
  h = canvas.height = window.innerHeight;
});

const stars = Array.from({ length: 140 }, () => ({
  x: Math.random() * w,
  y: Math.random() * h,
  r: Math.random() * 1.6 + 0.3,
  a: Math.random(),
  da: (Math.random() - 0.5) * 0.015,
}));

const rockets = [];
const particles = [];

const gfPalette = ["#e879f9", "#c084fc", "#f472b6", "#fde047", "#ffffff"];
const famPalette = ["#fde047", "#fbbf24", "#f59e0b", "#38bdf8", "#ffffff"];

function launchRocket(big = false, playAudio = false) {
  const palette = selectedRole === "gf" ? gfPalette : famPalette;
  const color = palette[Math.floor(Math.random() * palette.length)];
  const startX = Math.random() * w * 0.8 + w * 0.1;
  const targetY = Math.random() * (h * 0.36) + h * 0.14;
  const flightFrames = big ? 42 : 48;
  const vy = -(h - targetY) / flightFrames;

  rockets.push({
    x: startX,
    y: h,
    vx: (Math.random() - 0.5) * 1.4,
    vy,
    targetY,
    color,
    big,
    playAudio,
  });

  if (playAudio) {
    playLaunchWhoosh(flightFrames / 60);
  }
}

function explodeRocket(r) {
  const isHeart = selectedRole === "gf" && Math.random() < 0.35;
  if (r.playAudio) {
    playSyncedExplosion(r.big, isHeart);
  }

  const count = r.big ? 85 : 46;
  for (let i = 0; i < count; i++) {
    let vx, vy;
    if (isHeart) {
      const t = (Math.PI * 2 * i) / count;
      const scale = r.big ? 0.32 : 0.22;
      vx = 16 * Math.pow(Math.sin(t), 3) * scale;
      vy =
        -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) *
        scale;
    } else {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
      const speed = Math.random() * (r.big ? 6.2 : 4.2) + 1.1;
      vx = Math.cos(angle) * speed;
      vy = Math.sin(angle) * speed;
    }

    particles.push({
      x: r.x,
      y: r.y,
      vx,
      vy,
      life: 1,
      decay: Math.random() * 0.014 + 0.009,
      color: r.color,
      size: Math.random() * 2.6 + 1.2,
    });
  }
}

function animate(now = performance.now()) {
  ctx.fillStyle = "rgba(4, 4, 12, 0.2)";
  ctx.fillRect(0, 0, w, h);

  stars.forEach((s) => {
    s.a += s.da;
    if (s.a < 0.1 || s.a > 1) s.da *= -1;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${s.a})`;
    ctx.fill();
  });

  // Process queued finale bursts
  while (burstQueue.length && burstQueue[0].at <= now) {
    const item = burstQueue.shift();
    launchRocket(item.big, item.playAudio);
    lastSpawnTime = now;
  }

  // Steady, rhythm-locked cadence (no random double-triggers)
  const interval = isFinale ? 620 : 1850;
  if (now - lastSpawnTime >= interval) {
    lastSpawnTime = now;
    launchRocket(isFinale, isFinale);
  }

  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.x += r.vx;
    r.y += r.vy;

    ctx.beginPath();
    ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = r.color;
    ctx.shadowBlur = 12;
    ctx.shadowColor = r.color;
    ctx.fill();
    ctx.shadowBlur = 0;

    if (r.y <= r.targetY) {
      explodeRocket(r);
      rockets.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.055;
    p.life -= p.decay;

    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }

    ctx.globalAlpha = p.life;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.shadowBlur = 8;
    ctx.shadowColor = p.color;
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
