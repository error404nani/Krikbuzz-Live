'use strict';

const config = require('./config');

const cache = {
  fixtures: { data: null, expiresAt: 0 },
  details: new Map(), // fixtureId -> { data, expiresAt }
};

function isConfigured() {
  return Boolean(config.cricketApiKey);
}

async function smFetch(path, params = {}) {
  if (!isConfigured()) {
    throw new Error('Live Cricket API key is not configured.');
  }
  const url = new URL(`${config.cricketApiBaseUrl}${path}`);
  url.searchParams.set('api_token', config.cricketApiKey);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Cricket API returned HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function isLiveStatus(status) {
  const s = String(status || '').toLowerCase();
  if (!s) return false;
  return (
    s.includes('inning') ||
    s.includes('live') ||
    s.includes('stump') ||
    s.includes('lunch') ||
    s.includes('tea') ||
    s.includes('delay') ||
    s.includes('interrupt')
  );
}

function isFinishedStatus(status) {
  const s = String(status || '').toLowerCase();
  return s === 'finished' || s === 'aban.' || s === 'abandoned' || s === 'cancl.' || s === 'cancelled';
}

function normalizeTeam(team) {
  if (!team) return { id: null, name: 'TBC', code: 'TBC', imagePath: null };
  return {
    id: team.id ?? null,
    name: team.name || 'TBC',
    code: team.code || (team.name ? team.name.slice(0, 3).toUpperCase() : 'TBC'),
    imagePath: team.image_path || null,
  };
}

function normalizeRun(run, localId, visitorId, localCode, visitorCode) {
  const teamCode = run.team_id === localId ? localCode : run.team_id === visitorId ? visitorCode : '';
  return {
    inning: Number(run.inning) || 1,
    teamId: run.team_id ?? null,
    teamCode,
    score: Number(run.score) || 0,
    wickets: Number(run.wickets) || 0,
    overs: Number(run.overs) || 0,
    pp1: run.pp1 || null,
  };
}

function normalizeFixtureSummary(fx, fromLiveEndpoint = false) {
  const local = normalizeTeam(fx.localteam);
  const visitor = normalizeTeam(fx.visitorteam);
  const runs = Array.isArray(fx.runs)
    ? fx.runs
        .map((r) => normalizeRun(r, local.id, visitor.id, local.code, visitor.code))
        .sort((a, b) => a.inning - b.inning)
    : [];

  return {
    id: fx.id,
    league: fx.league
      ? { id: fx.league.id, name: fx.league.name, code: fx.league.code, imagePath: fx.league.image_path || null }
      : { id: null, name: 'International', code: 'CRIC', imagePath: null },
    round: fx.round || '',
    type: fx.type || 'T20',
    status: fx.status || 'NS',
    // Note: on Sportmonks v2, `fx.live` means "live coverage enabled", NOT "currently in play"
    isLive: fromLiveEndpoint || isLiveStatus(fx.status),
    startingAt: fx.starting_at || null,
    note: fx.note || '',
    venue: fx.venue ? { name: fx.venue.name || '', city: fx.venue.city || '' } : null,
    localTeam: local,
    visitorTeam: visitor,
    runs,
  };
}

async function getFixtures({ force = false } = {}) {
  const now = Date.now();
  if (!force && cache.fixtures.data && cache.fixtures.expiresAt > now) {
    return cache.fixtures.data;
  }

  const [liveRes, allFixturesRes, leaguesRes] = await Promise.all([
    smFetch('/livescores', { include: 'localteam,visitorteam,league,runs,venue' }).catch(() => ({ data: [] })),
    smFetch('/fixtures', {
      include: 'localteam,visitorteam,league,runs,venue',
      sort: '-starting_at',
      per_page: 60,
    }),
    smFetch('/leagues').catch(() => ({ data: [] })),
  ]);

  const liveRaw = Array.isArray(liveRes?.data) ? liveRes.data : [];
  const allRaw = Array.isArray(allFixturesRes?.data) ? allFixturesRes.data : [];
  const liveIds = new Set(liveRaw.map((f) => f.id));

  const live = liveRaw.map((f) => normalizeFixtureSummary(f, true));
  const recent = [];
  const upcoming = [];
  const nowMs = Date.now();

  for (const fx of allRaw) {
    if (liveIds.has(fx.id)) continue;
    const summary = normalizeFixtureSummary(fx, false);
    const startMs = summary.startingAt ? Date.parse(summary.startingAt) : 0;

    if (summary.isLive) {
      live.push(summary);
    } else if (isFinishedStatus(summary.status)) {
      recent.push(summary);
    } else if (startMs >= nowMs - 6 * 3600 * 1000 || summary.status === 'NS') {
      // Filter out far-future TBC duplicates only at display sorting time
      upcoming.push(summary);
    }
  }

  // Sort recent newest-first, upcoming soonest-first
  recent.sort((a, b) => Date.parse(b.startingAt || 0) - Date.parse(a.startingAt || 0));
  upcoming.sort((a, b) => Date.parse(a.startingAt || 0) - Date.parse(b.startingAt || 0));

  const leagues = Array.isArray(leaguesRes?.data)
    ? leaguesRes.data.map((l) => ({
        id: l.id,
        name: l.name,
        code: l.code,
        imagePath: l.image_path || null,
      }))
    : [];

  const payload = {
    provider: 'sportmonks',
    configured: true,
    live,
    recent: recent.slice(0, 15),
    upcoming: upcoming.filter((f) => f.localTeam.name !== 'TBC' || f.visitorTeam.name !== 'TBC').slice(0, 15),
    leagues,
    updatedAt: new Date().toISOString(),
  };

  cache.fixtures = {
    data: payload,
    expiresAt: now + (live.length > 0 ? 20_000 : 90_000),
  };
  return payload;
}

async function getFixtureScorecard(fixtureId) {
  const id = Number.parseInt(String(fixtureId), 10);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Invalid fixture ID.');
  }

  const now = Date.now();
  const cached = cache.details.get(id);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const res = await smFetch(`/fixtures/${id}`, {
    include: 'localteam,visitorteam,venue,league,runs,batting.batsman,bowling.bowler,tosswon',
  });
  const fx = res?.data;
  if (!fx) {
    throw new Error('Fixture not found.');
  }

  const base = normalizeFixtureSummary(fx);
  const battingRows = Array.isArray(fx.batting) ? fx.batting : [];
  const bowlingRows = Array.isArray(fx.bowling) ? fx.bowling : [];

  const inningsMap = new Map();
  const ensureInning = (code) => {
    if (!inningsMap.has(code)) {
      const idx = code === 'S1' ? 1 : code === 'S2' ? 2 : inningsMap.size + 1;
      const runInfo = base.runs.find((r) => r.inning === idx) || null;
      const battingTeam =
        runInfo?.teamId === base.localTeam.id
          ? base.localTeam
          : runInfo?.teamId === base.visitorTeam.id
            ? base.visitorTeam
            : idx === 1
              ? base.localTeam
              : base.visitorTeam;

      inningsMap.set(code, {
        code,
        inning: idx,
        teamName: battingTeam.name,
        teamCode: battingTeam.code,
        teamImage: battingTeam.imagePath,
        score: runInfo ? runInfo.score : 0,
        wickets: runInfo ? runInfo.wickets : 0,
        overs: runInfo ? runInfo.overs : 0,
        batters: [],
        bowlers: [],
      });
    }
    return inningsMap.get(code);
  };

  // Pre-seed from runs
  base.runs.forEach((r) => ensureInning(`S${r.inning}`));

  for (const b of battingRows) {
    const inn = ensureInning(b.scoreboard || 'S1');
    inn.batters.push({
      id: b.id,
      sort: Number(b.sort) || 99,
      name: b.batsman?.fullname || `Player #${b.player_id}`,
      imagePath: b.batsman?.image_path || null,
      runs: Number(b.score) || 0,
      balls: Number(b.ball) || 0,
      fours: Number(b.four_x) || 0,
      sixes: Number(b.six_x) || 0,
      strikeRate: Number(b.rate) || 0,
      active: Boolean(b.active),
      out: Boolean(b.wicket_id && b.wicket_id !== 84),
      fowScore: b.fow_score ?? null,
      fowBalls: b.fow_balls ?? null,
    });
  }

  for (const bw of bowlingRows) {
    const inn = ensureInning(bw.scoreboard || 'S1');
    inn.bowlers.push({
      id: bw.id,
      sort: Number(bw.sort) || 99,
      name: bw.bowler?.fullname || `Bowler #${bw.player_id}`,
      imagePath: bw.bowler?.image_path || null,
      overs: Number(bw.overs) || 0,
      maidens: Number(bw.medians) || 0,
      runs: Number(bw.runs) || 0,
      wickets: Number(bw.wickets) || 0,
      wides: Number(bw.wide) || 0,
      noBalls: Number(bw.noball) || 0,
      economy: Number(bw.rate) || 0,
      active: Boolean(bw.active),
    });
  }

  const innings = Array.from(inningsMap.values())
    .sort((a, b) => a.inning - b.inning)
    .map((inn) => ({
      ...inn,
      batters: inn.batters.sort((a, b) => a.sort - b.sort),
      bowlers: inn.bowlers.sort((a, b) => a.sort - b.sort),
    }));

  const detail = {
    ...base,
    tossWon: fx.tosswon?.name || null,
    elected: fx.elected || null,
    innings,
    updatedAt: new Date().toISOString(),
  };

  cache.details.set(id, {
    data: detail,
    expiresAt: now + (detail.isLive ? 15_000 : 120_000),
  });

  return detail;
}

module.exports = {
  isConfigured,
  getFixtures,
  getFixtureScorecard,
};
