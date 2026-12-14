(() => {
  'use strict';

  /* ========================================================================
     1. Configuration des 2 faces & données produits
     ======================================================================== */
  const CONTENDERS = {
    t8l: {
      key: 't8l',
      name: 'RadioMaster T8L ELRS 2.4GHz',
      shortName: 'RADIOMASTER T8L',
      sideLabel: 'FACE • CADEAU GAGNANT',
      subtitle: 'Manette compacte style console • ELRS 2.4GHz',
      accent: '#00f0ff',
      imageSrc: 'assets/radiocommande-radiomaster-t8l-elrs-24ghz.jpg',
      url: 'https://www.lacameraembarquee.fr/radiocommandes-fpv/19416-10362-radiocommande-radiomaster-t8l-elrs-24ghz.html'
    },
    pocket: {
      key: 'pocket',
      name: 'RadioMaster Pocket ELRS 2.4GHz',
      shortName: 'RADIOMASTER POCKET',
      sideLabel: 'PILE • CADEAU GAGNANT',
      subtitle: 'Châssis transparent • Antenne pliable • ELRS 2.4GHz',
      accent: '#ff3b5c',
      imageSrc: 'assets/radiocommande-radiomaster-pocket-elrs-24ghz.jpg',
      url: 'https://www.lacameraembarquee.fr/radiocommandes-fpv/14899-7045-radiocommande-radiomaster-pocket-elrs-24ghz.html'
    }
  };

  const MONTHS_FR = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
  ];

  /* ========================================================================
     2. Références DOM & État (tirage unique verrouillé dans localStorage)
     ======================================================================== */
  const dom = {
    viewGame: document.getElementById('view-game'),
    viewFlip: document.getElementById('view-flip'),
    viewWinner: document.getElementById('view-winner'),
    viewRunner: document.getElementById('view-runner'),
    openRunnerBtn: document.getElementById('open-runner-btn'),
    useStoredTokenBtn: document.getElementById('use-stored-token-btn'),
    storedTokenLabel: document.getElementById('stored-token-label'),
    runnerBestHint: document.getElementById('runner-best-hint'),
    devRunnerWinBtn: document.getElementById('dev-runner-win-btn'),
    devSkipBtn: document.getElementById('dev-skip-btn'),
    devResetFlipBtn: document.getElementById('dev-reset-flip-btn'),
    arena: document.getElementById('arena'),
    coinTrigger: document.getElementById('coin-trigger'),
    coinScene: document.getElementById('coin-scene'),
    coin: document.getElementById('coin'),
    coinShadow: document.getElementById('coin-shadow'),
    imgT8L: document.getElementById('img-t8l'),
    imgPocket: document.getElementById('img-pocket'),
    statusBar: document.getElementById('status-bar'),
    flipBtn: document.getElementById('flip-btn'),
    flipBtnLabel: document.getElementById('flip-btn-label'),
    flipBtnSub: document.getElementById('flip-btn-sub'),
    winnerHeroWrap: document.getElementById('winner-hero-wrap'),
    winnerHeroImg: document.getElementById('winner-hero-img'),
    winnerPlaqueName: document.getElementById('winner-plaque-name'),
    winnerPlaqueSub: document.getElementById('winner-plaque-sub'),
    winnerDatePill: document.getElementById('winner-date-pill'),
    productCta: document.getElementById('product-cta'),
    saveBtn: document.getElementById('save-btn'),
    devResetBtn: document.getElementById('dev-reset-btn'),
    oneShotDialog: document.getElementById('one-shot-dialog'),
    oneShotConfirmBtn: document.getElementById('one-shot-confirm-btn'),
    historyDialog: document.getElementById('history-dialog'),
    historySummary: document.getElementById('history-summary'),
    historyList: document.getElementById('history-list'),
    historyCloseBtn: document.getElementById('history-close-btn'),
    toast: document.getElementById('toast'),
    snowCanvas: document.getElementById('snow-canvas'),
    confettiCanvas: document.getElementById('confetti-canvas')
  };

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STORAGE_LOCK_KEY = 'fpv_santa_locked_result_v1';
  const STORAGE_GAME_UNLOCKED_KEY = 'fpv_santa_game_unlocked_v1';
  const STORAGE_HISTORY_KEY = 'fpv_santa_history_v1';
  const STORAGE_TOKENS_KEY = 'fpv_santa_tokens_v1';

  // URL du Cloudflare Worker anti-triche (Cloudflare KV)
  const API_BASE_URL = 'https://santa-game-api.tormento-jg.workers.dev';

  const urlParams = new URLSearchParams(window.location.search);
  const GAME_CODE = (urlParams.get('code') || 'santa-2026').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'santa-2026';
  const isLocalHost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.protocol === 'file:';
  const isDevMode = isLocalHost || urlParams.has('dev');

  // Client API anti-triche Cloudflare Worker (no-op propre si API_BASE_URL est vide)
  const serverApi = {
    enabled: Boolean(API_BASE_URL),

    async getState() {
      if (!this.enabled) return null;
      const res = await fetch(`${API_BASE_URL}/api/state?code=${encodeURIComponent(GAME_CODE)}`, {
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('API state error');
      return res.json();
    },

    async post(endpoint, payload = {}) {
      if (!this.enabled) return null;
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: GAME_CODE, ...payload })
      });
      if (!res.ok) throw new Error(`API ${endpoint} error`);
      return res.json();
    }
  };

  const state = {
    isFlipping: false,
    isLocked: false,
    usedReflipToken: false,
    tokensAvailable: 0,
    currentRotationY: 0,
    lastResult: null, // { contender, timestamp, dateLabel }
    toastTimer: null,
    cutoutCache: {} // { t8l: { dataUrl, canvas }, pocket: ... }
  };

  try {
    state.tokensAvailable = Math.max(0, parseInt(localStorage.getItem(STORAGE_TOKENS_KEY) || '0', 10) || 0);
  } catch {
    state.tokensAvailable = 0;
  }

  function setTokensAvailable(count) {
    state.tokensAvailable = Math.max(0, Math.floor(count || 0));
    try {
      localStorage.setItem(STORAGE_TOKENS_KEY, String(state.tokensAvailable));
    } catch {
      // Ignore
    }
    syncTokenBannerUI();
  }

  function syncTokenBannerUI() {
    if (!dom.useStoredTokenBtn || !dom.storedTokenLabel) return;
    if (state.tokensAvailable > 0) {
      dom.useStoredTokenBtn.hidden = false;
      const plural = state.tokensAvailable > 1 ? 'JETONS EN STOCK' : 'JETON EN STOCK';
      dom.storedTokenLabel.textContent = `★ RELANCER LA PIÈCE (${state.tokensAvailable} ${plural})`;
    } else {
      dom.useStoredTokenBtn.hidden = true;
    }
  }

  /* ========================================================================
     2b. Historique caché des tirages (5 taps sur SECRET SANTA 2026)
     ======================================================================== */
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function appendHistory(contender, timestamp, viaToken) {
    const list = loadHistory();
    list.push({
      index: list.length + 1,
      winnerKey: contender.key,
      shortName: contender.shortName,
      timestamp,
      viaToken: Boolean(viaToken)
    });
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(list));
    } catch {
      // Ignore
    }
  }

  function openSecretHistory() {
    const dlg = dom.historyDialog;
    if (!dlg || !dom.historyList || !dom.historySummary) return;

    const list = loadHistory();
    const countT8L = list.filter((x) => x.winnerKey === 't8l').length;
    const countPocket = list.filter((x) => x.winnerKey === 'pocket').length;
    dom.historySummary.textContent = `TOTAL: ${list.length} • T8L: ${countT8L} • POCKET: ${countPocket}`;

    dom.historyList.innerHTML = '';
    if (list.length === 0) {
      const li = document.createElement('li');
      li.className = 'history-empty';
      li.textContent = 'Aucun tirage enregistré pour le moment.';
      dom.historyList.appendChild(li);
    } else {
      [...list].reverse().forEach((entry) => {
        const li = document.createElement('li');
        li.className = `history-item is-${entry.winnerKey}`;

        const main = document.createElement('div');
        main.className = 'history-item-main';

        const name = document.createElement('span');
        name.className = 'history-item-name';
        name.textContent = `#${entry.index} — ${entry.shortName}`;

        const time = document.createElement('span');
        time.className = 'history-item-time';
        time.textContent = entry.timestamp;

        main.appendChild(name);
        main.appendChild(time);
        li.appendChild(main);

        if (entry.viaToken) {
          const tag = document.createElement('span');
          tag.className = 'history-tag';
          tag.textContent = '★ JETON';
          li.appendChild(tag);
        }

        dom.historyList.appendChild(li);
      });
    }

    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  if (dom.historyCloseBtn && dom.historyDialog) {
    dom.historyCloseBtn.addEventListener('click', () => {
      if (typeof dom.historyDialog.close === 'function') dom.historyDialog.close();
      else dom.historyDialog.removeAttribute('open');
    });
  }

  // Déclencheur secret : 5 taps rapides sur la bannière "SECRET SANTA 2026"
  let secretTapCount = 0;
  let secretTapTimer = null;
  document.querySelectorAll('.season-banner-img').forEach((banner) => {
    banner.addEventListener('click', () => {
      secretTapCount += 1;
      if (secretTapTimer) clearTimeout(secretTapTimer);
      if (secretTapCount >= 5) {
        secretTapCount = 0;
        openSecretHistory();
      } else {
        secretTapTimer = setTimeout(() => {
          secretTapCount = 0;
        }, 1400);
      }
    });
  });

  window.showSecretHistory = openSecretHistory;

  /* ========================================================================
     3. Fallback images + Détourage automatique du fond blanc (flood-fill bords)
     ======================================================================== */
  function attachImageFallback(imgEl) {
    const showFallback = () => {
      imgEl.hidden = true;
      const fallback = imgEl.nextElementSibling;
      if (fallback) fallback.hidden = false;
    };
    imgEl.addEventListener('error', showFallback);
    if (imgEl.complete && imgEl.naturalWidth === 0) {
      showFallback();
    }
  }

  attachImageFallback(dom.imgT8L);
  attachImageFallback(dom.imgPocket);

  // Appliquer automatiquement le détourage transparent sur les 2 faces de la pièce métallique
  async function applyCoinCutouts() {
    for (const [key, imgEl] of [['t8l', dom.imgT8L], ['pocket', dom.imgPocket]]) {
      if (!imgEl) continue;
      const cutout = await getCutoutForContender(CONTENDERS[key]);
      if (cutout) {
        imgEl.src = cutout.dataUrl;
      } else if (imgEl.parentElement) {
        imgEl.parentElement.classList.add('is-white-fallback');
      }
    }
  }
  applyCoinCutouts();

  function loadImageForCanvas(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  // Détoure proprement uniquement le fond blanc extérieur via flood-fill depuis les 4 bords
  async function getCutoutForContender(contender) {
    if (state.cutoutCache[contender.key]) {
      return state.cutoutCache[contender.key];
    }

    const imgEl = contender.key === 't8l' ? dom.imgT8L : dom.imgPocket;
    let source = imgEl && imgEl.complete && imgEl.naturalWidth > 0 ? imgEl : null;
    if (!source) {
      source = await loadImageForCanvas(contender.imageSrc);
    }
    if (!source) return null;

    try {
      const w = source.naturalWidth;
      const h = source.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      ctx.drawImage(source, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const isBgPixel = (idx4) => {
        const r = data[idx4];
        const g = data[idx4 + 1];
        const b = data[idx4 + 2];
        return r > 236 && g > 236 && b > 236;
      };

      const enqueue = (x, y) => {
        const pos = y * w + x;
        if (visited[pos]) return;
        if (!isBgPixel(pos * 4)) return;
        visited[pos] = 1;
        queue[tail++] = pos;
      };

      // Amorcer depuis tous les pixels du périmètre
      for (let x = 0; x < w; x++) {
        enqueue(x, 0);
        enqueue(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        enqueue(0, y);
        enqueue(w - 1, y);
      }

      while (head < tail) {
        const pos = queue[head++];
        const x = pos % w;
        const y = (pos - x) / w;
        data[pos * 4 + 3] = 0;

        if (x > 0) enqueue(x - 1, y);
        if (x < w - 1) enqueue(x + 1, y);
        if (y > 0) enqueue(x, y - 1);
        if (y < h - 1) enqueue(x, y + 1);
      }

      // Adoucir les pixels de bordure quasi-blancs adjacents au fond transparent
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const pos = y * w + x;
          if (visited[pos]) continue;
          const idx4 = pos * 4;
          const r = data[idx4];
          const g = data[idx4 + 1];
          const b = data[idx4 + 2];
          if (r > 215 && g > 215 && b > 215) {
            if (visited[pos - 1] || visited[pos + 1] || visited[pos - w] || visited[pos + w]) {
              data[idx4 + 3] = Math.round(data[idx4 + 3] * 0.35);
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      const result = { canvas, dataUrl: canvas.toDataURL('image/png') };
      state.cutoutCache[contender.key] = result;
      return result;
    } catch {
      // Sécurité canvas (ex. ouverture en file://) : fallback propre
      return null;
    }
  }

  /* ========================================================================
     4. Synthétiseur Web Audio API (toujours activé, zéro fichier MP3)
     ======================================================================== */
  const audio = {
    ctx: null,

    ensureContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    playArmBeeps() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [1046.5, 1318.5, 1568.0];

      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.065);

        gain.gain.setValueAtTime(0.0001, now + i * 0.065);
        gain.gain.exponentialRampToValueAtTime(0.11, now + i * 0.065 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.058);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.065);
        osc.stop(now + i * 0.065 + 0.062);
      });
    },

    playSpinWhir(durationSec) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + 0.14;
      const dur = Math.max(0.35, durationSec - 0.25);

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + dur * 0.48);
      osc.frequency.exponentialRampToValueAtTime(190, now + dur);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(650, now);
      filter.frequency.exponentialRampToValueAtTime(1600, now + dur * 0.5);
      filter.frequency.exponentialRampToValueAtTime(500, now + dur);
      filter.Q.value = 3.2;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + dur * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.032, now + dur * 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + dur + 0.02);
    },

    playVictoryFanfare() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const thudOsc = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thudOsc.type = 'sine';
      thudOsc.frequency.setValueAtTime(135, now);
      thudOsc.frequency.exponentialRampToValueAtTime(48, now + 0.12);
      thudGain.gain.setValueAtTime(0.16, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      thudOsc.connect(thudGain);
      thudGain.connect(ctx.destination);
      thudOsc.start(now);
      thudOsc.stop(now + 0.14);

      const fanfare = [
        { freq: 880, start: 0.05, len: 0.09 },
        { freq: 1174.66, start: 0.14, len: 0.09 },
        { freq: 1760, start: 0.23, len: 0.24 }
      ];
      fanfare.forEach(({ freq, start, len }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(0.12, now + start + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + len);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + len + 0.02);
      });
    }
  };

  /* ========================================================================
     5. Utilitaires (Crypto RNG, Horodatage, Toast)
     ======================================================================== */
  function pickCryptoCoinSide() {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return (buf[0] & 1) === 0 ? 't8l' : 'pocket';
  }

  function pickCryptoIndex(length) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return buf[0] % length;
  }

  function formatTimestamp(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} — ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatFrenchDateLabel(date) {
    return `Tirage Secret Santa • ${date.getDate()} ${MONTHS_FR[date.getMonth()]} ${date.getFullYear()}`;
  }

  function showToast(message) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    void dom.toast.offsetWidth;
    dom.toast.classList.add('is-visible');

    state.toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
      setTimeout(() => {
        dom.toast.hidden = true;
      }, 240);
    }, 2400);
  }

  /* ========================================================================
     6. Animation 3D réaliste + Transition vers l'écran de victoire verrouillé
     ======================================================================== */
  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function computeBounceOffset(t) {
    if (t < 0.84) return 0;
    const local = (t - 0.84) / 0.16;
    return -Math.abs(Math.sin(local * Math.PI)) * 12 * (1 - local * 0.55);
  }

  async function flipCoin() {
    if (state.isFlipping || state.isLocked) return;
    state.isFlipping = true;

    dom.flipBtn.disabled = true;
    dom.coinTrigger.disabled = true;
    dom.flipBtnLabel.textContent = 'ROTATION EN COURS...';
    dom.flipBtnSub.textContent = 'ELRS 2.4GHz • ACQUISITION CIBLE';
    dom.arena.classList.add('is-spinning');
    dom.statusBar.classList.add('is-spinning');
    dom.statusBar.textContent = '[ STATUS: SPINNING • ACQUIRING TARGET... ]';

    let winnerKey = null;
    let serverMeta = null;

    if (serverApi.enabled) {
      try {
        const data = await serverApi.post('/api/flip');
        if (data && data.ok && data.result && CONTENDERS[data.result.winnerKey]) {
          winnerKey = data.result.winnerKey;
          serverMeta = {
            timestamp: data.result.timestamp,
            dateLabel: data.result.dateLabel,
            history: data.state ? data.state.history : null
          };
          if (data.alreadyLocked) {
            // Anti-triche : déjà tiré côté serveur
            state.isFlipping = false;
            if (serverMeta.history) {
              try { localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(serverMeta.history)); } catch {}
            }
            showToast('TIRAGE DÉJÀ VERROUILLÉ CÔTÉ SERVEUR');
            showWinnerScreen(CONTENDERS[winnerKey], serverMeta.timestamp, serverMeta.dateLabel, false);
            return;
          }
        }
      } catch {
        // Si erreur réseau, on bloque proprement pour ne pas désynchroniser
        state.isFlipping = false;
        dom.flipBtn.disabled = false;
        dom.coinTrigger.disabled = false;
        dom.arena.classList.remove('is-spinning');
        dom.statusBar.classList.remove('is-spinning');
        dom.statusBar.textContent = '[ ERREUR RÉSEAU • RÉESSAYE ]';
        dom.flipBtnLabel.textContent = 'LANCER LE COIN FLIP';
        dom.flipBtnSub.textContent = '⚠ ARMER & TOURNER LA PIÈCE ⚠';
        showToast('CONNEXION SERVEUR REQUISE');
        return;
      }
    }

    if (!winnerKey) {
      winnerKey = pickCryptoCoinSide();
    }

    const contender = CONTENDERS[winnerKey];
    const reduced = reducedMotionQuery.matches;

    // Pré-détourer l'image gagnante pendant la rotation pour un affichage instantané
    getCutoutForContender(contender);

    const durationMs = reduced ? 480 : 1950;
    audio.playArmBeeps();
    if (!reduced) {
      audio.playSpinWhir(durationMs / 1000);
    }

    const targetMod = winnerKey === 't8l' ? 0 : 180;
    const currentMod = ((state.currentRotationY % 360) + 360) % 360;
    const deltaToTarget = (targetMod - currentMod + 360) % 360;
    const extraSpins = reduced ? 1 : 6 + pickCryptoIndex(2);
    const startRotY = state.currentRotationY;
    const endRotY = startRotY + extraSpins * 360 + deltaToTarget;

    const startTime = performance.now();

    function animate(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);

      const rotProgress = easeOutQuint(t);
      const rotY = startRotY + (endRotY - startRotY) * rotProgress;

      if (reduced) {
        dom.coin.style.transform = `rotateY(${rotY}deg)`;
        dom.coinScene.style.transform = 'translateY(0px) scale(1)';
        dom.coinShadow.style.transform = 'scale(1)';
        dom.coinShadow.style.opacity = '1';
      } else {
        const wobbleX = Math.sin(t * Math.PI) * 18;
        let lift = 0;
        if (t < 0.84) {
          const arcT = t / 0.84;
          lift = -Math.sin(arcT * Math.PI) * 64;
        } else {
          lift = computeBounceOffset(t);
        }

        const heightRatio = Math.min(1, Math.abs(lift) / 64);
        const scale = 1 + heightRatio * 0.22;
        const shadowScale = 1 - heightRatio * 0.48;
        const shadowOpacity = 1 - heightRatio * 0.62;

        dom.coin.style.transform = `rotateX(${wobbleX}deg) rotateY(${rotY}deg)`;
        dom.coinScene.style.transform = `translateY(${lift}px) scale(${scale})`;
        dom.coinShadow.style.transform = `scale(${shadowScale})`;
        dom.coinShadow.style.opacity = String(shadowOpacity);
      }

      if (t < 1) {
        requestAnimationFrame(animate);
      } else {
        state.currentRotationY = endRotY;
        dom.coin.style.transform = `rotateY(${endRotY}deg)`;
        dom.coinScene.style.transform = 'translateY(0px) scale(1)';
        dom.coinShadow.style.transform = 'scale(1)';
        dom.coinShadow.style.opacity = '1';

        onFlipComplete(contender, serverMeta);
      }
    }

    requestAnimationFrame(animate);
  }

  async function showWinnerScreen(contender, timestamp, dateLabel, animateEntrance) {
    state.isLocked = true;
    state.lastResult = { contender, timestamp, dateLabel };

    dom.winnerPlaqueName.textContent = contender.shortName;
    dom.winnerPlaqueSub.textContent = contender.sideLabel;
    dom.winnerDatePill.textContent = dateLabel;
    dom.productCta.href = contender.url;
    dom.winnerHeroImg.alt = contender.name;

    // Appliquer le détourage transparent (ou fallback médaillon si indisponible)
    const cutout = await getCutoutForContender(contender);
    if (cutout) {
      dom.winnerHeroImg.src = cutout.dataUrl;
      dom.winnerHeroWrap.classList.remove('is-fallback-medallion');
    } else {
      dom.winnerHeroImg.src = contender.imageSrc;
      dom.winnerHeroWrap.classList.add('is-fallback-medallion');
    }

    if (dom.viewGame) dom.viewGame.hidden = true;
    if (dom.viewRunner) dom.viewRunner.hidden = true;
    dom.viewFlip.hidden = true;
    dom.viewWinner.hidden = false;
    dom.viewWinner.classList.toggle('is-entering', Boolean(animateEntrance));

    if (dom.runnerBestHint && window.ChristmasRunner) {
      const best = window.ChristmasRunner.getBestScore();
      dom.runnerBestHint.textContent = best > 0
        ? `Gagne le défi Drone pour 1 relance • Record : ${best} pts`
        : 'Gagne le défi Drone Runner pour 1 jeton de relance';
    }
    syncTokenBannerUI();
  }

  function openRunnerChallenge() {
    if (!dom.viewRunner || !window.ChristmasRunner) return;
    if (dom.viewGame) dom.viewGame.hidden = true;
    dom.viewFlip.hidden = true;
    dom.viewWinner.hidden = true;
    dom.viewRunner.hidden = false;

    window.ChristmasRunner.start({
      onTokenEarned: (score) => {
        setTokensAvailable(state.tokensAvailable + 1);
        if (serverApi.enabled) {
          serverApi.post('/api/token', { score }).catch(() => {});
        }
      },
      onClaimToken: grantReflipToken,
      onExit: () => {
        dom.viewRunner.hidden = true;
        if (state.lastResult) {
          showWinnerScreen(
            state.lastResult.contender,
            state.lastResult.timestamp,
            state.lastResult.dateLabel,
            false
          );
        } else {
          dom.viewFlip.hidden = false;
        }
      }
    });
  }

  function grantReflipToken() {
    if (state.tokensAvailable > 0) {
      setTokensAvailable(state.tokensAvailable - 1);
    }
    try {
      localStorage.removeItem(STORAGE_LOCK_KEY);
      localStorage.setItem(STORAGE_GAME_UNLOCKED_KEY, '1');
    } catch {
      // Ignore
    }

    state.isLocked = false;
    state.usedReflipToken = true;
    state.lastResult = null;
    state.currentRotationY = 0;

    dom.coin.style.transform = 'rotateY(0deg)';
    dom.coinScene.style.transform = 'translateY(0px) scale(1)';
    dom.coinShadow.style.transform = 'scale(1)';
    dom.coinShadow.style.opacity = '1';

    dom.arena.classList.remove('is-spinning', 'is-locked');
    dom.statusBar.classList.remove('is-spinning');
    dom.statusBar.textContent = '[ STATUS: JETON ACTIF • PRÊT AU RELANCER ]';

    dom.coinTrigger.disabled = false;
    dom.flipBtn.disabled = false;
    dom.flipBtnLabel.textContent = 'LANCER LE COIN FLIP';
    dom.flipBtnSub.textContent = '★ JETON DE RELANCE ACTIVÉ ★';

    if (dom.viewRunner) dom.viewRunner.hidden = true;
    if (dom.viewGame) dom.viewGame.hidden = true;
    dom.viewWinner.hidden = true;
    dom.viewFlip.hidden = false;

    showOneShotWarning();
    showToast('JETON UTILISÉ — NOUVEAU TIRAGE ! ★');
  }

  if (dom.openRunnerBtn) {
    dom.openRunnerBtn.addEventListener('click', openRunnerChallenge);
  }
  if (dom.useStoredTokenBtn) {
    dom.useStoredTokenBtn.addEventListener('click', () => {
      if (state.tokensAvailable > 0) {
        grantReflipToken();
      }
    });
  }

  function showOneShotWarning() {
    const dlg = dom.oneShotDialog;
    if (!dlg) return;
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  if (dom.oneShotConfirmBtn && dom.oneShotDialog) {
    dom.oneShotConfirmBtn.addEventListener('click', () => {
      if (typeof dom.oneShotDialog.close === 'function') {
        dom.oneShotDialog.close();
      } else {
        dom.oneShotDialog.removeAttribute('open');
      }
      audio.playArmBeeps();
    });
  }

  function unlockCoinFlip(silent = false) {
    if (serverApi.enabled && !silent) {
      serverApi.post('/api/unlock').catch(() => {});
    }
    try {
      localStorage.setItem(STORAGE_GAME_UNLOCKED_KEY, '1');
    } catch {
      // Ignore
    }
    if (window.ChristmasBreakout) {
      window.ChristmasBreakout.stop();
    }
    if (dom.viewGame) dom.viewGame.hidden = true;
    dom.viewWinner.hidden = true;
    dom.viewFlip.hidden = false;
    showOneShotWarning();
    if (!silent) {
      showToast('PILE OU FACE DÉBLOQUÉ ! 🔑');
    }
  }

  function startBreakoutGate() {
    if (dom.viewGame) dom.viewGame.hidden = false;
    dom.viewFlip.hidden = true;
    dom.viewWinner.hidden = true;
    if (window.ChristmasBreakout) {
      window.ChristmasBreakout.start(() => unlockCoinFlip(false));
    }
  }

  function saveLockedResult(contender, timestamp, dateLabel) {
    try {
      localStorage.setItem(
        STORAGE_LOCK_KEY,
        JSON.stringify({ winnerKey: contender.key, timestamp, dateLabel })
      );
    } catch {
      // Ignore
    }
  }

  async function restoreLockedResult() {
    if (urlParams.has('reset')) {
      try {
        localStorage.removeItem(STORAGE_LOCK_KEY);
        localStorage.removeItem(STORAGE_GAME_UNLOCKED_KEY);
      } catch {
        // Ignore
      }
      urlParams.delete('reset');
      const nextSearch = urlParams.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      startBreakoutGate();
      return;
    }

    // Priorité absolue à l'état serveur anti-triche si le Worker Cloudflare est configuré
    if (serverApi.enabled) {
      try {
        const resp = await serverApi.getState();
        if (resp && resp.ok && resp.state) {
          const s = resp.state;
          if (Array.isArray(s.history)) {
            try { localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(s.history)); } catch {}
          }
          setTokensAvailable(s.tokensAvailable || 0);
          if (s.lockedResult && CONTENDERS[s.lockedResult.winnerKey]) {
            const contender = CONTENDERS[s.lockedResult.winnerKey];
            showWinnerScreen(contender, s.lockedResult.timestamp, s.lockedResult.dateLabel, false);
            return;
          }
          if (s.gameUnlocked) {
            unlockCoinFlip(true);
            return;
          }
          startBreakoutGate();
          return;
        }
      } catch {
        // Fallback local si serveur temporairement injoignable
      }
    }

    try {
      const raw = localStorage.getItem(STORAGE_LOCK_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        const contender = saved && CONTENDERS[saved.winnerKey];
        if (contender && saved.timestamp) {
          const dateLabel = saved.dateLabel || formatFrenchDateLabel(new Date());
          showWinnerScreen(contender, saved.timestamp, dateLabel, false);
          return;
        }
      }

      if (localStorage.getItem(STORAGE_GAME_UNLOCKED_KEY) === '1') {
        unlockCoinFlip(true);
        return;
      }
    } catch {
      // Ignore
    }

    startBreakoutGate();
  }

  function resetSecretSanta() {
    if (state.isFlipping) return;
    try {
      localStorage.removeItem(STORAGE_LOCK_KEY);
      localStorage.removeItem(STORAGE_GAME_UNLOCKED_KEY);
      localStorage.removeItem(STORAGE_TOKENS_KEY);
    } catch {
      // Ignore
    }

    state.isLocked = false;
    state.usedReflipToken = false;
    setTokensAvailable(0);
    state.lastResult = null;
    state.currentRotationY = 0;

    dom.coin.style.transform = 'rotateY(0deg)';
    dom.coinScene.style.transform = 'translateY(0px) scale(1)';
    dom.coinShadow.style.transform = 'scale(1)';
    dom.coinShadow.style.opacity = '1';

    dom.arena.classList.remove('is-spinning', 'is-locked');
    dom.statusBar.classList.remove('is-spinning');
    dom.statusBar.textContent = '[ STATUS: READY • TARGET LOCKED • ARMED ]';

    dom.coinTrigger.disabled = false;
    dom.flipBtn.disabled = false;
    dom.flipBtnLabel.textContent = 'LANCER LE COIN FLIP';
    dom.flipBtnSub.textContent = '⚠ ARMER & TOURNER LA PIÈCE ⚠';

    dom.viewWinner.hidden = true;
    dom.viewWinner.classList.remove('is-entering');
    startBreakoutGate();

    showToast('DEV // RÉINITIALISÉ AU MINI-JEU');
  }

  function onFlipComplete(contender, serverMeta = null) {
    state.isFlipping = false;
    const now = new Date();
    const timestamp = (serverMeta && serverMeta.timestamp) || formatTimestamp(now);
    const dateLabel = (serverMeta && serverMeta.dateLabel) || formatFrenchDateLabel(now);

    audio.playVictoryFanfare();
    if (serverMeta && Array.isArray(serverMeta.history)) {
      try { localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(serverMeta.history)); } catch {}
    } else {
      appendHistory(contender, timestamp, state.usedReflipToken);
    }
    state.usedReflipToken = false;
    saveLockedResult(contender, timestamp, dateLabel);

    setTimeout(() => {
      showWinnerScreen(contender, timestamp, dateLabel, true);
      if (!reducedMotionQuery.matches) {
        launchConfetti('#f5b942');
      }
    }, 320);
  }

  if (isDevMode) {
    if (dom.devResetBtn) {
      dom.devResetBtn.hidden = false;
      dom.devResetBtn.addEventListener('click', resetSecretSanta);
    }
    if (dom.devResetFlipBtn) {
      dom.devResetFlipBtn.hidden = false;
      dom.devResetFlipBtn.addEventListener('click', resetSecretSanta);
    }
    if (dom.devSkipBtn) {
      dom.devSkipBtn.hidden = false;
      dom.devSkipBtn.addEventListener('click', () => unlockCoinFlip(false));
    }
    if (dom.devRunnerWinBtn) {
      dom.devRunnerWinBtn.hidden = false;
      dom.devRunnerWinBtn.addEventListener('click', () => {
        if (window.ChristmasRunner) window.ChristmasRunner.triggerDevWin();
      });
    }
  }
  window.resetSecretSanta = resetSecretSanta;
  window.unlockCoinFlip = () => unlockCoinFlip(false);

  restoreLockedResult();

  dom.flipBtn.addEventListener('click', flipCoin);
  dom.coinTrigger.addEventListener('click', flipCoin);

  /* ========================================================================
     7. Flocons de neige discrets en arrière-plan
     ======================================================================== */
  const snow = {
    flakes: [],

    init() {
      const canvas = dom.snowCanvas;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      resize();
      window.addEventListener('resize', resize);

      const count = Math.min(32, Math.max(16, Math.floor(window.innerWidth / 18)));
      this.flakes = Array.from({ length: count }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: 1 + Math.random() * 1.8,
        vy: 0.24 + Math.random() * 0.5,
        vx: (Math.random() - 0.5) * 0.25,
        alpha: 0.14 + Math.random() * 0.24
      }));

      const render = () => {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        if (reducedMotionQuery.matches) return;

        for (const f of this.flakes) {
          f.y += f.vy;
          f.x += f.vx;
          if (f.y > window.innerHeight + 6) {
            f.y = -6;
            f.x = Math.random() * window.innerWidth;
          }
          if (f.x < -6) f.x = window.innerWidth + 6;
          if (f.x > window.innerWidth + 6) f.x = -6;

          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(215, 244, 255, ${f.alpha})`;
          ctx.fill();
        }
        requestAnimationFrame(render);
      };

      if (!reducedMotionQuery.matches) {
        render();
      }
    }
  };

  snow.init();

  /* ========================================================================
     8. Confettis festifs à la victoire
     ======================================================================== */
  let confettiParticles = [];
  let confettiRaf = null;

  function launchConfetti(primaryAccent) {
    const canvas = dom.confettiCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const originX = window.innerWidth / 2;
    const originY = window.innerHeight * 0.36;
    const palette = [primaryAccent, '#00f0ff', '#ff3b5c', '#00e676', '#fff2c2'];

    confettiParticles = Array.from({ length: 64 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.4 + Math.random() * 6.4;
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.2,
        w: 5 + Math.random() * 5,
        h: 3 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.24,
        color: palette[Math.floor(Math.random() * palette.length)],
        life: 1
      };
    });

    if (confettiRaf) cancelAnimationFrame(confettiRaf);

    const step = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = 0;

      for (const p of confettiParticles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.13;
        p.vx *= 0.985;
        p.rot += p.vrot;
        p.life -= 0.012;

        if (p.life > 0) {
          alive++;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      if (alive > 0) {
        confettiRaf = requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        confettiRaf = null;
      }
    };

    confettiRaf = requestAnimationFrame(step);
  }

  /* ========================================================================
     9. Génération de la carte PNG (1080×1350) + Web Share API / Téléchargement
     ======================================================================== */
  function drawRoundedRect(ctx, x, y, w, h, r) {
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

  async function generateProofPngBlob(result) {
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');

    const { contender, timestamp, dateLabel } = result;

    // 1. Fond sombre + halo doré de victoire
    const bgGrad = ctx.createRadialGradient(W / 2, 560, 40, W / 2, 560, 720);
    bgGrad.addColorStop(0, '#2c2414');
    bgGrad.addColorStop(0.38, '#0c1522');
    bgGrad.addColorStop(1, '#05080e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Grille subtile
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.055)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 54) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 54) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 3. Cadre biseauté HUD
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.32)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 42, 42, W - 84, H - 84, 24);
    ctx.stroke();

    // 4. En-tête C'EST GAGNÉ !
    ctx.textAlign = 'center';
    drawRoundedRect(ctx, W / 2 - 190, 92, 380, 50, 12);
    ctx.fillStyle = '#0f1824';
    ctx.fill();
    ctx.strokeStyle = '#f5b942';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = '800 24px "Orbitron", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('SECRET SANTA 2026', W / 2, 125);

    ctx.font = '900 72px "Orbitron", sans-serif';
    ctx.fillStyle = '#fff6dc';
    ctx.fillText("C'EST GAGNÉ ! 🏆", W / 2, 238);

    ctx.font = '700 28px "Orbitron", sans-serif';
    ctx.fillStyle = '#cbeeff';
    ctx.fillText('LE SECRET SANTA A TRANCHÉ :', W / 2, 294);

    // 5. Radar doré + Podium + Manette détourée
    const cx = W / 2;
    const cy = 595;

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 285, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 185, 66, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 232, 0, Math.PI * 2);
    ctx.stroke();

    // Podium doré
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, 725, 185, 36, 0, 0, Math.PI * 2);
    const podGrad = ctx.createRadialGradient(cx, 715, 20, cx, 725, 190);
    podGrad.addColorStop(0, '#fff5c8');
    podGrad.addColorStop(0.5, '#f5b942');
    podGrad.addColorStop(1, '#5a3a08');
    ctx.fillStyle = podGrad;
    ctx.fill();
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    // Photo gagnante détourée (ou médaillon propre en fallback)
    const cutout = await getCutoutForContender(contender);
    if (cutout) {
      const maxDim = 380;
      const ratio = Math.min(maxDim / cutout.canvas.width, maxDim / cutout.canvas.height);
      const drawW = cutout.canvas.width * ratio;
      const drawH = cutout.canvas.height * ratio;
      ctx.drawImage(cutout.canvas, cx - drawW / 2, 540 - drawH / 2, drawW, drawH);
    } else {
      const photo = await loadImageForCanvas(contender.imageSrc);
      if (photo) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, 540, 175, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.clip();
        const maxDim = 290;
        const ratio = Math.min(maxDim / photo.naturalWidth, maxDim / photo.naturalHeight);
        const drawW = photo.naturalWidth * ratio;
        const drawH = photo.naturalHeight * ratio;
        ctx.drawImage(photo, cx - drawW / 2, 540 - drawH / 2, drawW, drawH);
        ctx.restore();
      }
    }

    // 6. Plaque nom du gagnant
    drawRoundedRect(ctx, cx - 320, 770, 640, 146, 18);
    ctx.fillStyle = 'rgba(11, 18, 28, 0.96)';
    ctx.fill();
    ctx.strokeStyle = '#f5b942';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = '900 48px "Orbitron", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(contender.shortName, cx, 836);

    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillStyle = '#9ed9f0';
    ctx.fillText(contender.sideLabel, cx, 886);

    // 7. Date & horodatage de preuve
    drawRoundedRect(ctx, cx - 340, 976, 680, 66, 14);
    ctx.fillStyle = 'rgba(13, 21, 33, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147, 172, 198, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '600 26px "JetBrains Mono", monospace';
    ctx.fillStyle = '#dce9f7';
    ctx.fillText(dateLabel, cx, 1018);

    // Cartouche horodatage précis en bas
    drawRoundedRect(ctx, 110, 1110, W - 220, 130, 16);
    ctx.fillStyle = 'rgba(10, 16, 26, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillStyle = '#8ea3bc';
    ctx.fillText('PREUVE HORODATÉE', 148, 1156);
    ctx.font = '700 32px "JetBrains Mono", monospace';
    ctx.fillStyle = '#eaf4ff';
    ctx.fillText(timestamp, 148, 1204);

    ctx.textAlign = 'right';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillStyle = '#8ea3bc';
    ctx.fillText('TIRAGE UNIQUE VERROUILLÉ', W - 148, 1156);
    ctx.font = '700 22px "Orbitron", sans-serif';
    ctx.fillStyle = '#00e676';
    ctx.fillText('CRYPTO RNG 50/50 ✓', W - 148, 1202);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Échec génération PNG'));
      }, 'image/png');
    });
  }

  function triggerPngDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function handleSaveProof() {
    if (!state.lastResult) return;

    const btn = dom.saveBtn;
    btn.disabled = true;

    try {
      const blob = await generateProofPngBlob(state.lastResult);
      const filename = 'secret-santa-fpv.png';
      const file = new File([blob], filename, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'Secret Santa 2026 — Résultat',
            text: `C'EST GAGNÉ ! ${state.lastResult.contender.name} (${state.lastResult.timestamp})`
          });
          showToast('RÉSULTAT PARTAGÉ ✓');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      triggerPngDownload(blob, filename);
      showToast('CAPTURE ENREGISTRÉE');
    } catch {
      showToast('ERREUR DE CAPTURE');
    } finally {
      btn.disabled = false;
    }
  }

  dom.saveBtn.addEventListener('click', handleSaveProof);
})();
