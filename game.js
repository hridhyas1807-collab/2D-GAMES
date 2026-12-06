/**
 * HOCKEY RUSH – Complete 2D HTML5 Canvas Sports Arcade Game
 *
 * Features:
 * - Top-down 2D hockey rink with authentic ice markings & rounded boards
 * - SVG sprite-based graphics with procedural fallback & smooth animations
 * - Level 1 (Beginner: 2 slow defenders, open ice, no time limit, on-ice guide)
 * - Level 2 (Challenge: 4 fast defenders, 3 moving blockers, 45s countdown timer)
 * - Dual controls: Keyboard (WASD / Arrow Keys) & Mouse (Click & Drag aim/shoot)
 * - Sub-stepped collision physics preventing obstacle tunneling
 * - Synthesized Web Audio API sound effects with global mute toggle
 */

(() => {
  "use strict";

  // =========================================================================
  // Constants & Logical Arena Dimensions
  // =========================================================================

  const CANVAS_W = 1000;
  const CANVAS_H = 560;

  const RINK = {
    left: 28,
    top: 28,
    right: CANVAS_W - 28,
    bottom: CANVAS_H - 28,
    cornerRadius: 88
  };

  const MAX_ATTEMPTS = 5;
  const BEST_SCORE_KEY = "hockey_rush_best_score_v1";

  // =========================================================================
  // DOM References
  // =========================================================================

  const screens = {
    menu: document.getElementById("main-menu"),
    levels: document.getElementById("level-select-screen"),
    instructions: document.getElementById("instructions-screen"),
    game: document.getElementById("game-screen")
  };

  const overlays = {
    pause: document.getElementById("pause-overlay"),
    victory: document.getElementById("victory-overlay"),
    gameover: document.getElementById("gameover-overlay")
  };

  const bgCanvas = document.getElementById("bg-canvas");
  const bgCtx = bgCanvas.getContext("2d");

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    menuBestScore: document.getElementById("menu-best-score"),
    soundMenuBtn: document.getElementById("btn-sound-menu"),
    soundMenuLabel: document.getElementById("sound-menu-label"),
    soundHudBtn: document.getElementById("btn-sound-hud"),

    hudLevel: document.getElementById("hud-level"),
    hudScore: document.getElementById("hud-score"),
    timerChip: document.getElementById("timer-chip"),
    hudTimer: document.getElementById("hud-timer"),
    hudAttempts: document.getElementById("hud-attempts"),
    attemptsPips: document.getElementById("attempts-pips"),
    hudProgressBar: document.getElementById("hud-progress-bar"),
    hudProgressText: document.getElementById("hud-progress-text"),

    victoryTitle: document.getElementById("victory-title"),
    victorySubtitle: document.getElementById("victory-subtitle"),
    victoryScore: document.getElementById("victory-score"),
    victoryBreakdown: document.getElementById("victory-breakdown"),
    btnNextLevel: document.getElementById("btn-next-level"),

    gameoverReason: document.getElementById("gameover-reason"),
    gameoverScore: document.getElementById("gameover-score")
  };

  // =========================================================================
  // Sprite Asset Loader
  // =========================================================================

  const SPRITES = {};
  const SPRITE_PATHS = {
    puck: "assets/puck.svg",
    defenderRed: "assets/defender-red.svg",
    defenderGold: "assets/defender-gold.svg",
    blocker: "assets/blocker.svg",
    goal: "assets/goal.svg"
  };

  function loadSprites() {
    for (const [key, src] of Object.entries(SPRITE_PATHS)) {
      const img = new Image();
      img.ready = false;
      img.onload = () => {
        img.ready = true;
      };
      img.onerror = () => {
        img.ready = false;
      };
      img.src = src;
      SPRITES[key] = img;
    }
  }

  // =========================================================================
  // Web Audio Sound Synthesizer
  // =========================================================================

  class SoundEngine {
    constructor() {
      this.enabled = true;
      this.ctx = null;
      this.lastSlideTime = 0;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggle() {
      this.enabled = !this.enabled;
      if (this.enabled) {
        this.ensureContext();
        this.playClick();
      }
      return this.enabled;
    }

    playTone({ freq = 440, endFreq = null, duration = 0.12, type = "sine", gain = 0.14, delay = 0 }) {
      const ac = this.ensureContext();
      if (!ac) return;

      const now = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const g = ac.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(ac.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playClick() {
      this.playTone({ freq: 620, endFreq: 860, duration: 0.06, type: "triangle", gain: 0.1 });
    }

    playShoot(power = 0.7) {
      const f = 170 + power * 130;
      this.playTone({ freq: f, endFreq: 75, duration: 0.14, type: "triangle", gain: 0.18 });
      this.playTone({ freq: 420 + power * 180, endFreq: 210, duration: 0.09, type: "sine", gain: 0.08 });
    }

    playGlide() {
      const nowMs = performance.now();
      if (nowMs - this.lastSlideTime < 150) return;
      this.lastSlideTime = nowMs;
      this.playTone({ freq: 240, endFreq: 190, duration: 0.05, type: "sine", gain: 0.03 });
    }

    playWallBounce() {
      this.playTone({ freq: 145, endFreq: 68, duration: 0.09, type: "sine", gain: 0.13 });
    }

    playPostClang() {
      this.playTone({ freq: 980, endFreq: 720, duration: 0.22, type: "triangle", gain: 0.15 });
    }

    playCollision() {
      this.playTone({ freq: 135, endFreq: 48, duration: 0.22, type: "sawtooth", gain: 0.18 });
      this.playTone({ freq: 210, endFreq: 95, duration: 0.16, type: "square", gain: 0.09 });
    }

    playCheckpoint() {
      this.playTone({ freq: 523.25, endFreq: 659.25, duration: 0.12, type: "triangle", gain: 0.1 });
    }

    playGoalVictory() {
      // Arena goal horn + celebratory fanfare chord
      this.playTone({ freq: 146.83, endFreq: 144, duration: 0.55, type: "sawtooth", gain: 0.12 });
      this.playTone({ freq: 220.0, endFreq: 218, duration: 0.55, type: "sawtooth", gain: 0.09 });

      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this.playTone({
          freq: n,
          duration: 0.24,
          type: "triangle",
          gain: 0.14,
          delay: 0.18 + idx * 0.09
        });
      });
    }

    playGameOver() {
      this.playTone({ freq: 196, endFreq: 140, duration: 0.35, type: "sawtooth", gain: 0.14 });
      this.playTone({ freq: 146.83, endFreq: 98, duration: 0.45, type: "sawtooth", gain: 0.14, delay: 0.28 });
    }
  }

  const sound = new SoundEngine();

  // =========================================================================
  // Level Definitions
  // =========================================================================

  const LEVELS = {
    1: {
      id: 1,
      name: "BEGINNER",
      hudTitle: "LVL 1 • BEGINNER",
      timeLimit: null, // No time limit in Level 1
      goalBaseScore: 1000,
      goal: {
        x: 888,
        y: 212,
        w: 66,
        h: 136,
        postRadius: 7
      },
      puckStart: { x: 118, y: 280 },
      defenders: [
        {
          sprite: "defenderRed",
          radius: 24,
          baseX: 410,
          baseY: 280,
          ampX: 0,
          ampY: 140,
          freqX: 0,
          freqY: 1.05,
          phase: 0
        },
        {
          sprite: "defenderGold",
          radius: 24,
          baseX: 680,
          baseY: 280,
          ampX: 16,
          ampY: 145,
          freqX: 0.7,
          freqY: 1.15,
          phase: Math.PI
        }
      ],
      blockers: []
    },
    2: {
      id: 2,
      name: "CHALLENGE",
      hudTitle: "LVL 2 • CHALLENGE",
      timeLimit: 45, // 45-second countdown
      goalBaseScore: 1500,
      goal: {
        x: 894,
        y: 222,
        w: 62,
        h: 116, // Slightly narrower goal in Challenge mode
        postRadius: 7
      },
      puckStart: { x: 110, y: 280 },
      defenders: [
        {
          sprite: "defenderRed",
          radius: 23,
          baseX: 300,
          baseY: 280,
          ampX: 18,
          ampY: 165,
          freqX: 1.4,
          freqY: 2.15,
          phase: 0.3
        },
        {
          sprite: "defenderGold",
          radius: 23,
          baseX: 495,
          baseY: 280,
          ampX: 38,
          ampY: 160,
          freqX: 1.85,
          freqY: 2.55,
          phase: 1.8
        },
        {
          sprite: "defenderRed",
          radius: 23,
          baseX: 665,
          baseY: 280,
          ampX: 25,
          ampY: 170,
          freqX: 1.5,
          freqY: 2.4,
          phase: 3.4
        },
        {
          sprite: "defenderGold",
          radius: 24,
          baseX: 810,
          baseY: 280,
          ampX: 14,
          ampY: 120,
          freqX: 2.2,
          freqY: 2.85,
          phase: 4.9
        }
      ],
      blockers: [
        {
          w: 36,
          h: 82,
          baseX: 400,
          baseY: 215,
          ampX: 0,
          ampY: 125,
          freqX: 0,
          freqY: 1.85,
          phase: 0
        },
        {
          w: 36,
          h: 82,
          baseX: 580,
          baseY: 345,
          ampX: 0,
          ampY: 125,
          freqX: 0,
          freqY: 2.05,
          phase: Math.PI
        },
        {
          w: 34,
          h: 74,
          baseX: 740,
          baseY: 280,
          ampX: 22,
          ampY: 145,
          freqX: 1.2,
          freqY: 2.2,
          phase: 1.2
        }
      ]
    }
  };

  // =========================================================================
  // Game State
  // =========================================================================

  const state = {
    activeScreen: "menu",
    status: "idle", // idle | playing | paused | goal_celebration | victory | gameover
    levelId: 1,
    score: 0,
    carryScore: 0,
    bestScore: loadBestScore(),
    attempts: 1,
    timeLeft: null,
    elapsed: 0,
    celebrateTimer: 0,
    screenShake: 0,
    goalLightFlash: 0,
    tutorialAlpha: 1,
    hasMovedOnce: false,

    checkpoints: {
      defBlue: false,
      centerRed: false,
      offBlue: false
    },

    puck: {
      x: 118,
      y: 280,
      vx: 0,
      vy: 0,
      radius: 17,
      angle: 0,
      hitCooldown: 0,
      trail: []
    },

    defenders: [],
    blockers: [],
    particles: [],
    floatingTexts: [],
    confetti: []
  };

  // Input tracking
  const keys = new Set();
  const drag = {
    active: false,
    startX: 0,
    startY: 0,
    currX: 0,
    currY: 0
  };

  // =========================================================================
  // Utility Helpers
  // =========================================================================

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function hypot(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy);
  }

  function loadBestScore() {
    try {
      const saved = parseInt(localStorage.getItem(BEST_SCORE_KEY) || "0", 10);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(score) {
    if (score <= state.bestScore) return;
    state.bestScore = score;
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(score));
    } catch {
      // Ignore storage errors in restricted contexts
    }
    ui.menuBestScore.textContent = String(state.bestScore);
  }

  // =========================================================================
  // Screen & UI Navigation
  // =========================================================================

  function showScreen(name) {
    state.activeScreen = name;
    Object.entries(screens).forEach(([key, el]) => {
      el.classList.toggle("active", key === name);
    });
    if (name !== "game") {
      hideAllOverlays();
      state.status = "idle";
    }
  }

  function hideAllOverlays() {
    overlays.pause.classList.add("hidden");
    overlays.victory.classList.add("hidden");
    overlays.gameover.classList.add("hidden");
  }

  function updateSoundButtons() {
    const on = sound.enabled;
    ui.soundMenuBtn.setAttribute("aria-pressed", String(on));
    ui.soundMenuLabel.textContent = on ? "ON" : "OFF";
    ui.soundHudBtn.setAttribute("aria-pressed", String(on));
    ui.soundHudBtn.textContent = on ? "🔊" : "🔇";
  }

  // =========================================================================
  // Level Setup & Reset
  // =========================================================================

  function startLevel(levelId, preserveCarryScore = false) {
    const cfg = LEVELS[levelId];
    if (!cfg) return;

    state.levelId = levelId;
    if (!preserveCarryScore) {
      state.carryScore = 0;
    }
    state.score = state.carryScore;
    state.attempts = 1;
    state.timeLeft = cfg.timeLimit;
    state.elapsed = 0;
    state.celebrateTimer = 0;
    state.screenShake = 0;
    state.goalLightFlash = 0;
    state.tutorialAlpha = levelId === 1 ? 1 : 0;
    state.hasMovedOnce = false;

    state.checkpoints = {
      defBlue: false,
      centerRed: false,
      offBlue: false
    };

    state.puck.x = cfg.puckStart.x;
    state.puck.y = cfg.puckStart.y;
    state.puck.vx = 0;
    state.puck.vy = 0;
    state.puck.angle = 0;
    state.puck.hitCooldown = 0;
    state.puck.trail = [];

    state.defenders = cfg.defenders.map((d) => ({
      ...d,
      x: d.baseX,
      y: d.baseY,
      prevX: d.baseX,
      prevY: d.baseY,
      vx: 0,
      vy: 0,
      facing: Math.PI,
      hitFlash: 0
    }));

    state.blockers = cfg.blockers.map((b) => ({
      ...b,
      x: b.baseX,
      y: b.baseY,
      prevX: b.baseX,
      prevY: b.baseY,
      vx: 0,
      vy: 0,
      hitFlash: 0
    }));

    state.particles = [];
    state.floatingTexts = [];
    state.confetti = [];
    drag.active = false;
    keys.clear();

    hideAllOverlays();
    showScreen("game");
    state.status = "playing";
    updateHUD();
  }

  function restartCurrentLevel() {
    // Restart resets current level cleanly (preserving carryScore only if Level 2 was reached from Level 1?
    // To guarantee clean deterministic restart behavior, reset current level score back to carryScore.)
    startLevel(state.levelId, state.levelId > 1 && state.carryScore > 0);
  }

  function pauseGame() {
    if (state.status !== "playing") return;
    state.status = "paused";
    drag.active = false;
    keys.clear();
    overlays.pause.classList.remove("hidden");
  }

  function resumeGame() {
    if (state.status !== "paused") return;
    overlays.pause.classList.add("hidden");
    state.status = "playing";
  }

  function togglePause() {
    if (state.status === "playing") pauseGame();
    else if (state.status === "paused") resumeGame();
  }

  // =========================================================================
  // HUD Updates
  // =========================================================================

  function updateHUD() {
    const cfg = LEVELS[state.levelId];
    ui.hudLevel.textContent = cfg.hudTitle;
    ui.hudScore.textContent = String(state.score);

    // Timer
    if (cfg.timeLimit === null) {
      ui.hudTimer.textContent = "NO LIMIT";
      ui.timerChip.classList.remove("warning");
    } else {
      const t = Math.max(0, state.timeLeft);
      ui.hudTimer.textContent = `${t.toFixed(1)}s`;
      ui.timerChip.classList.toggle("warning", t <= 10);
    }

    // Attempts (1..5 shown; exceeding 5 triggers Game Over)
    const shownAttempt = Math.min(state.attempts, MAX_ATTEMPTS);
    ui.hudAttempts.textContent = `${shownAttempt} / ${MAX_ATTEMPTS}`;

    const usedCount = state.attempts - 1;
    ui.attemptsPips.innerHTML = "";
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const pip = document.createElement("span");
      pip.className = i < usedCount ? "pip used" : "pip";
      ui.attemptsPips.appendChild(pip);
    }

    // Goal Progress Indicator
    const startX = cfg.puckStart.x;
    const goalX = cfg.goal.x;
    const pct = Math.round(clamp((state.puck.x - startX) / (goalX - startX), 0, 1) * 100);
    ui.hudProgressBar.style.width = `${pct}%`;
    ui.hudProgressText.textContent = `${pct}%`;
  }

  // =========================================================================
  // Particles, Floating Score Popups & Confetti
  // =========================================================================

  function spawnIceSpray(x, y, vx, vy, count = 5, color = "rgba(224, 242, 254, 0.9)") {
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      const spd = 40 + Math.random() * 110;
      const baseAngle = Math.atan2(-vy, -vx) + spread;
      state.particles.push({
        x,
        y,
        vx: Math.cos(baseAngle) * spd,
        vy: Math.sin(baseAngle) * spd,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        radius: 1.8 + Math.random() * 2.5,
        color
      });
    }
  }

  function spawnImpactRing(x, y, color = "#ef4444") {
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.2;
      const spd = 90 + Math.random() * 130;
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.35 + Math.random() * 0.2,
        maxLife: 0.55,
        radius: 2.5 + Math.random() * 2.5,
        color
      });
    }
  }

  function spawnFloatingText(x, y, text, color = "#facc15") {
    state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.0,
      maxLife: 1.0
    });
  }

  function spawnGoalConfetti() {
    const colors = ["#38bdf8", "#ef4444", "#facc15", "#22c55e", "#ffffff"];
    for (let i = 0; i < 85; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 320;
      state.confetti.push({
        x: LEVELS[state.levelId].goal.x + 15,
        y: LEVELS[state.levelId].goal.y + LEVELS[state.levelId].goal.h / 2,
        vx: Math.cos(angle) * spd - 90,
        vy: Math.sin(angle) * spd,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
        life: 1.4 + Math.random() * 0.8,
        color: colors[i % colors.length]
      });
    }
  }

  // =========================================================================
  // Physics & Collision Detection
  // =========================================================================

  function updateObstacles(dt) {
    const t = state.elapsed;

    for (const d of state.defenders) {
      d.prevX = d.x;
      d.prevY = d.y;
      d.x = d.baseX + Math.sin(t * d.freqX + d.phase) * d.ampX;
      d.y = d.baseY + Math.sin(t * d.freqY + d.phase) * d.ampY;
      d.vx = (d.x - d.prevX) / Math.max(dt, 0.001);
      d.vy = (d.y - d.prevY) / Math.max(dt, 0.001);

      if (Math.abs(d.vx) + Math.abs(d.vy) > 4) {
        d.facing = Math.atan2(d.vy, d.vx);
      }
      if (d.hitFlash > 0) d.hitFlash = Math.max(0, d.hitFlash - dt);
    }

    for (const b of state.blockers) {
      b.prevX = b.x;
      b.prevY = b.y;
      b.x = b.baseX + Math.sin(t * b.freqX + b.phase) * b.ampX;
      b.y = b.baseY + Math.sin(t * b.freqY + b.phase) * b.ampY;
      b.vx = (b.x - b.prevX) / Math.max(dt, 0.001);
      b.vy = (b.y - b.prevY) / Math.max(dt, 0.001);
      if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    }
  }

  function resolveRinkBoundaryCollision(puck) {
    const { left, top, right, bottom, cornerRadius } = RINK;
    const r = puck.radius;
    const innerLeft = left + cornerRadius;
    const innerRight = right - cornerRadius;
    const innerTop = top + cornerRadius;
    const innerBottom = bottom - cornerRadius;
    const restitution = 0.78;
    let bounced = false;

    // Check rounded corner quadrants first
    let cornerX = null;
    let cornerY = null;
    if (puck.x < innerLeft && puck.y < innerTop) {
      cornerX = innerLeft;
      cornerY = innerTop;
    } else if (puck.x > innerRight && puck.y < innerTop) {
      cornerX = innerRight;
      cornerY = innerTop;
    } else if (puck.x < innerLeft && puck.y > innerBottom) {
      cornerX = innerLeft;
      cornerY = innerBottom;
    } else if (puck.x > innerRight && puck.y > innerBottom) {
      cornerX = innerRight;
      cornerY = innerBottom;
    }

    if (cornerX !== null) {
      const dx = puck.x - cornerX;
      const dy = puck.y - cornerY;
      const dist = hypot(dx, dy);
      const maxDist = cornerRadius - r;
      if (dist > maxDist && dist > 0.0001) {
        const nx = dx / dist;
        const ny = dy / dist;
        puck.x = cornerX + nx * maxDist;
        puck.y = cornerY + ny * maxDist;
        const vn = puck.vx * nx + puck.vy * ny;
        if (vn > 0) {
          puck.vx -= (1 + restitution) * vn * nx;
          puck.vy -= (1 + restitution) * vn * ny;
          bounced = true;
        }
      }
    } else {
      // Straight boards
      if (puck.x - r < left) {
        puck.x = left + r;
        if (puck.vx < 0) {
          puck.vx = -puck.vx * restitution;
          bounced = true;
        }
      } else if (puck.x + r > right) {
        puck.x = right - r;
        if (puck.vx > 0) {
          puck.vx = -puck.vx * restitution;
          bounced = true;
        }
      }

      if (puck.y - r < top) {
        puck.y = top + r;
        if (puck.vy < 0) {
          puck.vy = -puck.vy * restitution;
          bounced = true;
        }
      } else if (puck.y + r > bottom) {
        puck.y = bottom - r;
        if (puck.vy > 0) {
          puck.vy = -puck.vy * restitution;
          bounced = true;
        }
      }
    }

    if (bounced && hypot(puck.vx, puck.vy) > 45) {
      sound.playWallBounce();
    }
  }

  function resolveGoalPhysics(puck, prevX) {
    const goal = LEVELS[state.levelId].goal;
    const r = puck.radius;

    // 1. Front goalposts (circle collision -> crisp metallic clang)
    const posts = [
      { x: goal.x, y: goal.y },
      { x: goal.x, y: goal.y + goal.h }
    ];
    for (const post of posts) {
      const dx = puck.x - post.x;
      const dy = puck.y - post.y;
      const dist = hypot(dx, dy);
      const minDist = r + goal.postRadius;
      if (dist < minDist && dist > 0.0001) {
        const nx = dx / dist;
        const ny = dy / dist;
        puck.x = post.x + nx * (minDist + 0.5);
        puck.y = post.y + ny * (minDist + 0.5);
        const vn = puck.vx * nx + puck.vy * ny;
        if (vn < 0) {
          puck.vx -= 1.82 * vn * nx;
          puck.vy -= 1.82 * vn * ny;
          sound.playPostClang();
          spawnImpactRing(post.x, post.y, "#facc15");
        }
      }
    }

    // 2. Check scoring BEFORE exterior back/side net barriers block the interior
    const insideMouthY = puck.y > goal.y + goal.postRadius && puck.y < goal.y + goal.h - goal.postRadius;
    const enteredFromFront = prevX <= goal.x + 16 && puck.x >= goal.x + 10;

    if (insideMouthY && (enteredFromFront || (puck.x >= goal.x + 12 && puck.x <= goal.x + goal.w && puck.vx > 0 && prevX < goal.x + goal.w))) {
      // Confirm puck didn't sneak in from behind the back net
      if (prevX <= goal.x + 22) {
        triggerGoalScored();
        return true;
      }
    }

    // 3. Solid exterior of net (prevent entering from top, bottom, or behind the goal)
    const netRect = {
      left: goal.x + 4,
      right: goal.x + goal.w,
      top: goal.y - 3,
      bottom: goal.y + goal.h + 3
    };

    const closestX = clamp(puck.x, netRect.left, netRect.right);
    const closestY = clamp(puck.y, netRect.top, netRect.bottom);
    const dx = puck.x - closestX;
    const dy = puck.y - closestY;
    const dist = hypot(dx, dy);

    if (dist < r) {
      // Only block exterior if puck isn't legitimately entering the front mouth
      const hittingFrontMouth = puck.x < goal.x + 6 && insideMouthY;
      if (!hittingFrontMouth) {
        if (dist > 0.0001) {
          const nx = dx / dist;
          const ny = dy / dist;
          puck.x = closestX + nx * (r + 0.5);
          puck.y = closestY + ny * (r + 0.5);
          const vn = puck.vx * nx + puck.vy * ny;
          if (vn < 0) {
            puck.vx -= 1.55 * vn * nx;
            puck.vy -= 1.55 * vn * ny;
            sound.playWallBounce();
          }
        } else {
          // Deep overlap from behind -> push right/outside
          puck.x = netRect.right + r + 1;
          puck.vx = Math.abs(puck.vx) * 0.5;
        }
      }
    }

    return false;
  }

  function handleObstacleHit(nx, ny, obstacleVx, obstacleVy, impactX, impactY) {
    const puck = state.puck;

    // Bounce puck away with reduced momentum so it never passes through
    const relVx = puck.vx - obstacleVx;
    const relVy = puck.vy - obstacleVy;
    const relVn = relVx * nx + relVy * ny;

    if (relVn < 0) {
      // Dampened rebound
      puck.vx = (puck.vx - 1.45 * relVn * nx) * 0.6;
      puck.vy = (puck.vy - 1.45 * relVn * ny) * 0.6;
    } else {
      puck.vx *= 0.55;
      puck.vy *= 0.55;
    }

    // Ensure clean knockback separation velocity away from obstacle
    const outSpeed = puck.vx * nx + puck.vy * ny;
    if (outSpeed < 165) {
      puck.vx += nx * (165 - outSpeed);
      puck.vy += ny * (165 - outSpeed);
    }

    // Only penalize once per recovery window so one brush doesn't drain multiple attempts
    if (puck.hitCooldown <= 0) {
      puck.hitCooldown = 0.7;
      state.attempts += 1;
      state.screenShake = 7;
      state.score = Math.max(state.carryScore, state.score - 50);

      sound.playCollision();
      spawnImpactRing(impactX, impactY, "#ef4444");
      spawnFloatingText(puck.x, puck.y - 24, "INTERCEPTED!", "#fca5a5");

      if (state.attempts > MAX_ATTEMPTS) {
        updateHUD();
        triggerGameOver("You exceeded the 5 allowed attempts!");
        return true;
      }
      updateHUD();
    }
    return false;
  }

  function resolveDefenderCollisions() {
    const puck = state.puck;

    for (const d of state.defenders) {
      const dx = puck.x - d.x;
      const dy = puck.y - d.y;
      const dist = hypot(dx, dy);
      const minDist = puck.radius + d.radius;

      if (dist < minDist) {
        const nx = dist > 0.0001 ? dx / dist : -1;
        const ny = dist > 0.0001 ? dy / dist : 0;

        // Hard separation so puck can never pass through
        puck.x = d.x + nx * (minDist + 1.5);
        puck.y = d.y + ny * (minDist + 1.5);
        d.hitFlash = 0.35;

        const ended = handleObstacleHit(nx, ny, d.vx, d.vy, d.x + nx * d.radius, d.y + ny * d.radius);
        if (ended) return true;
      }
    }
    return false;
  }

  function resolveBlockerCollisions() {
    const puck = state.puck;

    for (const b of state.blockers) {
      const halfW = b.w / 2;
      const halfH = b.h / 2;
      const left = b.x - halfW;
      const right = b.x + halfW;
      const top = b.y - halfH;
      const bottom = b.y + halfH;

      const closestX = clamp(puck.x, left, right);
      const closestY = clamp(puck.y, top, bottom);
      const dx = puck.x - closestX;
      const dy = puck.y - closestY;
      const dist = hypot(dx, dy);

      if (dist < puck.radius) {
        let nx = 0;
        let ny = 0;

        if (dist > 0.0001) {
          nx = dx / dist;
          ny = dy / dist;
          puck.x = closestX + nx * (puck.radius + 1.5);
          puck.y = closestY + ny * (puck.radius + 1.5);
        } else {
          // Center inside rect -> push out via nearest edge
          const penLeft = Math.abs(puck.x - left);
          const penRight = Math.abs(right - puck.x);
          const penTop = Math.abs(puck.y - top);
          const penBottom = Math.abs(bottom - puck.y);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);

          if (minPen === penLeft) {
            nx = -1;
            puck.x = left - puck.radius - 1.5;
          } else if (minPen === penRight) {
            nx = 1;
            puck.x = right + puck.radius + 1.5;
          } else if (minPen === penTop) {
            ny = -1;
            puck.y = top - puck.radius - 1.5;
          } else {
            ny = 1;
            puck.y = bottom + puck.radius + 1.5;
          }
        }

        b.hitFlash = 0.35;
        const ended = handleObstacleHit(nx, ny, b.vx, b.vy, closestX, closestY);
        if (ended) return true;
      }
    }
    return false;
  }

  // =========================================================================
  // Win / Lose State Transitions
  // =========================================================================

  function triggerGoalScored() {
    if (state.status !== "playing") return;

    state.status = "goal_celebration";
    state.celebrateTimer = 0.95;
    state.goalLightFlash = 1.2;
    drag.active = false;

    const cfg = LEVELS[state.levelId];
    // Tuck puck neatly into the net
    state.puck.vx *= 0.25;
    state.puck.vy *= 0.25;
    state.puck.x = clamp(state.puck.x, cfg.goal.x + 22, cfg.goal.x + cfg.goal.w - 18);

    sound.playGoalVictory();
    spawnGoalConfetti();
  }

  function finalizeVictoryScreen() {
    state.status = "victory";
    const cfg = LEVELS[state.levelId];

    const goalBonus = cfg.goalBaseScore;
    const cleanAttemptsLeft = Math.max(0, MAX_ATTEMPTS - (state.attempts - 1));
    const cleanBonus = cleanAttemptsLeft * 120;
    const timeBonus = cfg.timeLimit !== null ? Math.round(Math.max(0, state.timeLeft) * 25) : 0;

    state.score += goalBonus + cleanBonus + timeBonus;
    state.carryScore = state.score;
    saveBestScore(state.score);
    updateHUD();

    const isFinalLevel = state.levelId >= 2;
    ui.victoryTitle.textContent = isFinalLevel
      ? "CHAMPION! HOCKEY RUSH CLEARED!"
      : "GOAL! LEVEL 1 CLEARED!";
    ui.victorySubtitle.textContent = isFinalLevel
      ? "Unstoppable breakaway! You conquered the Challenge arena."
      : "Crisp top-shelf finish! Ready for faster defenders & blockers?";

    ui.victoryScore.textContent = String(state.score);

    const rows = [
      { label: "Goal Scored", val: `+${goalBonus}` },
      { label: `Attempts Remaining (${cleanAttemptsLeft})`, val: `+${cleanBonus}` }
    ];
    if (timeBonus > 0) {
      rows.push({ label: `Time Bonus (${Math.max(0, state.timeLeft).toFixed(1)}s)`, val: `+${timeBonus}` });
    }

    ui.victoryBreakdown.innerHTML = rows
      .map((r) => `<div class="breakdown-item"><span>${r.label}</span><strong>${r.val}</strong></div>`)
      .join("");

    if (isFinalLevel) {
      ui.btnNextLevel.textContent = "Play Again from Level 1 →";
    } else {
      ui.btnNextLevel.textContent = "Next Level →";
    }

    overlays.victory.classList.remove("hidden");
  }

  function triggerGameOver(reason) {
    if (state.status === "gameover" || state.status === "victory") return;
    state.status = "gameover";
    drag.active = false;
    keys.clear();

    saveBestScore(state.score);
    sound.playGameOver();

    ui.gameoverReason.textContent = reason;
    ui.gameoverScore.textContent = String(state.score);
    overlays.gameover.classList.remove("hidden");
  }

  // =========================================================================
  // Main Simulation Step
  // =========================================================================

  function updateGame(dt) {
    // Always tick particles, floating text & confetti smoothly
    updateEffects(dt);

    if (state.screenShake > 0) {
      state.screenShake = Math.max(0, state.screenShake - dt * 28);
    }

    if (state.status === "goal_celebration") {
      state.goalLightFlash = Math.max(0, state.goalLightFlash - dt);
      state.puck.vx *= Math.exp(-5 * dt);
      state.puck.vy *= Math.exp(-5 * dt);
      state.puck.x += state.puck.vx * dt;
      state.puck.y += state.puck.vy * dt;

      state.celebrateTimer -= dt;
      if (state.celebrateTimer <= 0) {
        finalizeVictoryScreen();
      }
      return;
    }

    if (state.status !== "playing") return;

    state.elapsed += dt;

    // Level 2 countdown timer
    const cfg = LEVELS[state.levelId];
    if (cfg.timeLimit !== null) {
      state.timeLeft -= dt;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        updateHUD();
        triggerGameOver("Time expired before you reached the goal!");
        return;
      }
    }

    // Update defenders & blockers
    updateObstacles(dt);

    const puck = state.puck;
    if (puck.hitCooldown > 0) {
      puck.hitCooldown = Math.max(0, puck.hitCooldown - dt);
    }

    // Keyboard thrust (Arrow keys or WASD)
    let ax = 0;
    let ay = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) ax -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD")) ax += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW")) ay -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS")) ay += 1;

    if (ax !== 0 || ay !== 0) {
      const len = hypot(ax, ay);
      ax /= len;
      ay /= len;

      // Extra carving grip when reversing direction on ice
      const dot = puck.vx * ax + puck.vy * ay;
      const accel = dot < 0 ? 1280 : 940;
      puck.vx += ax * accel * dt;
      puck.vy += ay * accel * dt;

      state.hasMovedOnce = true;
      sound.playGlide();

      if (Math.random() < 0.45) {
        spawnIceSpray(puck.x, puck.y, puck.vx || ax * 80, puck.vy || ay * 80, 1);
      }
    }

    if (state.hasMovedOnce && state.tutorialAlpha > 0) {
      state.tutorialAlpha = Math.max(0, state.tutorialAlpha - dt * 0.65);
    }

    // Clamp max puck speed & apply smooth ice friction
    const speed = hypot(puck.vx, puck.vy);
    const maxSpeed = 680;
    if (speed > maxSpeed) {
      puck.vx = (puck.vx / speed) * maxSpeed;
      puck.vy = (puck.vy / speed) * maxSpeed;
    }

    const friction = ax !== 0 || ay !== 0 ? Math.exp(-1.15 * dt) : Math.exp(-1.85 * dt);
    puck.vx *= friction;
    puck.vy *= friction;

    if (hypot(puck.vx, puck.vy) < 4 && ax === 0 && ay === 0) {
      puck.vx = 0;
      puck.vy = 0;
    }

    // Sub-stepped integration to prevent any obstacle tunneling
    const currSpeed = hypot(puck.vx, puck.vy);
    const subSteps = Math.max(1, Math.min(12, Math.ceil((currSpeed * dt) / 5)));
    const subDt = dt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      const prevX = puck.x;
      puck.x += puck.vx * subDt;
      puck.y += puck.vy * subDt;

      resolveRinkBoundaryCollision(puck);

      if (resolveGoalPhysics(puck, prevX)) {
        updateHUD();
        return;
      }

      if (resolveDefenderCollisions()) return;
      if (resolveBlockerCollisions()) return;
    }

    // Spin puck subtly & update frost trail
    puck.angle += (puck.vx * 0.008 + puck.vy * 0.005) * dt;
    if (currSpeed > 75) {
      puck.trail.push({ x: puck.x, y: puck.y, alpha: 0.45 });
      if (puck.trail.length > 14) puck.trail.shift();
    } else if (puck.trail.length > 0) {
      puck.trail.shift();
    }
    for (const tr of puck.trail) {
      tr.alpha *= 0.9;
    }

    // Zone checkpoint score bonuses
    if (!state.checkpoints.defBlue && puck.x > 345) {
      state.checkpoints.defBlue = true;
      state.score += 100;
      sound.playCheckpoint();
      spawnFloatingText(345, puck.y - 24, "+100 ZONE", "#38bdf8");
    }
    if (!state.checkpoints.centerRed && puck.x > 500) {
      state.checkpoints.centerRed = true;
      state.score += 150;
      sound.playCheckpoint();
      spawnFloatingText(500, puck.y - 24, "+150 RED LINE", "#facc15");
    }
    if (!state.checkpoints.offBlue && puck.x > 655) {
      state.checkpoints.offBlue = true;
      state.score += 200;
      sound.playCheckpoint();
      spawnFloatingText(655, puck.y - 24, "+200 BREAKAWAY!", "#4ade80");
    }

    updateHUD();
  }

  function updateEffects(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.y -= 36 * dt;
      ft.life -= dt;
      if (ft.life <= 0) state.floatingTexts.splice(i, 1);
    }

    for (let i = state.confetti.length - 1; i >= 0; i--) {
      const c = state.confetti[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.97;
      c.vy *= 0.97;
      c.rot += c.vRot * dt;
      c.life -= dt;
      if (c.life <= 0) state.confetti.splice(i, 1);
    }
  }

  // =========================================================================
  // Rendering – Top-Down Hockey Rink, Sprites, Aim Vector & FX
  // =========================================================================

  function roundedRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function drawRink() {
    const { left, top, right, bottom, cornerRadius } = RINK;
    const w = right - left;
    const h = bottom - top;
    const midY = (top + bottom) / 2;

    // Outer stadium apron
    ctx.fillStyle = "#0b1930";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle stadium dasher shadow
    ctx.save();
    roundedRectPath(ctx, left - 6, top - 6, w + 12, h + 12, cornerRadius + 6);
    ctx.fillStyle = "#1e3a5f";
    ctx.fill();

    // Clip to ice sheet
    roundedRectPath(ctx, left, top, w, h, cornerRadius);
    ctx.clip();

    // Blue and white glossy ice surface
    const iceGrad = ctx.createLinearGradient(0, top, 0, bottom);
    iceGrad.addColorStop(0, "#dff2fe");
    iceGrad.addColorStop(0.5, "#f5fbff");
    iceGrad.addColorStop(1, "#d8effe");
    ctx.fillStyle = iceGrad;
    ctx.fillRect(left, top, w, h);

    // Subtle skate-scuff / Zamboni lane sheen
    ctx.fillStyle = "rgba(186, 230, 253, 0.25)";
    for (let y = top + 35; y < bottom; y += 64) {
      ctx.fillRect(left, y, w, 24);
    }

    // Goal lines (red)
    ctx.strokeStyle = "rgba(220, 38, 38, 0.78)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(118, top);
    ctx.lineTo(118, bottom);
    ctx.moveTo(888, top);
    ctx.lineTo(888, bottom);
    ctx.stroke();

    // Blue zone lines
    ctx.fillStyle = "rgba(2, 132, 199, 0.78)";
    ctx.fillRect(340, top, 9, h);
    ctx.fillRect(651, top, 9, h);

    // Center red line (dashed hockey style)
    ctx.fillStyle = "rgba(220, 38, 38, 0.84)";
    ctx.fillRect(496, top, 8, h);
    ctx.fillStyle = "#f5fbff";
    for (let y = top + 14; y < bottom; y += 28) {
      ctx.fillRect(498, y, 4, 12);
    }

    // Center ice faceoff circle & crest
    ctx.beginPath();
    ctx.arc(500, midY, 68, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(2, 132, 199, 0.78)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(500, midY, 8, 0, Math.PI * 2);
    ctx.fillStyle = "#0284c7";
    ctx.fill();

    // 4 zone faceoff circles & dots
    const circles = [
      { x: 220, y: 155 },
      { x: 220, y: 405 },
      { x: 780, y: 155 },
      { x: 780, y: 405 }
    ];
    for (const c of circles) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 44, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = "rgba(220, 38, 38, 0.52)";
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(c.x, c.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(220, 38, 38, 0.75)";
      ctx.fill();
    }

    // Blue goalie crease at the right goal
    const goal = LEVELS[state.levelId].goal;
    ctx.beginPath();
    ctx.arc(goal.x, goal.y + goal.h / 2, goal.h * 0.56, Math.PI * 0.5, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = "rgba(56, 189, 248, 0.36)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(220, 38, 38, 0.75)";
    ctx.stroke();

    // Left start crease highlight
    ctx.beginPath();
    ctx.arc(118, midY, 48, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.closePath();
    ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
    ctx.fill();

    // Specular overhead arena light reflection
    const glare = ctx.createRadialGradient(500, 140, 40, 500, 280, 480);
    glare.addColorStop(0, "rgba(255, 255, 255, 0.28)");
    glare.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glare;
    ctx.fillRect(left, top, w, h);

    ctx.restore();

    // Rink boards border (crisp yellow kickplate + navy cap rail)
    roundedRectPath(ctx, left, top, w, h, cornerRadius);
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#facc15";
    ctx.stroke();

    roundedRectPath(ctx, left - 4, top - 4, w + 8, h + 8, cornerRadius + 4);
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#0f172a";
    ctx.stroke();
  }

  function drawGoal() {
    const g = LEVELS[state.levelId].goal;
    const sprite = SPRITES.goal;

    // Goal light flash behind net when scored
    if (state.goalLightFlash > 0) {
      const pulse = 0.45 + 0.45 * Math.sin(performance.now() * 0.03);
      ctx.save();
      ctx.beginPath();
      ctx.arc(g.x + g.w + 10, g.y + g.h / 2, 42, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.fill();
      ctx.restore();
    }

    if (sprite && sprite.ready) {
      ctx.drawImage(sprite, g.x - 6, g.y - 8, g.w + 14, g.h + 16);
    } else {
      ctx.save();
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y);
      ctx.lineTo(g.x + g.w, g.y + 12);
      ctx.lineTo(g.x + g.w, g.y + g.h - 12);
      ctx.lineTo(g.x, g.y + g.h);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBlockers() {
    const sprite = SPRITES.blocker;
    for (const b of state.blockers) {
      ctx.save();
      ctx.translate(b.x, b.y);

      if (b.hitFlash > 0) {
        ctx.shadowColor = "#ef4444";
        ctx.shadowBlur = 18;
      }

      if (sprite && sprite.ready) {
        ctx.drawImage(sprite, -b.w / 2 - 4, -b.h / 2 - 4, b.w + 8, b.h + 8);
      } else {
        ctx.fillStyle = "#1e293b";
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 3;
        ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      }
      ctx.restore();
    }
  }

  function drawDefenders() {
    for (let i = 0; i < state.defenders.length; i++) {
      const d = state.defenders[i];
      const sprite = SPRITES[d.sprite];
      // Subtle animated skating tilt & stick sweep
      const sway = Math.sin(state.elapsed * 7 + i * 1.5) * 0.08;

      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.facing + sway);

      if (d.hitFlash > 0) {
        ctx.shadowColor = "#ef4444";
        ctx.shadowBlur = 20;
      }

      if (sprite && sprite.ready) {
        const size = d.radius * 2.75;
        ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, d.radius, 0, Math.PI * 2);
        ctx.fillStyle = d.sprite === "defenderRed" ? "#dc2626" : "#1d4ed8";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawPuck() {
    const p = state.puck;

    // Frost motion trail
    for (let i = 0; i < p.trail.length; i++) {
      const tr = p.trail[i];
      const ratio = (i + 1) / p.trail.length;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, p.radius * 0.65 * ratio, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(56, 189, 248, ${tr.alpha * 0.32})`;
      ctx.fill();
    }

    // Recovery shield blink if recently collided
    if (p.hitCooldown > 0 && Math.floor(p.hitCooldown * 18) % 2 === 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 7, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);

    const sprite = SPRITES.puck;
    if (sprite && sprite.ready) {
      const size = p.radius * 2.45;
      ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = "#111827";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#38bdf8";
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawAimGuide() {
    if (!drag.active || state.status !== "playing") return;

    const dx = drag.currX - drag.startX;
    const dy = drag.currY - drag.startY;
    const dist = hypot(dx, dy);
    if (dist < 6) return;

    const maxDrag = 160;
    const power = clamp(dist / maxDrag, 0, 1);
    const nx = dx / dist;
    const ny = dy / dist;
    const arrowLen = 36 + power * 110;

    const puck = state.puck;
    const endX = puck.x + nx * arrowLen;
    const endY = puck.y + ny * arrowLen;

    ctx.save();

    // Dotted trajectory preview
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = `rgba(2, 132, 199, ${0.45 + power * 0.45})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(puck.x, puck.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Power ring around puck
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, puck.radius + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
    ctx.strokeStyle = power > 0.75 ? "#ef4444" : power > 0.4 ? "#f59e0b" : "#0ea5e9";
    ctx.lineWidth = 4;
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(ny, nx);
    ctx.fillStyle = power > 0.75 ? "#ef4444" : "#0284c7";
    ctx.beginPath();
    ctx.moveTo(endX + nx * 10, endY + ny * 10);
    ctx.lineTo(endX - Math.cos(angle - 0.5) * 14, endY - Math.sin(angle - 0.5) * 14);
    ctx.lineTo(endX - Math.cos(angle + 0.5) * 14, endY - Math.sin(angle + 0.5) * 14);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawTutorialOverlay() {
    if (state.levelId !== 1 || state.tutorialAlpha <= 0.02 || state.status !== "playing") return;

    const g = LEVELS[1].goal;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);

    ctx.save();
    ctx.globalAlpha = state.tutorialAlpha;

    // Gentle control hint pill near start
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    roundedRectPath(ctx, 56, 344, 240, 56, 12);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 13px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WASD / Arrows to steer puck", 176, 368);
    ctx.fillStyle = "#7dd3fc";
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.fillText("or Click & Drag to aim & shoot", 176, 388);

    // Target arrow pointing into the goal mouth
    ctx.fillStyle = `rgba(220, 38, 38, ${0.45 + pulse * 0.45})`;
    ctx.font = "800 14px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("SCORE HERE →", g.x - 18, g.y + g.h / 2 + 5);

    ctx.restore();
  }

  function drawEffects() {
    for (const p of state.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.restore();
    }

    for (const c of state.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = clamp(c.life, 0, 1);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }

    for (const ft of state.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.font = "800 15px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(15, 23, 42, 0.9)";
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function renderGame() {
    ctx.save();
    if (state.screenShake > 0.2) {
      const sx = (Math.random() - 0.5) * state.screenShake * 2;
      const sy = (Math.random() - 0.5) * state.screenShake * 2;
      ctx.translate(sx, sy);
    }

    drawRink();
    drawTutorialOverlay();
    drawGoal();
    drawBlockers();
    drawDefenders();
    drawPuck();
    drawAimGuide();
    drawEffects();

    ctx.restore();
  }

  // =========================================================================
  // Ambient Arena Backdrop Animation
  // =========================================================================

  const iceFlakes = Array.from({ length: 42 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 1 + Math.random() * 2.4,
    vy: 0.015 + Math.random() * 0.03,
    vx: (Math.random() - 0.5) * 0.01,
    alpha: 0.15 + Math.random() * 0.35
  }));

  function resizeBackdrop() {
    bgCanvas.width = window.innerWidth;
    bgCanvas.height = window.innerHeight;
  }

  function renderBackdrop(dt) {
    const w = bgCanvas.width;
    const h = bgCanvas.height;
    bgCtx.clearRect(0, 0, w, h);

    // Subtle stadium spotlight beams
    const beamGrad = bgCtx.createRadialGradient(w * 0.5, h * 0.12, 20, w * 0.5, h * 0.45, Math.max(w, h) * 0.65);
    beamGrad.addColorStop(0, "rgba(56, 189, 248, 0.12)");
    beamGrad.addColorStop(1, "rgba(5, 12, 26, 0)");
    bgCtx.fillStyle = beamGrad;
    bgCtx.fillRect(0, 0, w, h);

    // Drifting ice dust particles
    for (const f of iceFlakes) {
      f.x = (f.x + f.vx * dt + 1) % 1;
      f.y = (f.y + f.vy * dt) % 1;
      bgCtx.beginPath();
      bgCtx.arc(f.x * w, f.y * h, f.r, 0, Math.PI * 2);
      bgCtx.fillStyle = `rgba(186, 230, 253, ${f.alpha})`;
      bgCtx.fill();
    }
  }

  // =========================================================================
  // Pointer / Mouse Drag Controls
  // =========================================================================

  function toCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || state.status !== "playing") return;
    sound.ensureContext();
    const pos = toCanvasCoords(e.clientX, e.clientY);
    drag.active = true;
    drag.startX = pos.x;
    drag.startY = pos.y;
    drag.currX = pos.x;
    drag.currY = pos.y;
  });

  window.addEventListener("mousemove", (e) => {
    if (!drag.active) return;
    const pos = toCanvasCoords(e.clientX, e.clientY);
    drag.currX = pos.x;
    drag.currY = pos.y;
  });

  window.addEventListener("mouseup", () => {
    if (!drag.active) return;
    drag.active = false;

    if (state.status !== "playing") return;

    const dx = drag.currX - drag.startX;
    const dy = drag.currY - drag.startY;
    const dist = hypot(dx, dy);

    if (dist >= 8) {
      const power = clamp(dist / 160, 0.15, 1);
      const launchSpeed = 240 + power * 430;
      const nx = dx / dist;
      const ny = dy / dist;

      state.puck.vx = nx * launchSpeed;
      state.puck.vy = ny * launchSpeed;
      state.hasMovedOnce = true;

      sound.playShoot(power);
      spawnIceSpray(state.puck.x, state.puck.y, state.puck.vx, state.puck.vy, 7);
    }
  });

  // Touch support for pointer drag on touch-capable desktops/tablets
  canvas.addEventListener("touchstart", (e) => {
    if (state.status !== "playing" || e.touches.length === 0) return;
    e.preventDefault();
    sound.ensureContext();
    const pos = toCanvasCoords(e.touches[0].clientX, e.touches[0].clientY);
    drag.active = true;
    drag.startX = pos.x;
    drag.startY = pos.y;
    drag.currX = pos.x;
    drag.currY = pos.y;
  }, { passive: false });

  window.addEventListener("touchmove", (e) => {
    if (!drag.active || e.touches.length === 0) return;
    const pos = toCanvasCoords(e.touches[0].clientX, e.touches[0].clientY);
    drag.currX = pos.x;
    drag.currY = pos.y;
  });

  window.addEventListener("touchend", () => {
    if (!drag.active) return;
    window.dispatchEvent(new MouseEvent("mouseup"));
  });

  // =========================================================================
  // Keyboard Controls
  // =========================================================================

  window.addEventListener("keydown", (e) => {
    const moveKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"];
    if (moveKeys.includes(e.code)) {
      if (state.activeScreen === "game") {
        e.preventDefault();
      }
      keys.add(e.code);
    } else if (e.code === "KeyP" || e.code === "Escape") {
      if (state.activeScreen === "game") {
        togglePause();
      }
    } else if (e.code === "KeyR") {
      if (state.activeScreen === "game" && (state.status === "playing" || state.status === "paused" || state.status === "gameover")) {
        sound.playClick();
        restartCurrentLevel();
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  // =========================================================================
  // Button Event Bindings
  // =========================================================================

  function bindButton(id, handler) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("click", () => {
      sound.playClick();
      handler();
    });
  }

  // Main menu
  bindButton("btn-play", () => startLevel(1, false));
  bindButton("btn-level-select", () => showScreen("levels"));
  bindButton("btn-instructions", () => showScreen("instructions"));
  ui.soundMenuBtn.addEventListener("click", () => {
    sound.toggle();
    updateSoundButtons();
  });

  // Level selection
  bindButton("btn-start-l1", () => startLevel(1, false));
  bindButton("btn-start-l2", () => startLevel(2, false));
  bindButton("btn-level-back", () => showScreen("menu"));

  // Instructions
  bindButton("btn-instructions-play", () => startLevel(1, false));
  bindButton("btn-instructions-back", () => showScreen("menu"));

  // HUD buttons
  ui.soundHudBtn.addEventListener("click", () => {
    sound.toggle();
    updateSoundButtons();
  });
  bindButton("btn-pause", togglePause);
  bindButton("btn-restart", restartCurrentLevel);
  bindButton("btn-menu-hud", () => showScreen("menu"));

  // Pause overlay
  bindButton("btn-resume", resumeGame);
  bindButton("btn-pause-restart", restartCurrentLevel);
  bindButton("btn-pause-menu", () => showScreen("menu"));

  // Victory overlay
  bindButton("btn-next-level", () => {
    if (state.levelId < 2) {
      startLevel(2, true);
    } else {
      startLevel(1, false);
    }
  });
  bindButton("btn-victory-restart", restartCurrentLevel);
  bindButton("btn-victory-menu", () => showScreen("menu"));

  // Game Over overlay
  bindButton("btn-retry", restartCurrentLevel);
  bindButton("btn-gameover-menu", () => showScreen("menu"));

  // =========================================================================
  // Animation Loop (requestAnimationFrame)
  // =========================================================================

  let lastFrameTime = performance.now();

  function frame(now) {
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const dt = Math.min(rawDt, 0.05); // Cap delta time on tab switch

    renderBackdrop(dt);

    if (state.activeScreen === "game") {
      updateGame(dt);
      renderGame();
    }

    requestAnimationFrame(frame);
  }

  // =========================================================================
  // Initialization
  // =========================================================================

  function init() {
    loadSprites();
    resizeBackdrop();
    window.addEventListener("resize", resizeBackdrop);

    ui.menuBestScore.textContent = String(state.bestScore);
    updateSoundButtons();
    showScreen("menu");

    requestAnimationFrame(frame);
  }

  init();
})();
