/**
 * Cloudflare Worker + KV — Backend anti-triche pour Secret Santa 2026
 * Empêche toute triche par vidage de cache / navigation privée / changement d'appareil.
 */

const MONTHS_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key',
  'Cache-Control': 'no-store'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
  });
}

function sanitizeCode(raw) {
  const clean = String(raw || 'santa-2026').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return clean.slice(0, 48) || 'santa-2026';
}

function defaultState() {
  return {
    gameUnlocked: false,
    lockedResult: null,
    tokensAvailable: 0,
    history: [],
    runnerBest: 0
  };
}

function formatParisTimestamp(date) {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const get = (t) => (parts.find((p) => p.type === t) || {}).value || '00';
  const day = get('day');
  const monthIdx = Math.max(0, Math.min(11, parseInt(get('month'), 10) - 1));
  const year = get('year');
  const hour = get('hour');
  const minute = get('minute');

  return {
    timestamp: `${day}/${get('month')}/${year} — ${hour}:${minute}`,
    dateLabel: `Tirage Secret Santa • ${parseInt(day, 10)} ${MONTHS_FR[monthIdx]} ${year}`
  };
}

function cryptoFlipSide() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] & 1) === 0 ? 't8l' : 'pocket';
}

async function getState(env, code) {
  const raw = await env.SANTA_KV.get(`state:${code}`);
  if (!raw) return defaultState();
  try {
    return { ...defaultState(), ...JSON.parse(raw) };
  } catch {
    return defaultState();
  }
}

async function putState(env, code, state) {
  await env.SANTA_KV.put(`state:${code}`, JSON.stringify(state));
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    // GET /api/state?code=...
    if (request.method === 'GET' && path === '/api/state') {
      const code = sanitizeCode(url.searchParams.get('code'));
      const state = await getState(env, code);
      return json({ ok: true, code, state });
    }

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'Method not allowed' }, 405);
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const code = sanitizeCode(body.code || url.searchParams.get('code'));

    // POST /api/unlock — Fin du casse-briques
    if (path === '/api/unlock') {
      const state = await getState(env, code);
      state.gameUnlocked = true;
      await putState(env, code, state);
      return json({ ok: true, state });
    }

    // POST /api/flip — Tirage 50/50 côté serveur (anti-triche)
    if (path === '/api/flip') {
      const state = await getState(env, code);
      state.gameUnlocked = true;

      // Déjà verrouillé et aucun jeton disponible -> renvoie le résultat déjà enregistré
      if (state.lockedResult && state.tokensAvailable <= 0) {
        return json({
          ok: true,
          alreadyLocked: true,
          result: state.lockedResult,
          state
        });
      }

      const viaToken = Boolean(state.lockedResult && state.tokensAvailable > 0);
      if (viaToken) {
        state.tokensAvailable = Math.max(0, state.tokensAvailable - 1);
      }

      const winnerKey = cryptoFlipSide();
      const { timestamp, dateLabel } = formatParisTimestamp(new Date());
      const result = { winnerKey, timestamp, dateLabel, viaToken };

      state.lockedResult = result;
      state.history.push({
        index: state.history.length + 1,
        winnerKey,
        shortName: winnerKey === 't8l' ? 'RADIOMASTER T8L' : 'RADIOMASTER POCKET',
        timestamp,
        viaToken
      });

      await putState(env, code, state);
      return json({ ok: true, alreadyLocked: false, result, state });
    }

    // POST /api/token — Jeton de relance gagné au Temple Run
    if (path === '/api/token') {
      const state = await getState(env, code);
      const score = Math.max(0, Math.floor(Number(body.score) || 0));
      state.tokensAvailable += 1;
      if (score > state.runnerBest) state.runnerBest = score;
      await putState(env, code, state);
      return json({ ok: true, state });
    }

    // POST /api/score — Enregistrement du meilleur score Temple Run
    if (path === '/api/score') {
      const state = await getState(env, code);
      const score = Math.max(0, Math.floor(Number(body.score) || 0));
      if (score > state.runnerBest) {
        state.runnerBest = score;
        await putState(env, code, state);
      }
      return json({ ok: true, state });
    }

    // POST /api/reset — Réinitialisation protégée par clé admin (secret Worker ADMIN_KEY)
    if (path === '/api/reset') {
      const providedKey = request.headers.get('X-Admin-Key') || body.adminKey || '';
      if (!env.ADMIN_KEY || providedKey !== env.ADMIN_KEY) {
        return json({ ok: false, error: 'Unauthorized' }, 403);
      }
      const fresh = defaultState();
      await putState(env, code, fresh);
      return json({ ok: true, state: fresh });
    }

    return json({ ok: false, error: 'Not found' }, 404);
  }
};
