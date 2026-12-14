(() => {
  'use strict';

  /* ========================================================================
     CASSE-BRIQUES DE NOËL — DRONE & SAPIN (HTML5 Canvas 60 FPS)
     ======================================================================== */
  const canvas = document.getElementById('breakout-canvas');
  const wrap = document.getElementById('game-canvas-wrap');
  const progressFill = document.getElementById('game-progress-fill');
  const livesContainer = document.getElementById('game-lives');
  const promptEl = document.getElementById('game-prompt');
  const overOverlay = document.getElementById('game-over-overlay');
  const winOverlay = document.getElementById('game-win-overlay');
  const retryBtn = document.getElementById('game-retry-btn');

  if (!canvas || !wrap) return;
  const ctx = canvas.getContext('2d');

  // Chargement des vrais sprites de Noël dans assets/brique/sprites/
  const bSprites = {};
  const bPaths = {
    bg: 'assets/brique/sprites/bg-brique.jpg',
    ball: 'assets/brique/sprites/ball-drone.png',
    paddle: 'assets/brique/sprites/paddle-fpv.png',
    star: 'assets/brique/sprites/star.png',
    pine: 'assets/brique/sprites/brick-pine.png',
    red: 'assets/brique/sprites/brick-red.png',
    blue: 'assets/brique/sprites/brick-blue.png',
    stripe: 'assets/brique/sprites/brick-stripe.png',
    snow: 'assets/brique/sprites/brick-snow.png',
    giftRed: 'assets/brique/sprites/gift-red.png',
    giftGold: 'assets/brique/sprites/gift-gold.png',
    trunk: 'assets/brique/sprites/trunk.png'
  };
  Object.entries(bPaths).forEach(([k, src]) => {
    const im = new Image();
    im.src = src;
    bSprites[k] = im;
  });

  // Synthétiseur Web Audio léger pour le casse-briques
  const sfx = {
    ctx: null,
    ensure() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    },
    tone(freq, dur, type = 'triangle', vol = 0.09, delay = 0) {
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
    paddle() { this.tone(320, 0.07, 'sine', 0.08); },
    wall() { this.tone(240, 0.05, 'sine', 0.05); },
    brick(combo) {
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
      const f = scale[Math.min(combo, scale.length - 1)];
      this.tone(f, 0.12, 'triangle', 0.1);
    },
    loseLife() {
      this.tone(300, 0.14, 'sawtooth', 0.06, 0);
      this.tone(200, 0.22, 'sawtooth', 0.06, 0.12);
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this.tone(f, 0.2, 'triangle', 0.11, i * 0.08);
      });
    }
  };

  let W = 360;
  let H = 600;
  let rafId = null;
  let running = false;
  let onWinCallback = null;
  let lastFrame = 0;

  const game = {
    lives: 3,
    combo: 0,
    totalBricks: 0,
    brokenBricks: 0,
    launched: false,
    ended: false,
    bricks: [],
    particles: [],
    trail: [],
    snow: [],
    paddle: { x: 180, y: 530, w: 108, h: 20, targetX: 180 },
    ball: { x: 180, y: 500, vx: 0, vy: 0, r: 12, speed: 370 },
    keys: { left: false, right: false },
    trunkRect: { x: 0, y: 0, w: 0, h: 0 },
    time: 0
  };

  function resize() {
    const rect = wrap.getBoundingClientRect();
    W = Math.max(260, Math.floor(rect.width));
    H = Math.max(380, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    game.paddle.w = Math.max(88, Math.min(120, W * 0.31));
    game.paddle.y = H - 46;
    game.paddle.x = Math.max(game.paddle.w / 2 + 8, Math.min(W - game.paddle.w / 2 - 8, game.paddle.x || W / 2));
    game.paddle.targetX = game.paddle.x;
    game.ball.r = Math.max(10, Math.min(13, W * 0.032));
    game.ball.speed = Math.max(320, Math.min(430, H * 0.62));

    if (!game.snow.length) {
      game.snow = Array.from({ length: 36 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2,
        vy: 14 + Math.random() * 26,
        vx: (Math.random() - 0.5) * 12,
        a: 0.2 + Math.random() * 0.45
      }));
    }

    if (!game.bricks.length) {
      buildTreeBricks();
      resetBallOnPaddle();
    }
  }

  function buildTreeBricks() {
    const bricks = [];
    // Pyramide sapin fidèle au mockup : étoile + 6 rangées sapin + 2 rangées cadeaux
    const layout = [
      { cols: 1, type: 'pine', deco: ['plain'] },
      { cols: 2, type: 'pine', deco: ['bauble-red', 'bauble-gold'] },
      { cols: 3, type: 'pine', deco: ['plain', 'bauble-blue', 'plain'] },
      { cols: 4, type: 'pine', deco: ['bauble-gold', 'gift-mini', 'bauble-red', 'snowflake'] },
      { cols: 5, type: 'pine', deco: ['plain', 'bauble-blue', 'snowflake', 'bauble-red', 'plain'] },
      { cols: 6, type: 'pine', deco: ['plain', 'bauble-red', 'gift-mini', 'plain', 'bauble-blue', 'snowflake'] },
      { cols: 6, type: 'gift-red', deco: [] },
      { cols: 7, type: 'gift-mix', deco: [] }
    ];

    const maxCols = 7;
    const marginX = Math.max(14, W * 0.05);
    const gapX = 5;
    const gapY = 5;
    const brickW = (W - marginX * 2 - gapX * (maxCols - 1)) / maxCols;
    const brickH = Math.max(20, Math.min(26, H * 0.04));
    const startY = Math.max(54, H * 0.11);

    // Étoile dorée au sommet du sapin
    bricks.push({
      x: W / 2 - brickW * 0.45,
      y: startY - brickH * 1.45,
      w: brickW * 0.9,
      h: brickH * 1.25,
      type: 'star',
      deco: 'star',
      alive: true
    });

    layout.forEach((row, rIdx) => {
      const rowWidth = row.cols * brickW + (row.cols - 1) * gapX;
      const startX = (W - rowWidth) / 2;
      const y = startY + rIdx * (brickH + gapY);

      for (let c = 0; c < row.cols; c++) {
        const x = startX + c * (brickW + gapX);
        let type = row.type;
        if (type === 'gift-mix') {
          type = c % 2 === 0 ? 'gift-gold' : 'gift-red';
        }
        bricks.push({
          x,
          y,
          w: brickW,
          h: brickH,
          type,
          deco: row.deco[c] || 'plain',
          alive: true
        });
      }
    });

    const bottomTreeY = startY + layout.length * (brickH + gapY);
    const trunkW = brickW * 2.1;
    const trunkH = trunkW * (166 / 220);
    game.trunkRect = {
      x: W / 2 - trunkW / 2,
      y: bottomTreeY - 2,
      w: trunkW,
      h: trunkH
    };

    game.bricks = bricks;
    game.totalBricks = bricks.length;
    game.brokenBricks = 0;
    updateHud();
  }

  function resetBallOnPaddle() {
    game.launched = false;
    game.combo = 0;
    game.trail = [];
    game.ball.x = game.paddle.x;
    game.ball.y = game.paddle.y - game.paddle.h / 2 - game.ball.r - 4;
    game.ball.vx = 0;
    game.ball.vy = 0;
    if (promptEl && !game.ended) {
      promptEl.hidden = false;
    }
  }

  function launchBall() {
    if (game.launched || game.ended) return;
    game.launched = true;
    if (promptEl) promptEl.hidden = true;
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 0.52;
    game.ball.vx = Math.cos(angle) * game.ball.speed;
    game.ball.vy = Math.sin(angle) * game.ball.speed;
    sfx.paddle();
  }

  function updateHud() {
    const pct = game.totalBricks > 0 ? Math.round((game.brokenBricks / game.totalBricks) * 100) : 0;
    if (progressFill) progressFill.style.width = `${pct}%`;

    if (livesContainer) {
      const socks = livesContainer.querySelectorAll('.life-sock');
      socks.forEach((sock, idx) => {
        sock.classList.toggle('is-lost', idx >= game.lives);
      });
    }
  }

  function spawnBreakParticles(brick) {
    const cx = brick.x + brick.w / 2;
    const cy = brick.y + brick.h / 2;
    const palette =
      brick.type === 'star'
        ? ['#fff4b8', '#f5b942', '#ffd700', '#ffffff']
        : brick.type.startsWith('gift')
          ? ['#ff3b5c', '#f5b942', '#fff0b3', '#d92638']
          : ['#2e8b4e', '#46b86a', '#f5b942', '#fff2b2'];

    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 55 + Math.random() * 165;
      game.particles.push({
        x: cx + (Math.random() - 0.5) * brick.w * 0.6,
        y: cy + (Math.random() - 0.5) * brick.h * 0.5,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 35,
        size: 2.5 + Math.random() * 4,
        color: palette[i % palette.length],
        life: 1
      });
    }
  }

  function stepPhysics(dt) {
    game.time += dt;

    // Clavier desktop
    const keySpeed = W * 1.15;
    if (game.keys.left) game.paddle.targetX -= keySpeed * dt;
    if (game.keys.right) game.paddle.targetX += keySpeed * dt;

    const halfP = game.paddle.w / 2;
    game.paddle.targetX = Math.max(halfP + 8, Math.min(W - halfP - 8, game.paddle.targetX));
    game.paddle.x += (game.paddle.targetX - game.paddle.x) * Math.min(1, dt * 24);

    // Neige douce
    for (const s of game.snow) {
      s.y += s.vy * dt;
      s.x += s.vx * dt;
      if (s.y > H + 4) { s.y = -4; s.x = Math.random() * W; }
      if (s.x < -4) s.x = W + 4;
      if (s.x > W + 4) s.x = -4;
    }

    // Particules d'éclats
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt * 1.9;
      if (p.life <= 0) game.particles.splice(i, 1);
    }

    if (game.ended) return;

    if (!game.launched) {
      game.ball.x = game.paddle.x;
      game.ball.y = game.paddle.y - game.paddle.h / 2 - game.ball.r - 4;
      return;
    }

    // Traînée dorée du drone-boule
    game.trail.push({ x: game.ball.x, y: game.ball.y, life: 1 });
    if (game.trail.length > 22) game.trail.shift();
    for (const t of game.trail) t.life -= dt * 3.1;

    // Déplacement balle
    game.ball.x += game.ball.vx * dt;
    game.ball.y += game.ball.vy * dt;

    // Rebonds murs gauche/droite/haut
    if (game.ball.x - game.ball.r < 6) {
      game.ball.x = 6 + game.ball.r;
      game.ball.vx = Math.abs(game.ball.vx);
      sfx.wall();
    } else if (game.ball.x + game.ball.r > W - 6) {
      game.ball.x = W - 6 - game.ball.r;
      game.ball.vx = -Math.abs(game.ball.vx);
      sfx.wall();
    }
    if (game.ball.y - game.ball.r < 6) {
      game.ball.y = 6 + game.ball.r;
      game.ball.vy = Math.abs(game.ball.vy);
      sfx.wall();
    }

    // Rebond sur le paddle manette FPV
    const pTop = game.paddle.y - game.paddle.h / 2;
    const pBot = game.paddle.y + game.paddle.h / 2;
    if (
      game.ball.vy > 0 &&
      game.ball.y + game.ball.r >= pTop &&
      game.ball.y - game.ball.r <= pBot &&
      game.ball.x >= game.paddle.x - halfP - game.ball.r * 0.5 &&
      game.ball.x <= game.paddle.x + halfP + game.ball.r * 0.5
    ) {
      const hitPos = (game.ball.x - game.paddle.x) / halfP; // -1..1
      const clamped = Math.max(-0.92, Math.min(0.92, hitPos));
      const bounceAngle = -Math.PI / 2 + clamped * (Math.PI * 0.36);
      const speed = Math.min(game.ball.speed * 1.15, game.ball.speed + game.brokenBricks * 2.2);
      game.ball.vx = Math.cos(bounceAngle) * speed;
      game.ball.vy = Math.sin(bounceAngle) * speed;
      game.ball.y = pTop - game.ball.r - 1;
      game.combo = 0;
      sfx.paddle();
    }

    // Rebond solide sur le tronc / pied du sapin (obstacle fixe)
    const tr = game.trunkRect;
    if (tr.w > 0 && tr.h > 0) {
      const closestX = Math.max(tr.x, Math.min(game.ball.x, tr.x + tr.w));
      const closestY = Math.max(tr.y, Math.min(game.ball.y, tr.y + tr.h));
      const dx = game.ball.x - closestX;
      const dy = game.ball.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq <= game.ball.r * game.ball.r) {
        if (Math.abs(dx) > Math.abs(dy)) {
          game.ball.vx = dx >= 0 ? Math.abs(game.ball.vx) : -Math.abs(game.ball.vx);
          game.ball.x = dx >= 0 ? tr.x + tr.w + game.ball.r + 1 : tr.x - game.ball.r - 1;
        } else {
          game.ball.vy = dy >= 0 ? Math.abs(game.ball.vy) : -Math.abs(game.ball.vy);
          game.ball.y = dy >= 0 ? tr.y + tr.h + game.ball.r + 1 : tr.y - game.ball.r - 1;
        }
        if (Math.abs(game.ball.vy) < 90) {
          game.ball.vy = game.ball.vy < 0 ? -110 : 110;
        }
        sfx.wall();
      }
    }

    // Collisions avec les briques du sapin
    for (const b of game.bricks) {
      if (!b.alive) continue;
      const closestX = Math.max(b.x, Math.min(game.ball.x, b.x + b.w));
      const closestY = Math.max(b.y, Math.min(game.ball.y, b.y + b.h));
      const dx = game.ball.x - closestX;
      const dy = game.ball.y - closestY;
      if (dx * dx + dy * dy <= game.ball.r * game.ball.r) {
        b.alive = false;
        game.brokenBricks++;
        game.combo++;
        spawnBreakParticles(b);
        sfx.brick(game.combo);
        updateHud();

        // Déterminer axe de rebond
        if (Math.abs(dx) > Math.abs(dy)) {
          game.ball.vx = -game.ball.vx;
        } else {
          game.ball.vy = -game.ball.vy;
        }

        // Éviter une trajectoire quasi-horizontale
        if (Math.abs(game.ball.vy) < 90) {
          game.ball.vy = game.ball.vy < 0 ? -110 : 110;
        }

        // Victoire !
        if (game.brokenBricks >= game.totalBricks) {
          handleWin();
        }
        break;
      }
    }

    // Chute sous le paddle
    if (game.ball.y - game.ball.r > H + 10) {
      game.lives -= 1;
      updateHud();
      sfx.loseLife();
      if (game.lives <= 0) {
        game.ended = true;
        if (overOverlay) overOverlay.hidden = false;
      } else {
        resetBallOnPaddle();
      }
    }
  }

  function handleWin() {
    game.ended = true;
    sfx.win();
    if (winOverlay) winOverlay.hidden = false;
    setTimeout(() => {
      stop();
      if (typeof onWinCallback === 'function') {
        onWinCallback();
      }
    }, 1150);
  }

  /* ========================================================================
     Rendu Canvas 2D (Sapin, Cadeaux, Étoile, Drone-Boule doré, Paddle FPV)
     ======================================================================== */
  function drawRoundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawStar(cx, cy, spikes, outerR, innerR) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
  }

  function drawTrunk() {
    const tr = game.trunkRect;
    const im = bSprites.trunk;
    if (im && im.complete && im.naturalWidth > 0) {
      ctx.drawImage(im, tr.x, tr.y, tr.w, tr.h);
      return;
    }
    const grad = ctx.createLinearGradient(tr.x, tr.y, tr.x + tr.w, tr.y);
    grad.addColorStop(0, '#4a2a14');
    grad.addColorStop(0.5, '#7a4722');
    grad.addColorStop(1, '#3e2210');
    drawRoundRect(tr.x, tr.y, tr.w, tr.h, 5);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  function drawBrick(b) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;

    if (b.type === 'star') {
      const im = bSprites.star;
      if (im && im.complete && im.naturalWidth > 0) {
        const size = Math.max(b.w, b.h) * 1.18;
        ctx.drawImage(im, cx - size / 2, cy - size / 2, size, size * (im.naturalHeight / im.naturalWidth));
        return;
      }
      ctx.save();
      ctx.shadowColor = '#ffd54f';
      ctx.shadowBlur = 18;
      drawStar(cx, cy, 5, Math.min(b.w, b.h) * 0.56, Math.min(b.w, b.h) * 0.25);
      ctx.fillStyle = '#f5b942';
      ctx.fill();
      ctx.restore();
      return;
    }

    let spriteKey = 'pine';
    if (b.type === 'gift-red') spriteKey = 'giftRed';
    else if (b.type === 'gift-gold') spriteKey = 'giftGold';
    else if (b.deco === 'bauble-red') spriteKey = 'red';
    else if (b.deco === 'bauble-blue') spriteKey = 'blue';
    else if (b.deco === 'bauble-gold' || b.deco === 'gift-mini') spriteKey = 'stripe';
    else if (b.deco === 'snowflake') spriteKey = 'snow';

    const im = bSprites[spriteKey];
    if (im && im.complete && im.naturalWidth > 0) {
      ctx.drawImage(im, b.x - 1, b.y - 1, b.w + 2, b.h + 2);
      return;
    }

    drawRoundRect(b.x, b.y, b.w, b.h, 5);
    ctx.fillStyle = b.type.startsWith('gift') ? '#d92638' : '#2d7a42';
    ctx.fill();
  }

  function drawDroneBall() {
    for (const t of game.trail) {
      if (t.life <= 0) continue;
      ctx.beginPath();
      ctx.arc(t.x, t.y, Math.max(1.5, game.ball.r * 0.55 * t.life), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 215, 102, ${t.life * 0.45})`;
      ctx.fill();
    }

    const bx = game.ball.x;
    const by = game.ball.y;
    const r = game.ball.r;
    const im = bSprites.ball;

    if (im && im.complete && im.naturalWidth > 0) {
      const drawW = r * 3.1;
      const drawH = drawW * (im.naturalHeight / im.naturalWidth);
      ctx.save();
      ctx.shadowColor = '#ffd54f';
      ctx.shadowBlur = 14;
      ctx.drawImage(im, bx - drawW / 2, by - drawH * 0.62, drawW, drawH);
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fillStyle = '#f5b942';
    ctx.fill();
  }

  function drawControllerPaddle() {
    const p = game.paddle;
    const im = bSprites.paddle;

    if (im && im.complete && im.naturalWidth > 0) {
      const drawW = p.w * 1.24;
      const drawH = drawW * (im.naturalHeight / im.naturalWidth);
      ctx.drawImage(im, p.x - drawW / 2, p.y - drawH * 0.36, drawW, drawH);
      return;
    }

    drawRoundRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 10);
    ctx.fillStyle = '#8b572a';
    ctx.fill();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);

    // Fond sapin + guirlandes lumineuses
    const bg = bSprites.bg;
    if (bg && bg.complete && bg.naturalWidth > 0) {
      const scale = Math.max(W / bg.naturalWidth, H / bg.naturalHeight);
      const dw = bg.naturalWidth * scale;
      const dh = bg.naturalHeight * scale;
      ctx.drawImage(bg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    // Neige de fond
    for (const s of game.snow) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(225, 244, 255, ${s.a})`;
      ctx.fill();
    }

    // Tronc du sapin
    drawTrunk();

    // Briques du sapin
    for (const b of game.bricks) {
      if (b.alive) drawBrick(b);
    }

    // Éclats dorés / sapin
    for (const p of game.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.restore();
    }

    // Drone-boule & Manette-paddle
    drawDroneBall();
    drawControllerPaddle();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.032, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    stepPhysics(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  /* ========================================================================
     Contrôles Tactiles & Souris / Clavier
     ======================================================================== */
  function updatePointerX(clientX) {
    const rect = canvas.getBoundingClientRect();
    game.paddle.targetX = clientX - rect.left;
  }

  canvas.addEventListener('pointerdown', (e) => {
    updatePointerX(e.clientX);
    launchBall();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons > 0 || e.pointerType === 'touch' || e.pointerType === 'mouse') {
      updatePointerX(e.clientX);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.key === 'ArrowLeft' || e.key === 'a') game.keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd') game.keys.right = true;
    if (e.key === ' ' || e.key === 'Enter') launchBall();
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a') game.keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd') game.keys.right = false;
  });

  window.addEventListener('resize', () => {
    if (running) resize();
  });

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      resetGameState();
    });
  }

  function resetGameState() {
    game.lives = 3;
    game.ended = false;
    game.particles = [];
    game.trail = [];
    if (overOverlay) overOverlay.hidden = true;
    if (winOverlay) winOverlay.hidden = true;
    resize();
    buildTreeBricks();
    resetBallOnPaddle();
  }

  function start(onWin) {
    onWinCallback = onWin;
    resetGameState();
    running = true;
    lastFrame = performance.now();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  window.ChristmasBreakout = { start, stop, reset: resetGameState };
})();
