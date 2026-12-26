'use strict';

const TEAMS = {
  teamA: {
    name: 'Mumbai Mavericks',
    short: 'MMV',
    color: '#06B6D4',
    accent: '#F59E0B',
    batters: [
      'A. Sharma',
      'R. Verma',
      'S. Iyer',
      'V. Nair',
      'K. Pandya',
      'D. Karthik',
      'M. Siraj',
      'J. Bumrah',
      'T. Boult',
      'R. Chahar',
      'A. Deep',
    ],
    bowlers: ['J. Bumrah', 'T. Boult', 'R. Chahar', 'K. Pandya', 'M. Siraj'],
  },
  teamB: {
    name: 'Bengaluru Titans',
    short: 'BLR',
    color: '#EF4444',
    accent: '#FACC15',
    batters: [
      'V. Kohli',
      'F. du Plessis',
      'G. Maxwell',
      'R. Patidar',
      'C. Green',
      'J. Sharma',
      'M. Bracewell',
      'H. Patel',
      'A. Singh',
      'Y. Dayal',
      'M. Shami',
    ],
    bowlers: ['M. Shami', 'H. Patel', 'Y. Dayal', 'G. Maxwell', 'C. Green'],
  },
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out', 'stumped'];
const VALID_BUCKETS = ['0-5', '6-10', '11+'];

function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return { points: 10, actualBucket, outcome: 'exact' };
  const idxPred = VALID_BUCKETS.indexOf(predictedBucket);
  const idxActual = VALID_BUCKETS.indexOf(actualBucket);
  if (idxPred >= 0 && idxActual >= 0 && Math.abs(idxPred - idxActual) === 1) {
    return { points: 3, actualBucket, outcome: 'adjacent' };
  }
  return { points: 0, actualBucket, outcome: 'miss' };
}

function getInningsTeams(innings) {
  // Innings 1: Team A bats, Team B bowls. Innings 2: Team B bats, Team A bowls.
  if (innings === 1) {
    return { batting: TEAMS.teamA, bowling: TEAMS.teamB };
  }
  return { batting: TEAMS.teamB, bowling: TEAMS.teamA };
}

function computeInningsStats(balls, innings, oversPerInnings) {
  const innBalls = balls.filter((b) => b.innings === innings);
  const { batting, bowling } = getInningsTeams(innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extrasTotal = 0;
  let wides = 0;
  let noBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dots = 0;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const overMap = new Map();
  const fallOfWickets = [];

  let currentPartnershipRuns = 0;
  let currentPartnershipBalls = 0;
  let strikerName = batting.batters[0];
  let nonStrikerName = batting.batters[1];
  let nextBatterIdx = 2;

  function ensureBatter(name) {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  }

  function ensureBowler(name) {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        runs: 0,
        wickets: 0,
        dots: 0,
        wides: 0,
        noBalls: 0,
      });
    }
    return bowlersMap.get(name);
  }

  // Track striker & non-striker strictly from ball records
  for (const b of innBalls) {
    const bat = ensureBatter(b.batsman);
    ensureBatter(b.nonStriker);
    const bowl = ensureBowler(b.bowler);

    runs += b.totalRuns;
    extrasTotal += b.extras || 0;

    if (b.extraType === 'wide') {
      wides += b.extras || 1;
      bowl.wides += 1;
    } else if (b.extraType === 'noball') {
      noBalls += 1;
      bowl.noBalls += 1;
    }

    // Batter runs & balls
    if (b.extraType !== 'wide') {
      bat.balls += 1;
    }
    bat.runs += b.runs;
    if (b.runs === 4) {
      bat.fours += 1;
      fours += 1;
    }
    if (b.runs === 6) {
      bat.sixes += 1;
      sixes += 1;
    }
    if (b.isLegal && b.totalRuns === 0) {
      dots += 1;
      bowl.dots += 1;
    }

    bowl.runs += b.totalRuns;
    if (b.isLegal) {
      legalBalls += 1;
      bowl.legalBalls += 1;
    }

    currentPartnershipRuns += b.totalRuns;
    if (b.isLegal) currentPartnershipBalls += 1;

    // Over breakdown
    if (!overMap.has(b.over)) {
      overMap.set(b.over, {
        over: b.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: b.bowler,
        pills: [],
      });
    }
    const ov = overMap.get(b.over);
    ov.runs += b.totalRuns;
    if (b.isLegal) ov.legalBalls += 1;
    if (b.wicket) ov.wickets += 1;
    ov.pills.push(formatBallPill(b));

    if (b.wicket) {
      wickets += 1;
      const outName = b.dismissedBatter || b.batsman;
      const outBat = ensureBatter(outName);
      outBat.out = true;
      outBat.dismissal = `${b.wicketType || 'out'} b ${b.bowler}`;
      if (b.wicketType !== 'run out') {
        bowl.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: `${runs}/${wickets}`,
        over: formatOvers(legalBalls),
        batter: outName,
        bowler: b.bowler,
        wicketType: b.wicketType || 'out',
        seq: b.seq,
      });
      currentPartnershipRuns = 0;
      currentPartnershipBalls = 0;
      // Bring in next batter
      const replacement = batting.batters[nextBatterIdx] || `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (outName === b.batsman) {
        strikerName = replacement;
        nonStrikerName = b.nonStriker;
      } else {
        strikerName = b.batsman;
        nonStrikerName = replacement;
      }
    } else {
      strikerName = b.batsman;
      nonStrikerName = b.nonStriker;
      // Swap strike on odd batter runs
      if (b.runs % 2 === 1) {
        [strikerName, nonStrikerName] = [nonStrikerName, strikerName];
      }
    }

    // End of over strike rotation
    if (b.isLegal && b.ballInOver === 6) {
      [strikerName, nonStrikerName] = [nonStrikerName, strikerName];
    }
  }

  // Ensure initial batters exist even before ball 1
  if (innBalls.length === 0) {
    ensureBatter(strikerName);
    ensureBatter(nonStrikerName);
  }

  const battingCard = Array.from(battersMap.values()).map((bat) => ({
    ...bat,
    strikeRate: bat.balls > 0 ? Number(((bat.runs / bat.balls) * 100).toFixed(1)) : 0,
  }));

  const bowlingCard = Array.from(bowlersMap.values()).map((bowl) => ({
    name: bowl.name,
    overs: formatOvers(bowl.legalBalls),
    legalBalls: bowl.legalBalls,
    runs: bowl.runs,
    wickets: bowl.wickets,
    dots: bowl.dots,
    wides: bowl.wides,
    noBalls: bowl.noBalls,
    economy:
      bowl.legalBalls > 0 ? Number((bowl.runs / (bowl.legalBalls / 6)).toFixed(2)) : 0,
  }));

  const overSummaries = Array.from(overMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => ({
      ...ov,
      complete: ov.legalBalls >= 6,
      bucket: getBucketForRuns(ov.runs),
    }));

  const crr = legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
  const maxLegalBalls = oversPerInnings * 6;
  const completedOvers = Math.floor(legalBalls / 6);
  const currentOverInProgress = legalBalls === 0 && innBalls.length === 0 ? 0 : completedOvers + (legalBalls % 6 === 0 && innBalls.every((b) => b.over <= completedOvers) ? 0 : 1);
  const activeOverNumber = completedOvers + 1;
  const nextPredictableOver =
    innBalls.length === 0
      ? 1
      : overMap.has(activeOverNumber)
        ? activeOverNumber + 1
        : activeOverNumber;

  const currentOverPills = overMap.get(activeOverNumber)?.pills || [];
  const lastBowler = innBalls.length > 0 ? innBalls[innBalls.length - 1].bowler : bowling.bowlers[0];
  const nextBowlerIndex = (completedOvers) % bowling.bowlers.length;
  const activeBowlerName =
    legalBalls % 6 === 0 && innBalls.length > 0 && overMap.get(completedOvers)?.complete
      ? bowling.bowlers[nextBowlerIndex]
      : lastBowler;

  const activeBowler =
    bowlingCard.find((b) => b.name === activeBowlerName) || {
      name: activeBowlerName,
      overs: '0.0',
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      dots: 0,
      wides: 0,
      noBalls: 0,
      economy: 0,
    };

  const strikerStats = battingCard.find((b) => b.name === strikerName) || {
    ...ensureBatter(strikerName),
    strikeRate: 0,
  };
  const nonStrikerStats = battingCard.find((b) => b.name === nonStrikerName) || {
    ...ensureBatter(nonStrikerName),
    strikeRate: 0,
  };

  return {
    innings,
    battingTeam: batting.name,
    battingShort: batting.short,
    battingColor: batting.color,
    bowlingTeam: bowling.name,
    bowlingShort: bowling.short,
    bowlingColor: bowling.color,
    runs,
    wickets,
    legalBalls,
    totalBallsRecorded: innBalls.length,
    maxLegalBalls,
    overs: formatOvers(legalBalls),
    oversLimit: oversPerInnings,
    completedOvers,
    activeOver: activeOverNumber,
    startedOver: currentOverInProgress,
    nextPredictableOver: nextPredictableOver <= oversPerInnings ? nextPredictableOver : null,
    crr,
    extras: extrasTotal,
    wides,
    noBalls,
    fours,
    sixes,
    dots,
    currentOverPills,
    striker: { ...strikerStats, onStrike: true },
    nonStriker: { ...nonStrikerStats, onStrike: false },
    activeBowler,
    partnership: {
      runs: currentPartnershipRuns,
      balls: currentPartnershipBalls,
    },
    battingCard,
    bowlingCard,
    overSummaries,
    fallOfWickets,
    isComplete: wickets >= 10 || legalBalls >= maxLegalBalls,
  };
}

function formatBallPill(b) {
  if (b.wicket) return 'W';
  if (b.extraType === 'wide') return b.totalRuns > 1 ? `Wd+${b.totalRuns - 1}` : 'Wd';
  if (b.extraType === 'noball') return b.runs > 0 ? `Nb+${b.runs}` : 'Nb';
  if (b.runs === 0) return '•';
  return String(b.runs);
}

function buildMatchSnapshot(matchRow, epochBalls, summariesRows = []) {
  const inn1 = computeInningsStats(epochBalls, 1, matchRow.overs_per_innings);
  const inn2 = computeInningsStats(epochBalls, 2, matchRow.overs_per_innings);
  const currentInnings = matchRow.current_innings;
  const active = currentInnings === 1 ? inn1 : inn2;
  const target = currentInnings === 2 ? matchRow.target || inn1.runs + 1 : null;

  let runsNeeded = null;
  let ballsRemaining = null;
  let requiredRunRate = null;

  if (currentInnings === 2 && target !== null) {
    runsNeeded = Math.max(0, target - inn2.runs);
    ballsRemaining = Math.max(0, matchRow.overs_per_innings * 6 - inn2.legalBalls);
    requiredRunRate =
      ballsRemaining > 0 && runsNeeded > 0
        ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2))
        : 0;
  }

  // Top scorer & leading wicket taker across match so far
  const allBatters = [...inn1.battingCard, ...inn2.battingCard].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  );
  const allBowlers = [...inn1.bowlingCard, ...inn2.bowlingCard].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  );

  const lastBall = epochBalls.length > 0 ? epochBalls[epochBalls.length - 1] : null;
  const lastWicket =
    [...inn1.fallOfWickets, ...inn2.fallOfWickets].sort((a, b) => b.seq - a.seq)[0] || null;

  const summaries = summariesRows.map((row) => ({
    innings: row.innings,
    battingTeam: row.batting_team,
    scoreLine: row.score_line,
    highlights: JSON.parse(row.highlights_json),
    createdAt: row.created_at,
  }));

  return {
    id: matchRow.id,
    title: matchRow.title,
    format: matchRow.format,
    venue: matchRow.venue,
    tossText: matchRow.toss_text,
    resultText: matchRow.result_text || null,
    status: matchRow.status,
    matchEpoch: matchRow.match_epoch,
    oversPerInnings: matchRow.overs_per_innings,
    currentInnings,
    latestSeq: Math.max(0, matchRow.next_seq - 1),
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    teamA: {
      name: matchRow.team_a,
      short: matchRow.team_a_short,
      color: matchRow.team_a_color,
      score: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      crr: inn1.crr,
    },
    teamB: {
      name: matchRow.team_b,
      short: matchRow.team_b_short,
      color: matchRow.team_b_color,
      score: inn2.runs,
      wickets: inn2.wickets,
      overs: inn2.overs,
      crr: inn2.crr,
    },
    scoreboard: {
      innings: currentInnings,
      battingTeam: active.battingTeam,
      battingShort: active.battingShort,
      bowlingTeam: active.bowlingTeam,
      bowlingShort: active.bowlingShort,
      runs: active.runs,
      wickets: active.wickets,
      legalBalls: active.legalBalls,
      overs: active.overs,
      oversLimit: active.oversLimit,
      completedOvers: active.completedOvers,
      activeOver: active.activeOver,
      startedOver: active.startedOver,
      nextPredictableOver: active.nextPredictableOver,
      crr: active.crr,
      target,
      runsNeeded,
      ballsRemaining,
      requiredRunRate,
      extras: active.extras,
      wides: active.wides,
      noBalls: active.noBalls,
      fours: active.fours,
      sixes: active.sixes,
      dots: active.dots,
      currentOverPills: active.currentOverPills,
      striker: active.striker,
      nonStriker: active.nonStriker,
      bowler: active.activeBowler,
      partnership: active.partnership,
      lastBallSeq: lastBall ? lastBall.seq : 0,
    },
    innings1: inn1,
    innings2: inn2,
    topScorer: allBatters[0] || null,
    leadingWicketTaker: allBowlers.find((b) => b.wickets > 0) || allBowlers[0] || null,
    lastWicket,
    summaries,
    updatedAt: matchRow.updated_at,
  };
}

function generateDeliveryOutcome(forcedOutcome, phase) {
  if (forcedOutcome) {
    switch (String(forcedOutcome).toLowerCase()) {
      case 'dot':
      case '0':
        return { runs: 0, extras: 0, extraType: null, isLegal: true, wicket: false };
      case '1':
        return { runs: 1, extras: 0, extraType: null, isLegal: true, wicket: false };
      case '2':
        return { runs: 2, extras: 0, extraType: null, isLegal: true, wicket: false };
      case '3':
        return { runs: 3, extras: 0, extraType: null, isLegal: true, wicket: false };
      case '4':
        return { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false };
      case '6':
        return { runs: 6, extras: 0, extraType: null, isLegal: true, wicket: false };
      case 'wicket':
      case 'w':
        return {
          runs: 0,
          extras: 0,
          extraType: null,
          isLegal: true,
          wicket: true,
          wicketType: WICKET_TYPES[Math.floor(Math.random() * 4)],
        };
      case 'wide':
      case 'wd':
        return { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wicket: false };
      case 'noball':
      case 'nb':
        return { runs: 0, extras: 1, extraType: 'noball', isLegal: false, wicket: false };
      default:
        break;
    }
  }

  // Realistic high-energy T6/T20 probability weights
  const r = Math.random();
  const isDeath = phase === 'death';
  if (r < (isDeath ? 0.17 : 0.24)) return { runs: 0, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < (isDeath ? 0.44 : 0.56)) return { runs: 1, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.68) return { runs: 2, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.71) return { runs: 3, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < (isDeath ? 0.82 : 0.81)) return { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < (isDeath ? 0.90 : 0.88)) return { runs: 6, extras: 0, extraType: null, isLegal: true, wicket: false };
  if (r < 0.93) return { runs: 0, extras: 1, extraType: 'wide', isLegal: false, wicket: false };
  if (r < 0.95) return { runs: 0, extras: 1, extraType: 'noball', isLegal: false, wicket: false };
  return {
    runs: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: true,
    wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
  };
}

function createNextBallData(matchRow, epochBalls, forcedOutcome) {
  const innings = matchRow.current_innings;
  const activeStats = computeInningsStats(epochBalls, innings, matchRow.overs_per_innings);
  const { bowling } = getInningsTeams(innings);

  const overNum = Math.floor(activeStats.legalBalls / 6) + 1;
  const legalInThisOver = activeStats.legalBalls % 6;
  const phase = overNum >= matchRow.overs_per_innings - 1 ? 'death' : 'powerplay';
  const outcome = generateDeliveryOutcome(forcedOutcome, phase);
  const ballInOver = outcome.isLegal ? legalInThisOver + 1 : legalInThisOver;

  const bowlerIdx = (overNum - 1) % bowling.bowlers.length;
  const bowler = bowling.bowlers[bowlerIdx];
  const batsman = activeStats.striker.name;
  const nonStriker = activeStats.nonStriker.name;

  const totalRuns = outcome.runs + outcome.extras;
  const dismissedBatter = outcome.wicket
    ? outcome.wicketType === 'run out' && Math.random() > 0.7
      ? nonStriker
      : batsman
    : null;

  return {
    innings,
    over: overNum,
    ballInOver,
    runs: outcome.runs,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns,
    isLegal: outcome.isLegal,
    wicket: outcome.wicket,
    wicketType: outcome.wicketType || null,
    dismissedBatter,
    batsman,
    nonStriker,
    bowler,
  };
}

module.exports = {
  TEAMS,
  VALID_BUCKETS,
  formatOvers,
  formatBallPill,
  getBucketForRuns,
  scorePrediction,
  computeInningsStats,
  buildMatchSnapshot,
  createNextBallData,
};
