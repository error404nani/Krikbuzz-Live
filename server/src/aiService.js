'use strict';

const config = require('./config');

// Comprehensive abuse / toxicity lexicon for deterministic moderation fallback
// (ensures HTTP 422 works reliably even without an LLM API key)
const ABUSIVE_PATTERNS = [
  /\b(idiot|idiots|moron|stupid|dumbass|loser|trash|pathetic|shut\s+up|stfu)\b/i,
  /\b(fuck|fucking|fucked|fucker|shit|shitty|bullshit|bitch|bastard|asshole|dickhead|cunt|slut|whore|piss\s+off|damn\s+you)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|murder|i\s+will\s+kill|die\s+you|hate\s+you)\b/i,
  /\b(chutiya|madarchod|bhenchod|bc|mc|harami|kamina|gandu|randi|bakwas|nalayak)\b/i,
  /\b(scam|phishing|click\s+here\s+free\s+money|buy\s+crypto\s+now)\b/i,
];

function hasLlmKey() {
  return Boolean(config.groqApiKey);
}

async function callLlm(systemPrompt, userPrompt, maxTokens = 220) {
  if (config.groqApiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const body = {
        model: config.groqModel,
        temperature: 0.2,
        max_tokens: Math.max(maxTokens, 320),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (config.groqModel.includes('gpt-oss')) {
        body.reasoning_effort = 'low';
      }
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.groqApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      if (!resp.ok) return null;
      const json = await resp.json();
      const text = json?.choices?.[0]?.message?.content;
      return typeof text === 'string' && text.trim() ? text.trim() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 1. Non-blocking 1-line Ball Commentary
// ---------------------------------------------------------------------------
function deterministicCommentary(ball) {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.wicket) {
    const lines = [
      `WICKET! ${ball.dismissedBatter || ball.batsman} departs (${ball.wicketType}) as ${ball.bowler} strikes on ${overLabel}!`,
      `Huge breakthrough! ${ball.bowler} removes ${ball.dismissedBatter || ball.batsman} via ${ball.wicketType}.`,
      `Gone! ${ball.dismissedBatter || ball.batsman} is ${ball.wicketType} off ${ball.bowler} at ${overLabel}.`,
    ];
    return lines[ball.seq % lines.length];
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, +${ball.extras} extra added; legal count stays at ${overLabel}.`;
  }
  if (ball.extraType === 'noball') {
    return `No-ball by ${ball.bowler}! ${ball.runs > 0 ? `${ball.batsman} takes ${ball.runs} plus the extra.` : 'Extra run added and free hit vibes.'}`;
  }
  if (ball.runs === 6) {
    const lines = [
      `SIX! ${ball.batsman} launches ${ball.bowler} clean over the ropes on ${overLabel}!`,
      `MASSIVE HIT! ${ball.batsman} sends ${ball.bowler} into the Stadium Night stands for 6.`,
      `High and handsome! Six runs for ${ball.batsman} off ${ball.bowler}.`,
    ];
    return lines[ball.seq % lines.length];
  }
  if (ball.runs === 4) {
    const lines = [
      `FOUR! Crisp stroke by ${ball.batsman} off ${ball.bowler} — races to the boundary.`,
      `Punished! ${ball.batsman} finds the gap against ${ball.bowler} for 4.`,
      `Classy timing from ${ball.batsman}, beating the infield off ${ball.bowler} for FOUR.`,
    ];
    return lines[ball.seq % lines.length];
  }
  if (ball.runs === 3) {
    return `Three hard-run runs by ${ball.batsman} off ${ball.bowler}, pushing the fielders deep.`;
  }
  if (ball.runs === 2) {
    return `Good running! ${ball.batsman} places ${ball.bowler} into the gap for a quick brace.`;
  }
  if (ball.runs === 1) {
    return `${ball.batsman} nudges ${ball.bowler} for a smart single to rotate strike.`;
  }
  const dotLines = [
    `Dot ball! Tight line from ${ball.bowler} keeps ${ball.batsman} quiet on ${overLabel}.`,
    `No run. ${ball.bowler} hits a disciplined length against ${ball.batsman}.`,
    `Defended solidly by ${ball.batsman}; pressure building from ${ball.bowler}.`,
  ];
  return dotLines[ball.seq % dotLines.length];
}

async function generateBallCommentary(ball) {
  if (!hasLlmKey()) {
    return deterministicCommentary(ball);
  }
  const sys =
    'You are a crisp T20 cricket commentator. Write EXACTLY ONE exciting sentence (max 22 words) describing ONLY the ball JSON provided. Never invent players, scores, speeds, shot types not implied, or extra numbers.';
  const llmText = await callLlm(sys, JSON.stringify(ball), 60);
  if (!llmText) return deterministicCommentary(ball);
  return llmText.replace(/\s+/g, ' ').replace(/^"|"$/g, '');
}

// ---------------------------------------------------------------------------
// 2. Chat Moderation (returns { allowed, reason })
// ---------------------------------------------------------------------------
async function moderateChatMessage(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (cleaned.length > 280) {
    return { allowed: false, reason: 'Message exceeds 280 character limit.' };
  }

  // Always check fast deterministic abuse filter first
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: 'Message blocked by AI moderation for abusive or disrespectful language.',
      };
    }
  }

  // Optional LLM secondary moderation check
  if (hasLlmKey()) {
    const sys =
      'You are a sports chat moderator. Respond strictly with JSON {"allowed": true} or {"allowed": false, "reason": "..."}. Block harassment, hate speech, slurs, threats, abuse, or spam. Allow normal passionate cricket banter.';
    const raw = await callLlm(sys, `Chat message: ${cleaned}`, 60);
    if (raw) {
      try {
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.allowed === false) {
            return {
              allowed: false,
              reason: parsed.reason || 'Message flagged by AI moderation.',
            };
          }
        }
      } catch {
        // Fallback to allowing if LLM returned unparseable output and deterministic check passed
      }
    }
  }

  return { allowed: true, reason: null };
}

// ---------------------------------------------------------------------------
// 3. Grounded "Ask the Match" Q&A (Zero-Hallucination Guardrail)
// ---------------------------------------------------------------------------
function buildGroundedContext(snapshot) {
  const allBatters = [...snapshot.innings1.battingCard, ...snapshot.innings2.battingCard]
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
    .slice(0, 12);
  const allBowlers = [...snapshot.innings1.bowlingCard, ...snapshot.innings2.bowlingCard]
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)
    .slice(0, 10);

  return {
    match: `${snapshot.teamA.name} vs ${snapshot.teamB.name} (${snapshot.format})`,
    venue: snapshot.venue,
    status: snapshot.status,
    currentInnings: snapshot.currentInnings,
    scoreboard: snapshot.scoreboard,
    target: snapshot.target,
    runsNeeded: snapshot.runsNeeded,
    ballsRemaining: snapshot.ballsRemaining,
    requiredRunRate: snapshot.requiredRunRate,
    resultText: snapshot.resultText,
    topScorer: snapshot.topScorer,
    leadingWicketTaker: snapshot.leadingWicketTaker,
    lastWicket: snapshot.lastWicket,
    innings1Summary: {
      team: snapshot.innings1.battingTeam,
      score: `${snapshot.innings1.runs}/${snapshot.innings1.wickets}`,
      overs: snapshot.innings1.overs,
      crr: snapshot.innings1.crr,
      fours: snapshot.innings1.fours,
      sixes: snapshot.innings1.sixes,
      dots: snapshot.innings1.dots,
      extras: snapshot.innings1.extras,
      wides: snapshot.innings1.wides,
      noBalls: snapshot.innings1.noBalls,
      overSummaries: snapshot.innings1.overSummaries,
      fallOfWickets: snapshot.innings1.fallOfWickets,
    },
    innings2Summary: {
      team: snapshot.innings2.battingTeam,
      score: `${snapshot.innings2.runs}/${snapshot.innings2.wickets}`,
      overs: snapshot.innings2.overs,
      crr: snapshot.innings2.crr,
      fours: snapshot.innings2.fours,
      sixes: snapshot.innings2.sixes,
      dots: snapshot.innings2.dots,
      extras: snapshot.innings2.extras,
      wides: snapshot.innings2.wides,
      noBalls: snapshot.innings2.noBalls,
      overSummaries: snapshot.innings2.overSummaries,
      fallOfWickets: snapshot.innings2.fallOfWickets,
    },
    battingScorecard: allBatters,
    bowlingFigures: allBowlers,
  };
}

function deterministicGroundedAnswer(question, snapshot) {
  const q = String(question || '').trim().toLowerCase();
  const sb = snapshot.scoreboard;
  const activeInn = snapshot.currentInnings === 1 ? snapshot.innings1 : snapshot.innings2;

  if (!q) {
    return {
      answer: 'Please ask a question about the current live match data, such as top scorer, current run rate, wickets, or extras.',
      grounded: true,
    };
  }

  // Explicitly refuse off-topic / external / predictive / unsupported questions
  const outOfScope =
    /\b(weather|rain|temperature|world cup|ipl trophy|career|salary|net worth|president|prime minister|stock|bitcoin|movie|song|recipe|next year|2011|2019|2023|who will win|predict|prediction for winner|pitch report|speed|kmph|mph|height|age|wife|born|stadium capacity|ticket price|umpires|referee|tv channel|streaming)\b/i;
  if (outOfScope.test(q)) {
    return {
      answer:
        "I can only answer questions strictly supported by the live match data currently displayed. That detail isn't available in the match feed.",
      grounded: true,
      refused: true,
    };
  }

  if (/\b(top scorer|highest scorer|most runs|leading run|who scored the most|best batter|best batsman)\b/i.test(q)) {
    const top = snapshot.topScorer;
    if (!top || (snapshot.innings1.totalBallsRecorded === 0 && snapshot.innings2.totalBallsRecorded === 0)) {
      return { answer: 'No deliveries have been bowled yet, so there is no top scorer yet.', grounded: true };
    }
    return {
      answer: `${top.name} is the top scorer so far with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`,
      grounded: true,
    };
  }

  if (/\b(most wickets|leading wicket|top bowler|best bowler|highest wicket)\b/i.test(q)) {
    const bowl = snapshot.leadingWicketTaker;
    if (!bowl || bowl.wickets === 0) {
      return { answer: 'No wickets have fallen yet in the match data.', grounded: true };
    }
    return {
      answer: `${bowl.name} leads the wicket-takers with ${bowl.wickets} wicket${bowl.wickets === 1 ? '' : 's'} for ${bowl.runs} runs in ${bowl.overs} overs (economy ${bowl.economy}).`,
      grounded: true,
    };
  }

  if (/\b(last wicket|recent wicket|latest wicket|who got out|fall of wicket)\b/i.test(q)) {
    const lw = snapshot.lastWicket;
    if (!lw) {
      return { answer: 'No wickets have fallen yet in the current match.', grounded: true };
    }
    return {
      answer: `The last wicket was ${lw.batter}, dismissed ${lw.wicketType} by ${lw.bowler} at ${lw.score} (${lw.over} overs).`,
      grounded: true,
    };
  }

  if (/\b(required run rate|rrr|need to win|runs needed|target|chase)\b/i.test(q)) {
    if (snapshot.currentInnings === 1 || snapshot.target === null) {
      return {
        answer: `The match is still in the 1st innings (${sb.battingTeam} ${sb.runs}/${sb.wickets} in ${sb.overs} overs), so a target and required run rate have not been set yet.`,
        grounded: true,
      };
    }
    return {
      answer: `${sb.battingTeam} are chasing a target of ${snapshot.target}. They need ${snapshot.runsNeeded} more run${snapshot.runsNeeded === 1 ? '' : 's'} from ${snapshot.ballsRemaining} legal ball${snapshot.ballsRemaining === 1 ? '' : 's'} (RRR ${snapshot.requiredRunRate}).`,
      grounded: true,
    };
  }

  if (/\b(run rate|crr|scoring rate)\b/i.test(q)) {
    return {
      answer: `The current run rate is ${sb.crr} (${sb.battingTeam} ${sb.runs}/${sb.wickets} in ${sb.overs} overs).`,
      grounded: true,
    };
  }

  if (/\b(score|scoreboard|current score|how many runs|who is winning)\b/i.test(q)) {
    const base = `${sb.battingTeam} are ${sb.runs}/${sb.wickets} in ${sb.overs} overs (CRR ${sb.crr}).`;
    if (snapshot.currentInnings === 2 && snapshot.target !== null) {
      return {
        answer: `${base} Chasing ${snapshot.target}, they need ${snapshot.runsNeeded} off ${snapshot.ballsRemaining} balls.`,
        grounded: true,
      };
    }
    return { answer: base, grounded: true };
  }

  if (/\b(extra|extras|wide|wides|no ball|noball|no-ball)\b/i.test(q)) {
    const totalExtras = snapshot.innings1.extras + snapshot.innings2.extras;
    const totalWides = snapshot.innings1.wides + snapshot.innings2.wides;
    const totalNb = snapshot.innings1.noBalls + snapshot.innings2.noBalls;
    return {
      answer: `Total extras across the match: ${totalExtras} (${totalWides} wide${totalWides === 1 ? '' : 's'}, ${totalNb} no-ball${totalNb === 1 ? '' : 's'}). In the current innings, ${sb.battingTeam} have ${activeInn.extras} extras.`,
      grounded: true,
    };
  }

  if (/\b(six|sixes|four|fours|boundar|dot ball|dots)\b/i.test(q)) {
    const fours = snapshot.innings1.fours + snapshot.innings2.fours;
    const sixes = snapshot.innings1.sixes + snapshot.innings2.sixes;
    const dots = snapshot.innings1.dots + snapshot.innings2.dots;
    return {
      answer: `So far in this match there have been ${fours} fours, ${sixes} sixes, and ${dots} dot balls. In the current innings: ${activeInn.fours} fours, ${activeInn.sixes} sixes, and ${activeInn.dots} dots.`,
      grounded: true,
    };
  }

  if (/\b(batter|batters|batsman|batsmen|crease|striker|batting|partnership)\b/i.test(q)) {
    return {
      answer: `At the crease: ${sb.striker.name}* (${sb.striker.runs} off ${sb.striker.balls}) and ${sb.nonStriker.name} (${sb.nonStriker.runs} off ${sb.nonStriker.balls}). Current partnership: ${sb.partnership.runs} runs off ${sb.partnership.balls} legal balls.`,
      grounded: true,
    };
  }

  if (/\b(bowler|bowling|who is bowling)\b/i.test(q)) {
    const b = sb.bowler;
    return {
      answer: `${b.name} is bowling right now with figures of ${b.wickets}/${b.runs} in ${b.overs} overs (economy ${b.economy}).`,
      grounded: true,
    };
  }

  // Specific player lookup
  const allPlayers = [...snapshot.innings1.battingCard, ...snapshot.innings2.battingCard];
  const matchedBat = allPlayers.find((p) => q.includes(p.name.toLowerCase()) || q.includes(p.name.split(' ').pop().toLowerCase()));
  if (matchedBat) {
    return {
      answer: `${matchedBat.name}: ${matchedBat.runs} runs off ${matchedBat.balls} balls (${matchedBat.fours} fours, ${matchedBat.sixes} sixes, SR ${matchedBat.strikeRate}, ${matchedBat.dismissal}).`,
      grounded: true,
    };
  }

  // Specific over lookup (e.g. "over 2")
  const overMatch = q.match(/over\s+(\d+)/i);
  if (overMatch) {
    const ovNum = Number(overMatch[1]);
    const ov = activeInn.overSummaries.find((o) => o.over === ovNum);
    if (!ov) {
      return {
        answer: `Over ${ovNum} has not been bowled in the current innings yet, so I cannot report stats for it.`,
        grounded: true,
        refused: true,
      };
    }
    return {
      answer: `In over ${ov.over} of innings ${snapshot.currentInnings}, ${ov.bowler} conceded ${ov.runs} runs with ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} (${ov.pills.join(' ')}).`,
      grounded: true,
    };
  }

  // Default: refuse gently rather than fabricating
  return {
    answer:
      "I can only answer using verified live match stats (score, run rate, top scorer, bowlers, wickets, extras, boundaries, partnership, or specific players/overs). Try asking \"Who is the top scorer?\" or \"What is the current run rate?\".",
    grounded: true,
    refused: true,
  };
}

async function askTheMatch(question, snapshot) {
  if (!hasLlmKey()) {
    return deterministicGroundedAnswer(question, snapshot);
  }

  const context = buildGroundedContext(snapshot);
  const sys = [
    'You are Krikbuzz Live Match Analyst.',
    'STRICT RULE: Answer ONLY using the exact JSON match data provided below.',
    'NEVER invent, estimate, or recall any number, player bio, historical stat, weather, or external fact.',
    'If the question cannot be answered directly from the provided JSON data, reply clearly: "I cannot answer that from the current live match data."',
    'Write a natural, friendly plain-English reply (1-2 sentences max, never return raw JSON or code blocks) and quote exact numbers from the data.',
  ].join(' ');

  const llmAnswer = await callLlm(
    sys,
    `MATCH DATA:\n${JSON.stringify(context)}\n\nUSER QUESTION: ${question}`,
    160
  );

  if (!llmAnswer) {
    return deterministicGroundedAnswer(question, snapshot);
  }

  const refused = /cannot answer|not available|isn't available|does not contain|not provided in the/i.test(llmAnswer);
  return { answer: llmAnswer, grounded: true, refused };
}

// ---------------------------------------------------------------------------
// 4. AI Innings Summary (3 grounded highlights when an innings concludes)
// ---------------------------------------------------------------------------
function deterministicInningsSummary(innStats) {
  const topBat = [...innStats.battingCard].sort((a, b) => b.runs - a.runs)[0];
  const topBowl = [...innStats.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)[0];
  const bigOver = [...innStats.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const h1 = `${innStats.battingTeam} posted ${innStats.runs}/${innStats.wickets} in ${innStats.overs} overs at a run rate of ${innStats.crr} (${innStats.fours} fours, ${innStats.sixes} sixes).`;
  const h2 = topBat
    ? `Standout batting: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (SR ${topBat.strikeRate}).`
    : `Batting unit faced ${innStats.legalBalls} legal deliveries.`;
  const h3 =
    topBowl && topBowl.wickets > 0
      ? `Key bowling spell: ${topBowl.name} took ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (econ ${topBowl.economy}).`
      : bigOver
        ? `Biggest over: Over ${bigOver.over} bowled by ${bigOver.bowler} produced ${bigOver.runs} runs.`
        : `Extras conceded: ${innStats.extras} (${innStats.wides} wides, ${innStats.noBalls} no-balls).`;

  return [h1, h2, h3];
}

async function generateInningsSummary(innStats) {
  if (!hasLlmKey()) {
    return deterministicInningsSummary(innStats);
  }
  const sys =
    'Write exactly 3 concise bullet highlights (JSON array of 3 strings) summarizing ONLY this completed cricket innings. Never invent numbers.';
  const raw = await callLlm(sys, JSON.stringify({
    team: innStats.battingTeam,
    runs: innStats.runs,
    wickets: innStats.wickets,
    overs: innStats.overs,
    crr: innStats.crr,
    fours: innStats.fours,
    sixes: innStats.sixes,
    extras: innStats.extras,
    topBatters: innStats.battingCard.slice(0, 4),
    topBowlers: innStats.bowlingCard.slice(0, 4),
    overSummaries: innStats.overSummaries,
  }), 180);

  if (raw) {
    try {
      const match = raw.match(/\[[\s\S]*\]/);
      if (match) {
        const arr = JSON.parse(match[0]);
        if (Array.isArray(arr) && arr.length === 3 && arr.every((s) => typeof s === 'string')) {
          return arr;
        }
      }
    } catch {
      // fallback below
    }
  }
  return deterministicInningsSummary(innStats);
}

module.exports = {
  generateBallCommentary,
  moderateChatMessage,
  askTheMatch,
  generateInningsSummary,
  hasLlmKey,
};
