(() => {
  'use strict';

  /* ========================================================================
     JEU 3 : DRONE RUNNER DE NOËL (TEMPLE RUN 3 VOIES + MODE INFINI)
     ======================================================================== */
  const canvas = document.getElementById('runner-canvas');
  const wrap = document.getElementById('runner-canvas-wrap');
  const livesEl = document.getElementById('runner-lives');
  const progressFill = document.getElementById('runner-progress-fill');
  const progressDrone = document.getElementById('runner-progress-drone');
  const progressGoal = document.getElementById('runner-progress-goal');
  const scoreEl = document.getElementById('runner-score');
  const promptEl = document.getElementById('runner-prompt');
  const winOverlay = document.getElementById('runner-win-overlay');
  const overOverlay = document.getElementById('runner-over-overlay');
  const overTitle = document.getElementById('runner-over-title');
  const overStats = document.getElementById('runner-over-stats');
  const overTokenBtn = document.getElementById('runner-over-token-btn');
  const useTokenBtn = document.getElementById('runner-use-token-btn');
  const continueBtn = document.getElementById('runner-continue-btn');
  const claimLiveBtn = document.getElementById('runner-claim-live-btn');
  const retryBtn = document.getElementById('runner-retry-btn');
  const exitBtn = document.getElementById('runner-exit-btn');
  const backBtn = document.getElementById('runner-back-btn');

  if (!canvas || !wrap) return;
  const ctx = canvas.getContext('2d');

  const BEST_SCORE_KEY = 'fpv_santa_runner_best_v1';
  const WIN_DISTANCE = 1400; // Objectif exigeant pour gagner le jeton (~42s intense)

  // Chargement des sprites extraits dans assets/runner/
  const sprites = {};
  const spritePaths = {
    bg: 'assets/runner/bg-village.jpg',
    snowman: 'assets/runner/snowman.png',
    tree: 'assets/runner/fallen-tree.png',
    arch: 'assets/runner/arch.png',
    coin: 'assets/runner/coin.png',
    gift: 'assets/runner/gift.png',
    battery: 'assets/runner/battery.png'
  };

  Object.entries(spritePaths).forEach(([key, src]) => {
    const img = new Image();
    img.src = src;
    sprites[key] = img;
  });

  // Web Audio SFX dédié au runner
  const sfx = {
    ctx: null,
    ensure() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    },
    tone(freq, dur, type = 'triangle', vol = 0.08, delay = 0) {
      const c = this.ensure();
      if (!c) return;
      const now = c.currentTime + delay;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(vol, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    },
    dodge() { this.tone(420, 0.05, 'sine', 0.05); },
    coin() { this.tone(987.77, 0.09, 'triangle', 0.09); this.tone(1318.5, 0.1, 'triangle', 0.07, 0.045); },
    gift() { this.tone(784, 0.09, 'triangle', 0.1); this.tone(1174.66, 0.14, 'triangle', 0.1, 0.06); },
    gate() { this.tone(659.25, 0.08, 'sine', 0.09); this.tone(1046.5, 0.15, 'sine', 0.1, 0.055); },
    battery() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.1, 'sine', 0.09, i * 0.045)); },
    hit() { this.tone(150, 0.22, 'sawtooth', 0.12); this.tone(95, 0.28, 'sawtooth', 0.1, 0.08); },
    win() { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.11, i * 0.075)); }
  };

  let W = 380;
  let H = 760;
  let rafId = null;
  let running = false;
  let paused = false;
  let lastFrame = 0;
  let callbacks = { onClaimToken: null, onExit: null };

  const run = {
    started: false,
    ended: false,
    tokenEarned: false,
    isEndless: false,
    lives: 3,
    score: 0,
    distance: 0,
    speed: 0.78, // démarrage rapide et nerveux
    spawnTimer: 0,
    windDir: 0, // -1 gauche, 0 calme, +1 droite
    windTimer: 7,
    lastSafeLane: 0,
    lane: 0, // cible continue -1..+1 au doigt, ou crans -1/0/+1 au clavier
    lanePos: 0,
    isDragging: false,
    bank: 0,
    invuln: 0,
    shake: 0,
    time: 0,
    entities: [],
    popups: [],
    snow: [],
    speedLines: []
  };

  function getBestScore() {
    try {
      return Math.max(0, parseInt(localStorage.getItem(BEST_SCORE_KEY) || '0', 10) || 0);
    } catch {
      return 0;
    }
  }

  function saveBestScore(score) {
    const prev = getBestScore();
    if (score > prev) {
      try {
        localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
      } catch {
        // Ignore
      }
      return Math.floor(score);
    }
    return prev;
  }

  function resize() {
    const rect = wrap.getBoundingClientRect();
    W = Math.max(260, Math.floor(rect.width));
    H = Math.max(420, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!run.snow.length) {
      run.snow = Array.from({ length: 48 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.2,
        vy: 30 + Math.random() * 60,
        vx: (Math.random() - 0.5) * 24,
        a: 0.25 + Math.random() * 0.55
      }));
    }
    if (!run.speedLines.length) {
      run.speedLines = Array.from({ length: 14 }, () => ({
        z: Math.random(),
        lane: (Math.random() - 0.5) * 2.4
      }));
    }
  }

  function updateHud() {
    if (scoreEl) scoreEl.textContent = String(Math.floor(run.score));
    if (livesEl) {
      const socks = livesEl.querySelectorAll('.life-sock');
      socks.forEach((s, idx) => s.classList.toggle('is-lost', idx >= run.lives));
    }
    const pct = run.isEndless ? 100 : Math.min(100, Math.round((run.distance / WIN_DISTANCE) * 100));
    if (progressFill) progressFill.style.width = `${pct}%`;
    if (progressDrone) progressDrone.style.left = `${pct}%`;
    if (progressGoal) progressGoal.textContent = run.isEndless ? '♾️' : '🎄';
  }

  function addPopup(text, x, y, color = '#ffe599') {
    run.popups.push({ text, x, y, color, life: 1 });
  }

  // Projection 3D sur la route enneigée (horizon ~37% de la hauteur)
  function project(lane, z) {
    const horizonY = H * 0.365;
    const playerY = H * 0.80;
    const p = Math.pow(Math.max(0, z), 2.1);
    const y = horizonY + (playerY - horizonY) * p;
    const spread = W * 0.31 * (0.10 + p * 0.96);
    const x = W / 2 + lane * spread;
    const scale = 0.14 + p * 1.12;
    return { x, y, scale, p };
  }

  // Générateur de vagues exigeantes (doubles blocages, slaloms, bonshommes mobiles)
  function spawnWave() {
    const lanes = [-1, 0, 1];
    const progress = Math.min(1.6, run.distance / WIN_DISTANCE);
    const roll = Math.random();

    // Choisir une voie libre différente de la précédente pour forcer le slalom !
    const candidateSafe = lanes.filter((l) => l !== run.lastSafeLane);
    const safeLane =
      Math.random() < 0.78
        ? candidateSafe[Math.floor(Math.random() * candidateSafe.length)]
        : lanes[Math.floor(Math.random() * 3)];
    run.lastSafeLane = safeLane;

    // 1. Vague DOUBLE OBSTACLE (65% -> 82% de chance)
    if (roll < 0.65 + Math.min(0.18, progress * 0.16)) {
      const blocked = lanes.filter((l) => l !== safeLane);

      blocked.forEach((l) => {
        const kind = Math.random() < 0.52 ? 'snowman' : 'tree';
        run.entities.push({ kind, lane: l, z: 0.01, hit: false, moveDir: 0 });
      });

      // Bonus dans la voie libre (arche turbo ou pièces / batterie rare)
      if (Math.random() < 0.36) {
        run.entities.push({ kind: 'arch', lane: safeLane, z: 0.01, hit: false, moveDir: 0 });
        run.entities.push({ kind: 'coin', lane: safeLane, z: -0.05, hit: false, moveDir: 0 });
      } else if (Math.random() < 0.14 && run.lives < 3) {
        run.entities.push({ kind: 'battery', lane: safeLane, z: 0.01, hit: false, moveDir: 0 });
      } else {
        for (let i = 0; i < 3; i++) {
          run.entities.push({ kind: 'coin', lane: safeLane, z: 0.01 - i * 0.055, hit: false, moveDir: 0 });
        }
      }
      return;
    }

    // 2. Vague BONHOMME PATROUILLEUR MOBILE (à partir de 30% — vitesse modérée et lisible)
    if (progress > 0.3) {
      const startLane = Math.random() < 0.5 ? -1 : 1;
      const moveDir = -startLane;
      run.entities.push({
        kind: 'snowman',
        lane: startLane,
        z: 0.01,
        hit: false,
        moveDir,
        moveSpeed: 0.38 + Math.min(0.24, progress * 0.18)
      });
      run.entities.push({
        kind: 'tree',
        lane: -startLane,
        z: 0.01,
        hit: false,
        moveDir: 0
      });
      run.entities.push({ kind: 'gift', lane: 0, z: -0.04, hit: false, moveDir: 0 });
      return;
    }

    // 3. Slalom rapide avec cadeau
    const blocked = lanes.filter((l) => l !== safeLane);
    run.entities.push({ kind: 'tree', lane: blocked[0], z: 0.01, hit: false, moveDir: 0 });
    run.entities.push({ kind: 'gift', lane: safeLane, z: 0.01, hit: false, moveDir: 0 });
  }

  function triggerTokenWin() {
    run.tokenEarned = true;
    paused = true;
    sfx.win();
    saveBestScore(run.score);
    // Créditer le jeton IMMÉDIATEMENT (conservé même si le joueur continue à l'infini puis fait Retour)
    if (typeof callbacks.onTokenEarned === 'function') {
      callbacks.onTokenEarned(Math.floor(run.score));
    }
    updateHud();
    if (winOverlay) winOverlay.hidden = false;
  }

  function step(dt) {
    run.time += dt;

    // Neige de fond
    for (const s of run.snow) {
      s.y += s.vy * dt * (run.started ? 1.8 : 1);
      s.x += s.vx * dt;
      if (s.y > H + 4) { s.y = -4; s.x = Math.random() * W; }
      if (s.x < -4) s.x = W + 4;
      if (s.x > W + 4) s.x = -4;
    }

    // Mouvement fluide vers la cible (suivi direct au doigt ou voie clavier)
    const diff = run.lane - run.lanePos;
    const followRate = run.isDragging ? 26 : 16;
    run.lanePos += diff * Math.min(1, dt * followRate);
    run.bank = Math.max(-0.42, Math.min(0.42, diff * 0.85));

    if (run.invuln > 0) run.invuln = Math.max(0, run.invuln - dt);
    if (run.shake > 0) run.shake = Math.max(0, run.shake - dt * 2.8);

    // Popups flottants
    for (let i = run.popups.length - 1; i >= 0; i--) {
      const pop = run.popups[i];
      pop.y -= 48 * dt;
      pop.life -= dt * 1.3;
      if (pop.life <= 0) run.popups.splice(i, 1);
    }

    if (!run.started || run.ended) return;

    // Lignes de vitesse sur la neige
    for (const sl of run.speedLines) {
      sl.z += dt * run.speed * 1.4;
      if (sl.z > 1.15) {
        sl.z = 0.05;
        sl.lane = (Math.random() - 0.5) * 2.3;
      }
    }

    // Accélération agressive (très rapide vers la fin et en mode infini !)
    const targetSpeed = 0.78 + Math.min(1.05, (run.distance / WIN_DISTANCE) * 0.58);
    run.speed += (targetSpeed - run.speed) * dt * 1.8;

    // Rafales de blizzard / vent latéral FPV à partir de 35% de la run
    if (run.distance > WIN_DISTANCE * 0.35) {
      run.windTimer -= dt;
      if (run.windTimer <= 0) {
        if (run.windDir === 0) {
          run.windDir = Math.random() < 0.5 ? -1 : 1;
          run.windTimer = 2.8;
          addPopup(run.windDir > 0 ? 'RAFALE →' : '← RAFALE', W / 2, H * 0.32, '#8be9ff');
        } else {
          run.windDir = 0;
          run.windTimer = 5.5 + Math.random() * 3;
        }
      }
      if (run.windDir !== 0) {
        // Pousse doucement le drone : le joueur doit compenser au doigt !
        run.lane = Math.max(-1, Math.min(1, run.lane + run.windDir * 0.42 * dt));
      }
    }

    const distDelta = run.speed * 42 * dt;
    run.distance += distDelta;
    run.score += distDelta * 1.15;

    // Condition de victoire du jeton
    if (!run.tokenEarned && run.distance >= WIN_DISTANCE) {
      triggerTokenWin();
      return;
    }

    // Spawn des vagues rapproché (slaloms nerveux)
    run.spawnTimer -= dt;
    if (run.spawnTimer <= 0) {
      spawnWave();
      const baseInterval = Math.max(0.36, 0.76 - (run.distance / WIN_DISTANCE) * 0.32);
      run.spawnTimer = baseInterval + Math.random() * 0.12;
    }

    // Avancement & collisions des entités
    for (let i = run.entities.length - 1; i >= 0; i--) {
      const e = run.entities[i];
      e.z += dt * run.speed;

      // Déplacement latéral des bonshommes patrouilleurs (se fige avant d'arriver sur le joueur)
      if (e.moveDir && e.z > 0.16 && e.z < 0.72) {
        e.lane += e.moveDir * (e.moveSpeed || 0.42) * dt;
        if (e.lane > 1) { e.lane = 1; e.moveDir = -1; }
        if (e.lane < -1) { e.lane = -1; e.moveDir = 1; }
      }

      // Zone de collision au niveau du drone (exigeante mais juste)
      if (!e.hit && e.z >= 0.90 && e.z <= 1.04) {
        const laneDist = Math.abs(e.lane - run.lanePos);
        const hitThreshold = (e.kind === 'snowman' || e.kind === 'tree') ? 0.41 : 0.48;
        if (laneDist < hitThreshold) {
          e.hit = true;
          const pos = project(e.lane, 0.98);

          if (e.kind === 'coin') {
            run.score += 25;
            sfx.coin();
            addPopup('+25', pos.x, pos.y - 24, '#ffe57f');
          } else if (e.kind === 'gift') {
            run.score += 100;
            sfx.gift();
            addPopup('+100 🎁', pos.x, pos.y - 28, '#ff8fa3');
          } else if (e.kind === 'arch') {
            run.score += 200;
            sfx.gate();
            addPopup('GATE +200!', pos.x, pos.y - 40, '#00f0ff');
          } else if (e.kind === 'battery') {
            sfx.battery();
            if (run.lives < 3) {
              run.lives += 1;
              addPopup('+1 🧦', pos.x, pos.y - 30, '#00e676');
            } else {
              run.score += 200;
              addPopup('+200 ⚡', pos.x, pos.y - 30, '#00e676');
            }
          } else if (e.kind === 'snowman' || e.kind === 'tree') {
            if (run.invuln <= 0) {
              run.lives -= 1;
              run.invuln = 0.95;
              run.shake = 1;
              sfx.hit();
              addPopup('CRASH!', pos.x, pos.y - 32, '#ff3b5c');

              if (run.lives <= 0) {
                handleGameOver();
                return;
              }
            }
          }
        }
      }

      if (e.z > 1.24 || (e.hit && (e.kind === 'coin' || e.kind === 'gift' || e.kind === 'battery'))) {
        run.entities.splice(i, 1);
      }
    }

    updateHud();
  }

  function handleGameOver() {
    run.ended = true;
    const finalScore = Math.floor(run.score);
    const best = saveBestScore(finalScore);
    updateHud();

    if (overTitle) {
      overTitle.textContent = run.tokenEarned
        ? 'FIN DE RUN INFINIE ! 🏆'
        : 'CRASH DANS LA NEIGE ! ❄️';
    }
    if (overStats) {
      const pct = Math.min(100, Math.round((run.distance / WIN_DISTANCE) * 100));
      overStats.textContent = run.tokenEarned
        ? `Score final : ${finalScore} pts • Record : ${best} pts`
        : `Score : ${finalScore} pts (${pct}%) • Record : ${best} pts`;
    }
    if (overTokenBtn) {
      overTokenBtn.hidden = !run.tokenEarned;
    }
    if (overOverlay) overOverlay.hidden = false;
  }

  /* ========================================================================
     Rendu 60 FPS (Village enneigé + Sprites 3D + Drone Santa FPV)
     ======================================================================== */
  function drawEntity(e) {
    if (e.z <= 0) return;
    const { x, y, scale } = project(e.lane, e.z);
    const img = sprites[e.kind];

    ctx.save();
    // Ombre au sol
    ctx.beginPath();
    ctx.ellipse(x, y + 6 * scale, 26 * scale, 8 * scale, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 22, 38, 0.35)';
    ctx.fill();

    if (img && img.complete && img.naturalWidth > 0) {
      let baseW = 72;
      if (e.kind === 'arch') baseW = 112;
      else if (e.kind === 'tree') baseW = 104;
      else if (e.kind === 'snowman') baseW = 78;
      else if (e.kind === 'gift') baseW = 54;
      else if (e.kind === 'coin') baseW = 40;
      else if (e.kind === 'battery') baseW = 28;

      const drawW = baseW * scale;
      const drawH = drawW * (img.naturalHeight / img.naturalWidth);
      const bob = (e.kind === 'coin' || e.kind === 'gift' || e.kind === 'battery')
        ? Math.sin(run.time * 7 + e.z * 8) * 5 * scale
        : 0;

      ctx.drawImage(img, x - drawW / 2, y - drawH + 8 * scale + bob, drawW, drawH);
    }
    ctx.restore();
  }

  function drawSantaDrone() {
    const { x, y } = project(run.lanePos, 1.0);
    const blinkHide = run.invuln > 0 && Math.floor(run.invuln * 14) % 2 === 0;
    if (blinkHide) return;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(run.bank);

    // Traînées bleues sur la neige + flammes propulseurs dorées
    const flameH = 26 + Math.sin(run.time * 42) * 8;
    [-16, 16].forEach((tx) => {
      const fg = ctx.createLinearGradient(tx, 10, tx, 10 + flameH);
      fg.addColorStop(0, '#fff7c2');
      fg.addColorStop(0.45, '#f5b942');
      fg.addColorStop(1, 'rgba(0, 220, 255, 0)');
      ctx.beginPath();
      ctx.moveTo(tx - 6, 10);
      ctx.lineTo(tx + 6, 10);
      ctx.lineTo(tx, 10 + flameH);
      ctx.closePath();
      ctx.fillStyle = fg;
      ctx.fill();
    });

    // Ombre du drone sur la neige
    ctx.beginPath();
    ctx.ellipse(0, 28, 38, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 18, 32, 0.42)';
    ctx.fill();

    // Bras carbone en X
    ctx.strokeStyle = '#1d2734';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-36, -16);
    ctx.lineTo(36, 12);
    ctx.moveTo(36, -16);
    ctx.lineTo(-36, 12);
    ctx.stroke();

    // 4 hélices floutées qui tournent
    const props = [
      { px: -38, py: -17, led: '#ff3b5c' },
      { px: 38, py: -17, led: '#00e676' },
      { px: -36, py: 13, led: '#ff3b5c' },
      { px: 36, py: 13, led: '#00e676' }
    ];
    props.forEach(({ px, py, led }) => {
      ctx.beginPath();
      ctx.ellipse(px, py, 16, 5.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(215, 240, 255, 0.35)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py + 4, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = led;
      ctx.fill();
    });

    // Châssis central FPV
    ctx.fillStyle = '#253140';
    ctx.strokeStyle = '#607994';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-18, -14, 36, 26, 8);
    ctx.fill();
    ctx.stroke();

    // Caméra FPV avant
    ctx.beginPath();
    ctx.arc(0, 6, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#0a1018';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-1.5, 4.5, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#00f0ff';
    ctx.fill();

    // Petit bonnet de Père Noël sur le drone !
    ctx.beginPath();
    ctx.moveTo(-11, -12);
    ctx.quadraticCurveTo(0, -32, 14, -20);
    ctx.lineTo(10, -12);
    ctx.closePath();
    ctx.fillStyle = '#e62e45';
    ctx.fill();
    // Bordure blanche + pompon
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-12, -14, 24, 5, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(14, -20, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function render() {
    ctx.save();
    if (run.shake > 0) {
      const mag = run.shake * 8;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // 1. Fond village enneigé (cover)
    const bg = sprites.bg;
    if (bg && bg.complete && bg.naturalWidth > 0) {
      const scale = Math.max(W / bg.naturalWidth, H / bg.naturalHeight);
      const dw = bg.naturalWidth * scale;
      const dh = bg.naturalHeight * scale;
      ctx.drawImage(bg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#0c2338';
      ctx.fillRect(0, 0, W, H);
    }

    // 2. Effet de vitesse subtil sur les traces de neige
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    for (const sl of run.speedLines) {
      const p1 = project(sl.lane, sl.z);
      const p2 = project(sl.lane, sl.z + 0.08);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // 3. Entités triées par profondeur (du fond vers l'avant)
    const sorted = [...run.entities].sort((a, b) => a.z - b.z);
    for (const e of sorted) {
      drawEntity(e);
    }

    // 4. Drone Santa FPV du joueur
    drawSantaDrone();

    // 5. Neige qui tombe (inclinée pendant les rafales de vent !)
    for (const s of run.snow) {
      if (run.windDir !== 0) {
        s.x += run.windDir * 4.5;
      }
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${s.a})`;
      ctx.fill();
    }

    // Indicateur de rafale latérale actif
    if (run.windDir !== 0) {
      ctx.save();
      ctx.font = '800 13px "Orbitron", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8be9ff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 6;
      ctx.fillText(run.windDir > 0 ? '>>> RAFALE DE VENT >>>' : '<<< RAFALE DE VENT <<<', W / 2, 118);
      ctx.restore();
    }

    // 6. Popups de points (+25, +100, GATE +150)
    for (const pop of run.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.font = '800 16px "Orbitron", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = pop.color;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 6;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    ctx.restore();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.035, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    if (!paused) {
      step(dt);
    }
    render();
    rafId = requestAnimationFrame(loop);
  }

  /* ========================================================================
     Contrôles Tactiles Directs (glisser le doigt en continu) + Clavier
     ======================================================================== */
  function moveLaneStep(delta) {
    if (!running || paused || run.ended) return;
    if (!run.started) {
      run.started = true;
      if (promptEl) promptEl.hidden = true;
    }
    const snapped = Math.round(run.lane);
    const next = Math.max(-1, Math.min(1, snapped + delta));
    if (next !== snapped) {
      run.lane = next;
      sfx.dodge();
    }
  }

  let dragActive = false;
  let dragStartX = 0;
  let dragStartLane = 0;

  // Empêcher tout scroll / rebond natif iOS/Android pendant le pilotage au doigt
  canvas.addEventListener('touchmove', (e) => {
    if (running) e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (!running || paused || run.ended) return;
    if (!run.started) {
      run.started = true;
      if (promptEl) promptEl.hidden = true;
    }
    dragActive = true;
    run.isDragging = true;
    dragStartX = e.clientX;
    dragStartLane = run.lanePos;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch {}
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragActive || !running || paused || run.ended) return;
    const rect = canvas.getBoundingClientRect();
    // 1 largeur de voie ≈ 28% de la largeur écran pour un pilotage ultra-naturel au pouce
    const lanePixels = Math.max(55, rect.width * 0.28);
    const dx = e.clientX - dragStartX;
    const target = Math.max(-1.05, Math.min(1.05, dragStartLane + dx / lanePixels));
    run.lane = Math.max(-1, Math.min(1, target));
  });

  const endDrag = () => {
    if (!dragActive) return;
    dragActive = false;
    run.isDragging = false;
    // En relâchant le doigt, caler proprement sur la voie la plus proche (-1, 0 ou +1)
    run.lane = Math.max(-1, Math.min(1, Math.round(run.lane)));
  };

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  window.addEventListener('keydown', (e) => {
    if (!running || paused || run.ended) return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') moveLaneStep(-1);
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') moveLaneStep(1);
  });

  window.addEventListener('resize', () => {
    if (running) resize();
  });

  /* ========================================================================
     Boutons d'overlay & Cycle de vie
     ======================================================================== */
  function claimTokenAndExit() {
    saveBestScore(run.score);
    stop();
    if (typeof callbacks.onClaimToken === 'function') {
      callbacks.onClaimToken();
    }
  }

  if (useTokenBtn) useTokenBtn.addEventListener('click', claimTokenAndExit);
  if (overTokenBtn) overTokenBtn.addEventListener('click', claimTokenAndExit);
  if (claimLiveBtn) claimLiveBtn.addEventListener('click', claimTokenAndExit);

  if (continueBtn) {
    continueBtn.addEventListener('click', () => {
      run.isEndless = true;
      paused = false;
      if (winOverlay) winOverlay.hidden = true;
      if (claimLiveBtn) claimLiveBtn.hidden = false;
      updateHud();
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      resetRun();
    });
  }

  const exitRunner = () => {
    saveBestScore(run.score);
    stop();
    if (typeof callbacks.onExit === 'function') {
      callbacks.onExit();
    }
  };

  if (exitBtn) exitBtn.addEventListener('click', exitRunner);
  if (backBtn) backBtn.addEventListener('click', exitRunner);

  function resetRun() {
    run.started = false;
    run.ended = false;
    run.tokenEarned = false;
    run.isEndless = false;
    run.lives = 3;
    run.score = 0;
    run.distance = 0;
    run.speed = 0.78;
    run.spawnTimer = 0.35;
    run.windDir = 0;
    run.windTimer = 6.5;
    run.lastSafeLane = 0;
    run.lane = 0;
    run.lanePos = 0;
    run.bank = 0;
    run.invuln = 0;
    run.shake = 0;
    run.entities = [];
    run.popups = [];
    paused = false;

    if (promptEl) promptEl.hidden = false;
    if (winOverlay) winOverlay.hidden = true;
    if (overOverlay) overOverlay.hidden = true;
    if (claimLiveBtn) claimLiveBtn.hidden = true;
    resize();
    updateHud();
  }

  function start(opts = {}) {
    callbacks = opts;
    resetRun();
    running = true;
    lastFrame = performance.now();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    paused = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  window.ChristmasRunner = {
    start,
    stop,
    getBestScore,
    triggerDevWin: () => {
      if (!running || run.ended) return;
      run.started = true;
      if (promptEl) promptEl.hidden = true;
      run.distance = WIN_DISTANCE;
      run.score = Math.max(run.score, 1250);
      triggerTokenWin();
    }
  };
})();
