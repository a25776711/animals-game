const assert = require('node:assert/strict');
const P = require('./progress.js');
const E = require('./economy.js');
const Q = require('./quests.js');

const t = (name, fn) => { fn(); console.log('ok  -', name); };
const TW = 8 * 3600000;
const at = (y, m, d, h = 12) => Date.UTC(y, m - 1, d, h) - TW;

function fresh(now = at(2026, 11, 10)) {
  const p = P.defaultProfile();
  P.record(p, 'open', {}, now);
  return p;
}

function play(p, stat, n, now) {
  p.stats[stat] += n;
  P.touch(p, now);
}

t('每天的 3 個任務是固定的：同一天一樣、不重複、都來自任務池', () => {
  const a = Q.pickIds('2026-11-10');
  assert.equal(a.length, 3);
  assert.equal(new Set(a).size, 3);
  assert.deepEqual(Q.pickIds('2026-11-10'), a);
  a.forEach((id) => assert.ok(Q.POOL.some((q) => q.id === id)));
});

t('連續幾天的組合不會每天都一樣', () => {
  const seen = new Set();
  for (let d = 1; d <= 20; d++) seen.add(Q.pickIds('2026-11-' + String(d).padStart(2, '0')).join(','));
  assert.ok(seen.size >= 4, String(seen.size));
});

t('新的一天第一次看：記下現在的數字當起點，進度從 0 開始', () => {
  const p = fresh();
  play(p, 'opened', 50, at(2026, 11, 10));
  const list = Q.today(p, at(2026, 11, 10));
  assert.equal(p.q.day, '2026-11-10');
  list.forEach((q) => assert.equal(q.progress, 0));
  assert.equal(p.q.base.opened, p.stats.opened);
});

t('進度是起點之後增加的量，達標才能領，領過不能再領', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  const list = Q.today(p, now);
  const q0 = list[0];
  const def = Q.POOL.find((x) => x.id === q0.id);
  play(p, def.stat, def.target - 1, now);
  assert.equal(Q.today(p, now)[0].progress, def.target - 1);
  assert.equal(Q.claimQuest(p, 0, now).ok, false);
  play(p, def.stat, 5, now);
  const after = Q.today(p, now)[0];
  assert.equal(after.progress, def.target);
  assert.ok(after.ready);
  const before = p.wallet.turtles;
  const r = Q.claimQuest(p, 0, now);
  assert.deepEqual([r.ok, r.reward, r.bonus], [true, Q.QUEST_REWARD, 0]);
  assert.equal(p.wallet.turtles, before + Q.QUEST_REWARD);
  assert.equal(Q.claimQuest(p, 0, now).ok, false);
  assert.equal(p.wallet.turtles, before + Q.QUEST_REWARD);
});

t('三個都領完，最後一個額外多送全勤獎勵', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  const list = Q.today(p, now);
  list.forEach((q) => {
    const def = Q.POOL.find((x) => x.id === q.id);
    play(p, def.stat, def.target, now);
  });
  const start = p.wallet.turtles;
  const r1 = Q.claimQuest(p, 0, now);
  const r2 = Q.claimQuest(p, 1, now);
  const r3 = Q.claimQuest(p, 2, now);
  assert.deepEqual([r1.bonus, r2.bonus, r3.bonus], [0, 0, Q.ALL_BONUS]);
  assert.equal(p.wallet.turtles, start + 3 * Q.QUEST_REWARD + Q.ALL_BONUS);
});

t('跨過台灣午夜：任務重抽、起點重記、領取紀錄清掉', () => {
  const p = fresh(at(2026, 11, 10, 23));
  const q = Q.today(p, at(2026, 11, 10, 23));
  const def = Q.POOL.find((x) => x.id === q[0].id);
  play(p, def.stat, def.target, at(2026, 11, 10, 23));
  Q.claimQuest(p, 0, at(2026, 11, 10, 23));
  assert.equal(p.q.done[0], true);
  const next = Q.today(p, at(2026, 11, 11, 0));
  assert.equal(p.q.day, '2026-11-11');
  assert.deepEqual(p.q.done, [false, false, false]);
  next.forEach((x) => assert.equal(x.progress, 0));
});

t('台灣 23:59 和 00:01 差兩分鐘就算兩天，不是照 UTC 算', () => {
  const p = fresh(at(2026, 11, 10, 23));
  Q.ensureDay(p, Date.UTC(2026, 10, 10, 15, 59) );
  assert.equal(p.q.day, '2026-11-10');
  Q.ensureDay(p, Date.UTC(2026, 10, 10, 16, 1));
  assert.equal(p.q.day, '2026-11-11');
});

t('選了雲端進度、數字比起點還小：進度算 0，不會卡成負的', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  play(p, 'opened', 100, now);
  Q.today(p, now);
  p.stats.opened = 10;
  const list = Q.today(p, now);
  list.forEach((q) => assert.ok(q.progress >= 0));
  assert.ok(p.q.base.opened <= p.stats.opened);
});

t('連續登入：第一天 10、隔天 15、一路到第 7 天 60，第 8 天回到 10 但天數繼續算', () => {
  const p = fresh(at(2026, 11, 1));
  const got = [];
  for (let d = 1; d <= 8; d++) {
    const r = Q.checkIn(p, at(2026, 11, d));
    assert.equal(r.ok, true);
    assert.equal(r.streak, d);
    got.push(r.reward);
  }
  assert.deepEqual(got, [10, 15, 20, 25, 30, 40, 60, 10]);
});

t('同一天不能簽兩次，也不會重複給錢', () => {
  const p = fresh(at(2026, 11, 1));
  assert.equal(Q.checkIn(p, at(2026, 11, 1, 9)).ok, true);
  const money = p.wallet.turtles;
  assert.equal(Q.checkIn(p, at(2026, 11, 1, 22)).ok, false);
  assert.equal(p.wallet.turtles, money);
  assert.equal(Q.streakInfo(p, at(2026, 11, 1, 22)).claimed, true);
});

t('漏簽一天就從 1 重新算', () => {
  const p = fresh(at(2026, 11, 1));
  Q.checkIn(p, at(2026, 11, 1));
  Q.checkIn(p, at(2026, 11, 2));
  Q.checkIn(p, at(2026, 11, 3));
  assert.equal(p.q.streak, 3);
  const info = Q.streakInfo(p, at(2026, 11, 5));
  assert.equal(info.streak, 0);
  assert.equal(info.reward, 10);
  const r = Q.checkIn(p, at(2026, 11, 5));
  assert.equal(r.streak, 1);
});

t('跨月、跨年也算連續', () => {
  const p = fresh(at(2026, 12, 31));
  Q.checkIn(p, at(2026, 12, 31));
  const r = Q.checkIn(p, at(2027, 1, 1));
  assert.equal(r.streak, 2);
});

function withCards(p, n) {
  p.cards = {};
  let i = 0;
  for (let c = 0; c < 10 && i < n; c++) for (let r = 0; r < 4 && i < n; r++, i++) p.cards[c + '-' + r] = 1;
}

t('圖鑑里程碑：集到才亮，一次領走所有已達成的，領過不再領', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  withCards(p, 5);
  assert.deepEqual(Q.milestones(p).map((m) => m.state), ['locked', 'locked', 'locked', 'locked']);
  assert.equal(Q.claimMilestones(p, now).ok, false);
  withCards(p, 18);
  assert.deepEqual(Q.milestones(p).map((m) => m.state), ['ready', 'ready', 'locked', 'locked']);
  const before = p.wallet.turtles;
  const r = Q.claimMilestones(p, now);
  assert.deepEqual([r.ok, r.reward, r.count], [true, 90, 2]);
  assert.equal(p.wallet.turtles, before + 90);
  assert.deepEqual(Q.milestones(p).map((m) => m.state), ['claimed', 'claimed', 'locked', 'locked']);
  assert.equal(Q.claimMilestones(p, now).ok, false);
  withCards(p, 30);
  assert.deepEqual(Q.milestones(p).map((m) => m.state), ['claimed', 'claimed', 'ready', 'locked']);
  assert.equal(Q.claimMilestones(p, now).reward, 100);
});

t('集滿 40 種也不會超過里程碑數量', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  withCards(p, 40);
  Q.claimMilestones(p, now);
  assert.equal(p.q.mile, Q.MILESTONES.length);
  assert.equal(Q.claimMilestones(p, now).ok, false);
});

t('可領的東西數量：給首頁小紅點用', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  assert.equal(Q.pending(p, now), 1);
  Q.checkIn(p, now);
  assert.equal(Q.pending(p, now), 0);
  withCards(p, 8);
  assert.equal(Q.pending(p, now), 2);
});

t('存檔：q 會跟著 normalize 來回不變，舊存檔沒有 q 也能讀', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  Q.today(p, now);
  Q.checkIn(p, now);
  assert.deepEqual(P.normalize(JSON.parse(JSON.stringify(p))).q, p.q);
  const old = JSON.parse(JSON.stringify(p));
  delete old.q;
  const read = P.normalize(old);
  assert.deepEqual(read.q, P.defaultProfile().q);
});

t('存檔：被亂改的 q 會被整理成安全的值', () => {
  const p = P.normalize({ v: 2, rev: 1, q: { day: 'x', base: { opened: -5, pairs: 'a' }, done: [1, true], streak: -3, last: 9, mile: 99 } });
  assert.equal(p.q.day, '');
  assert.equal(p.q.base.opened, 0);
  assert.equal(p.q.base.pairs, 0);
  assert.deepEqual(p.q.done, [false, true, false]);
  assert.equal(p.q.streak, 0);
  assert.equal(p.q.last, '');
  assert.ok(p.q.mile <= Q.MILESTONES.length);
  assert.equal(P.normalize({ q: { sets: 99999 } }).q.sets, 99999 & 1023);
  assert.equal(P.normalize({ q: { sets: -4 } }).q.sets, 0);
});

t('同步比對把 q 也算進去：任務進度不同就是不同份存檔', () => {
  const now = at(2026, 11, 10);
  const a = fresh(now);
  Q.today(a, now);
  const b = P.clone(a);
  assert.ok(P.sameContent(a, b));
  b.q.streak = 5;
  assert.equal(P.sameContent(a, b), false);
});

t('連續登入加碼：第 7、14、30 天額外送，其他天沒有', () => {
  const p = fresh(at(2026, 11, 1));
  const bonus = {};
  let total = 0;
  for (let d = 1; d <= 31; d++) {
    const before = p.wallet.turtles;
    const r = Q.checkIn(p, at(2026, 11, 1) + (d - 1) * 86400000);
    assert.equal(r.ok, true);
    assert.equal(r.streak, d);
    if (r.bonus) bonus[d] = r.bonus;
    assert.equal(p.wallet.turtles - before, r.reward + r.bonus);
    total += r.bonus;
  }
  assert.deepEqual(bonus, { 7: 50, 14: 100, 30: 300 });
  assert.equal(total, 450);
});

t('連續登入：下一次簽到的加碼會先顯示在 streakInfo 裡', () => {
  const p = fresh(at(2026, 11, 1));
  for (let d = 1; d <= 6; d++) Q.checkIn(p, at(2026, 11, d));
  const info = Q.streakInfo(p, at(2026, 11, 7));
  assert.deepEqual([info.nextStreak, info.reward, info.bonus], [7, 60, 50]);
});

t('集成套：一種顏色 4 種稀有度都有才亮，一次領走全部、每種 40，領過不再領', () => {
  const now = at(2026, 11, 10);
  const p = fresh(now);
  p.cards = { '0-0': 1, '0-1': 1, '0-2': 1 };
  assert.equal(Q.setsInfo(p)[0].state, 'locked');
  assert.equal(Q.claimSets(p, now).ok, false);
  p.cards['0-3'] = 2;
  for (let r = 0; r < 4; r++) p.cards['9-' + r] = 1;
  const states = Q.setsInfo(p).map((s) => s.state);
  assert.deepEqual([states[0], states[1], states[9]], ['ready', 'locked', 'ready']);
  const before = p.wallet.turtles;
  const r = Q.claimSets(p, now);
  assert.deepEqual([r.ok, r.reward, r.count], [true, 80, 2]);
  assert.equal(p.wallet.turtles, before + 80);
  assert.equal(p.q.sets, (1 << 0) | (1 << 9));
  assert.deepEqual(Q.setsInfo(p).filter((s) => s.state === 'claimed').map((s) => s.color), [0, 9]);
  assert.equal(Q.claimSets(p, now).ok, false);
  for (let r2 = 0; r2 < 4; r2++) p.cards['4-' + r2] = 1;
  assert.equal(Q.claimSets(p, now).reward, 40);
});

t('存檔：集成套的領取紀錄會跟著 normalize 來回不變', () => {
  const p = fresh(at(2026, 11, 10));
  p.q.sets = 0b1000000001;
  assert.equal(P.normalize(JSON.parse(JSON.stringify(p))).q.sets, 0b1000000001);
});

console.log('\n全部通過');
