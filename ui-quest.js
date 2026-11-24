(function (root) {
  'use strict';

  var Q = root.TurtleQuests;

  function create(app) {
    var screen = document.getElementById('questScreen');

    function bar(value, max) {
      var wrap = app.el('div', 'ach-bar');
      var fill = app.el('i');
      fill.style.width = Math.round(Math.min(1, value / max) * 100) + '%';
      wrap.appendChild(fill);
      return wrap;
    }

    function row(title, detail, progress, button, tag, dim) {
      var r = app.el('div', 'slot' + (dim ? ' claimed' : ''));
      var info = app.el('div', 'quest-info');
      info.appendChild(app.el('div', 'when', title));
      info.appendChild(app.el('div', 'state', detail));
      if (progress) info.appendChild(progress);
      r.appendChild(info);
      if (button) r.appendChild(button);
      else if (tag) r.appendChild(app.el('div', 'state', tag));
      return r;
    }

    function claimButton(text, onClick) {
      var b = app.el('button', 'btn claim', text);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    }

    function reward(n, extra) {
      app.fx('coin');
      app.toastText('+' + n + ' 隻烏龜' + (extra || ''), true);
      app.save();
      render();
    }

    function render() {
      var el = app.el;
      var p = app.profile();
      var now = Date.now();
      screen.innerHTML = '';
      screen.appendChild(el('h2', 'heading', '每日任務'));
      screen.appendChild(app.walletRow(['turtles']));

      var info = Q.streakInfo(p, now);
      screen.appendChild(el('h3', 'section-title', '連續登入'));
      var streakList = el('div', 'slot-list');
      if (info.claimed) {
        streakList.appendChild(row('已連續 ' + info.streak + ' 天', '今天簽到好了，明天再來領 +' + info.reward + (info.bonus ? '，再加碼 +' + info.bonus : '') + ' 隻烏龜', null, null, '已簽到', false));
      } else {
        var days = info.streak > 0 ? '已連續 ' + info.streak + ' 天' : '從今天開始算';
        var btn = claimButton('簽到 +' + (info.reward + info.bonus), function () {
          var r = Q.checkIn(app.profile(), Date.now());
          if (r.ok) reward(r.reward + r.bonus, '（連續 ' + r.streak + ' 天' + (r.bonus ? '，加碼 +' + r.bonus : '') + '）');
        });
        streakList.appendChild(row(days, '今天簽到可以領 ' + info.reward + (info.bonus ? ' + 加碼 ' + info.bonus : '') + ' 隻烏龜，漏一天會從頭算', null, btn));
      }
      screen.appendChild(streakList);

      screen.appendChild(el('h3', 'section-title', '今日任務'));
      var quests = el('div', 'slot-list');
      Q.today(p, now).forEach(function (q) {
        var detail = q.progress + ' / ' + q.target;
        if (q.done) {
          quests.appendChild(row(q.name, detail, null, null, '已領取', true));
          return;
        }
        var btn = q.ready ? claimButton('領取 +' + Q.QUEST_REWARD, function () {
          var r = Q.claimQuest(app.profile(), q.index, Date.now());
          if (r.ok) reward(r.reward + r.bonus, r.bonus ? '（全勤獎勵 +' + r.bonus + '）' : '');
        }) : null;
        quests.appendChild(row(q.name, detail, q.ready ? null : bar(q.progress, q.target), btn));
      });
      screen.appendChild(quests);
      screen.appendChild(el('p', 'game-note', '三個都領完再送 ' + Q.ALL_BONUS + '。每天 00:00（台灣時間）換新任務。'));

      screen.appendChild(el('h3', 'section-title', '圖鑑獎勵'));
      var marks = Q.milestones(p);
      var list = el('div', 'slot-list');
      marks.forEach(function (m) {
        var title = '集到 ' + m.need + ' 種卡片';
        if (m.state === 'claimed') list.appendChild(row(title, '+' + m.reward + ' 隻烏龜', null, null, '已領取', true));
        else list.appendChild(row(title, m.have + ' / ' + m.need + '　獎勵 +' + m.reward, m.state === 'ready' ? null : bar(m.have, m.need), null, m.state === 'ready' ? '可領取' : '', false));
      });
      screen.appendChild(list);
      if (marks.some(function (m) { return m.state === 'ready'; })) {
        var all = el('button', 'btn primary', '領取圖鑑獎勵');
        all.type = 'button';
        all.addEventListener('click', function () {
          var r = Q.claimMilestones(app.profile(), Date.now());
          if (r.ok) reward(r.reward);
        });
        screen.appendChild(all);
      }
      var sets = Q.setsInfo(p);
      var done = sets.filter(function (s) { return s.state !== 'locked'; }).length;
      var ready = sets.filter(function (s) { return s.state === 'ready'; }).length;
      screen.appendChild(el('h3', 'section-title', '集成套'));
      var setList = el('div', 'slot-list');
      setList.appendChild(row('一種顏色的 4 種稀有度都集到', done + ' / ' + sets.length + ' 種　每種 +' + Q.SET_REWARD + ' 隻烏龜', ready ? null : bar(done, sets.length), null, ready ? '可領取' : '', false));
      screen.appendChild(setList);
      if (ready) {
        var claimSets = el('button', 'btn primary', '領取集成套獎勵（' + ready + ' 種）');
        claimSets.type = 'button';
        claimSets.addEventListener('click', function () {
          var r = Q.claimSets(app.profile(), Date.now());
          if (r.ok) reward(r.reward);
        });
        screen.appendChild(claimSets);
      }
      app.refreshWallets();
    }

    return {
      open: function () {
        render();
        app.show('quest');
      }
    };
  }

  root.TurtleQuestUI = { create: create };
})(window);
