(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports;
  var P = isNode ? require('./progress.js') : root.TurtleProgress;
  var E = isNode ? require('./economy.js') : root.TurtleEconomy;

  var DAY_MS = 86400000;
  var QUEST_COUNT = 3;
  var QUEST_REWARD = 20;
  var ALL_BONUS = 30;
  var STREAK_REWARDS = [10, 15, 20, 25, 30, 40, 60];
  var STREAK_BONUS = { 7: 50, 14: 100, 30: 300 };
  var SET_REWARD = 40;
  var MILESTONES = [
    { need: 8, reward: 30 },
    { need: 16, reward: 60 },
    { need: 28, reward: 100 },
    { need: 40, reward: 200 }
  ];
  var POOL = [
    { id: 'open', stat: 'opened', target: 30, name: '開 30 包' },
    { id: 'pair', stat: 'pairs', target: 12, name: '配出 12 次碰' },
    { id: 'game', stat: 'games', target: 2, name: '玩完 2 局' },
    { id: 'lucky', stat: 'lucky', target: 3, name: '開到 3 次幸運色' },
    { id: 'claim', stat: 'claims', target: 1, name: '領 1 份補給' }
  ];

  function seedOf(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry(seed) {
    return function () {
      seed |= 0;
      seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function pickIds(day) {
    var rnd = mulberry(seedOf(day));
    var ids = POOL.map(function (q) { return q.id; });
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = ids[i];
      ids[i] = ids[j];
      ids[j] = t;
    }
    return ids.slice(0, QUEST_COUNT);
  }

  function find(id) {
    for (var i = 0; i < POOL.length; i++) if (POOL[i].id === id) return POOL[i];
    return null;
  }

  function snapshot(p) {
    var b = {};
    P.QUEST_STATS.forEach(function (k) { b[k] = p.stats[k]; });
    return b;
  }

  function ensureDay(p, now) {
    var day = E.dayKey(E.clock(p, now));
    if (p.q.day === day) {
      P.QUEST_STATS.forEach(function (k) {
        if (p.q.base[k] > p.stats[k]) p.q.base[k] = p.stats[k];
      });
      return false;
    }
    p.q.day = day;
    p.q.base = snapshot(p);
    p.q.done = [false, false, false];
    P.touch(p, now);
    return true;
  }

  function today(p, now) {
    ensureDay(p, now);
    return pickIds(p.q.day).map(function (id, i) {
      var q = find(id);
      var progress = Math.min(q.target, Math.max(0, p.stats[q.stat] - p.q.base[q.stat]));
      var done = p.q.done[i] === true;
      return { index: i, id: id, name: q.name, target: q.target, progress: progress, done: done, ready: !done && progress >= q.target };
    });
  }

  function claimQuest(p, index, now) {
    var q = today(p, now)[index];
    if (!q || !q.ready) return { ok: false };
    p.q.done[index] = true;
    var bonus = p.q.done.every(function (d) { return d === true; }) ? ALL_BONUS : 0;
    E.earnTurtles(p, QUEST_REWARD + bonus, now);
    return { ok: true, reward: QUEST_REWARD, bonus: bonus };
  }

  function previousDay(day) {
    return E.dayKey(Date.parse(day + 'T00:00:00+08:00') - 1);
  }

  function rewardFor(streak) {
    return STREAK_REWARDS[(streak - 1) % STREAK_REWARDS.length];
  }

  function streakInfo(p, now) {
    ensureDay(p, now);
    var day = p.q.day;
    var claimed = p.q.last === day;
    var alive = claimed || p.q.last === previousDay(day);
    var current = alive ? p.q.streak : 0;
    var nextStreak = current + 1;
    return { claimed: claimed, streak: current, nextStreak: nextStreak, reward: rewardFor(nextStreak), bonus: STREAK_BONUS[nextStreak] || 0 };
  }

  function checkIn(p, now) {
    var info = streakInfo(p, now);
    if (info.claimed) return { ok: false };
    p.q.streak = info.nextStreak;
    p.q.last = p.q.day;
    E.earnTurtles(p, info.reward + info.bonus, now);
    return { ok: true, streak: info.nextStreak, reward: info.reward, bonus: info.bonus };
  }

  function milestones(p) {
    var have = P.cardTypes(p);
    return MILESTONES.map(function (m, i) {
      return {
        index: i, need: m.need, reward: m.reward, have: Math.min(have, m.need),
        state: i < p.q.mile ? 'claimed' : have >= m.need ? 'ready' : 'locked'
      };
    });
  }

  function claimMilestones(p, now) {
    var ready = milestones(p).filter(function (m) { return m.state === 'ready'; });
    if (!ready.length) return { ok: false };
    var total = ready.reduce(function (s, m) { return s + m.reward; }, 0);
    p.q.mile = ready[ready.length - 1].index + 1;
    E.earnTurtles(p, total, now);
    return { ok: true, reward: total, count: ready.length };
  }

  function setsInfo(p) {
    var out = [];
    for (var c = 0; c < P.COLOR_COUNT; c++) {
      var have = 0;
      for (var r = 0; r < P.RARITY_COUNT; r++) if (p.cards[c + '-' + r] > 0) have++;
      var done = ((p.q.sets >> c) & 1) === 1;
      out.push({ color: c, have: have, state: done ? 'claimed' : have >= P.RARITY_COUNT ? 'ready' : 'locked' });
    }
    return out;
  }

  function claimSets(p, now) {
    var ready = setsInfo(p).filter(function (s) { return s.state === 'ready'; });
    if (!ready.length) return { ok: false };
    ready.forEach(function (s) { p.q.sets |= (1 << s.color); });
    var total = ready.length * SET_REWARD;
    E.earnTurtles(p, total, now);
    return { ok: true, reward: total, count: ready.length };
  }

  function pending(p, now) {
    var n = today(p, now).filter(function (q) { return q.ready; }).length;
    if (!streakInfo(p, now).claimed) n++;
    if (milestones(p).some(function (m) { return m.state === 'ready'; })) n++;
    if (setsInfo(p).some(function (s) { return s.state === 'ready'; })) n++;
    return n;
  }

  var api = {
    QUEST_COUNT: QUEST_COUNT, QUEST_REWARD: QUEST_REWARD, ALL_BONUS: ALL_BONUS, STREAK_REWARDS: STREAK_REWARDS,
    MILESTONES: MILESTONES, POOL: POOL, DAY_MS: DAY_MS, STREAK_BONUS: STREAK_BONUS, SET_REWARD: SET_REWARD,
    pickIds: pickIds, ensureDay: ensureDay, today: today, claimQuest: claimQuest,
    streakInfo: streakInfo, checkIn: checkIn, milestones: milestones, claimMilestones: claimMilestones,
    setsInfo: setsInfo, claimSets: claimSets, pending: pending
  };

  if (isNode) module.exports = api;
  else root.TurtleQuests = api;
})(typeof window !== 'undefined' ? window : globalThis);
