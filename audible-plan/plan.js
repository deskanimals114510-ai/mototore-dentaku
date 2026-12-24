// オーディブルの2プランの比較。入力値はこの端末の中だけで計算し、数字そのものは送らない(GA4には区分だけ)。
// 料金・リンクを変える時は、親フォルダのapp.js・charts.jsとこのページの本文・表も一緒に直す。
(function () {
  'use strict';
  var LINKS = {
    audible: 'https://www.amazon.co.jp/b/ref=adbl_JP_as_0068?ie=UTF8&node=7471076051&tag=mototore03-22',
    music: 'https://www.amazon.co.jp/music/unlimited/?tag=mototore03-22'
  };
  // Music Unlimitedの個人プラン(公式の申し込みページ、2026-12-25確認)。毎月1冊のオーディオブックが付く
  var MUSIC_FEE = { member: 1080, non: 1180 };
  var TRIAL_NOTE = '無料体験は対象の人だけが使えます。期間が終わると自動で有料に切り替わるので、続けない場合は期間内に解約してください。';
  var MEMBER_OFF = 0.3;  // プレミアム会員の単品割引(公式ヘルプ「休会方法」、2026-12-24確認)
  var S = 'スタンダード', P = 'プレミアム', M = 'Music Unlimited';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('plan-form');
  var touched = false, answered = false, gaTimer = null, liveTimer = null, lastSig = '';

  function num(id) {
    var el = $(id), v = parseFloat(el.value);
    if (!isFinite(v) || v < 0) return 0;
    return Math.min(v, parseFloat(el.max));
  }
  function n(v) { return v.toLocaleString('ja-JP'); }
  function signed(v) { return v > 0 ? '+' + n(v) + '円 得' : v < 0 ? '−' + n(-v) + '円 損' : '±0円'; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // 月hours時間聴く時の、各プランの得(円)。比べる元は「今の音楽サブスクのまま、本は1冊ずつ買う」
  function plansAt(r, hours) {
    var books = hours / r.bookHours;
    // free=Music Unlimitedに付いてくる月1冊。対象外の本から先に使い、残りの分だけオーディブルの得に数える
    function audible(free) {
      var need = Math.max(books - free, 0), extra = Math.max(books * (1 - r.share) - free, 0);
      return {
        // スタンダードは全作品から月1冊まで
        s: Math.min(need, 1) * r.price - r.feeS,
        // プレミアムは対象の本が聴き放題。対象外の本は会員割引で買う
        p: need * r.price - extra * r.price * (1 - MEMBER_OFF) - r.feeP
      };
    }
    var a = audible(r.music === 'mu' ? 1 : 0);
    var list = [{ name: S, premium: false, net: a.s, fee: r.feeS }, { name: P, premium: true, net: a.p, fee: r.feeP }];
    if (r.music !== 'other') return list;
    var m = Math.min(books, 1) * r.price + r.musicNow - r.feeM, b = audible(1);
    list[0].fee += r.musicNow;
    list[1].fee += r.musicNow;
    list.push({ name: M, music: true, premium: false, net: m, fee: r.feeM });
    // 替えたうえで足す形は、1つだけ選ぶより得な時だけ並べる
    var single = Math.max(a.s, a.p, m);
    [{ name: M + ' +' + S, music: true, both: true, premium: false, net: m + b.s, fee: r.feeM + r.feeS },
      { name: M + ' +' + P, music: true, both: true, premium: true, net: m + b.p, fee: r.feeM + r.feeP }
    ].forEach(function (x) { if (x.net > single + 0.5) list.push(x); });
    return list;
  }
  // testを満たす最初の整数の時間(月744時間まで)。なければ0
  function firstHour(r, test) {
    for (var h = 1; h <= 744; h++) if (test(plansAt(r, h))) return h;
    return 0;
  }

  function compute() {
    var share = form.elements.share.value;
    var r = { hours: num('hours'), price: num('price'), bookHours: num('book-hours'), feeS: num('fee-s'), feeP: num('fee-p'), unknown: share === 'unknown' };
    r.share = r.unknown ? 1 : parseFloat(share);
    r.music = form.elements.music.value;
    r.musicNow = num('music-now');
    r.feeM = $('prime').checked ? MUSIC_FEE.member : MUSIC_FEE.non;
    r.feesOk = [$('fee-s'), $('fee-p')].every(function (e) { return isFinite(parseFloat(e.value)); });
    r.musicOk = r.music !== 'other' || r.musicNow > 0;
    r.ok = r.hours > 0 && r.price > 0 && r.bookHours > 0 && r.feesOk && r.musicOk;
    if (!r.ok) return r;
    r.plans = plansAt(r, r.hours)
      .map(function (x) { x.net = Math.round(x.net); return x; });
    function gains(x) { return x.net > 1e-6; }
    r.gainAt = firstHour(r, function (l) { return l.some(gains); });
    // 対象の本だけの条件は、プレミアムでしか得にならない時にだけ添える
    r.gainByPremium = r.gainAt > 0 && plansAt(r, r.gainAt).filter(gains).every(function (x) { return x.premium; });
    r.premiumAt = firstHour(r, function (l) {
      var top = l.reduce(function (a, x) { return x.net > a.net + 1e-6 ? x : a; });
      return top.premium && gains(top);
    });
    return r;
  }

  function bars(r) {
    var box = $('plan-chart');
    box.textContent = '';
    if (!r.ok) return;
    var nets = r.plans.map(function (x) { return x.net; });
    var max = Math.max.apply(null, nets.map(Math.abs).concat(1));
    var loss = Math.min.apply(null, nets) < 0, gain = Math.max.apply(null, nets) > 0;
    box.style.setProperty('--zero', (loss && gain ? 50 : loss ? 100 : 0) + '%');
    r.plans.forEach(function (x) {
      var row = el('div', 'rc-row'), track = el('div', 'rc-track'), b = el('div', 'rc-bar ' + (x.net >= 0 ? 'is-gain' : 'is-loss'));
      b.style.width = Math.abs(x.net) / max * (loss && gain ? 50 : 100) + '%';
      track.appendChild(b);
      row.appendChild(el('span', 'rc-name', x.name));
      row.appendChild(track);
      row.appendChild(el('span', 'rc-val', signed(x.net)));
      box.appendChild(row);
    });
  }

  function ifAll(r) { return r.unknown ? '聴きたい本が全部、聴き放題の対象なら' : ''; }

  function advice(x) {
    if (!x.music) return '今の音楽サブスクのまま、' + x.name + 'に入る';
    return M + 'に替え' + (x.both ? 'て、' + (x.premium ? P : S) + 'も足す' : 'る');
  }

  function render() {
    var r = compute(), msg, hint = '', best = 0, top = [];
    if (!r.ok) {
      msg = !r.feesOk ? 'プランの月額を入れてください。' : !r.musicOk ? '今払っている音楽サブスクの月額を入れてください。' : '時間・1冊の値段・1冊の長さに、0より大きい数字を入れてください。';
    } else {
      var sorted = r.plans.slice().sort(function (a, b) { return b.net - a.net || a.fee - b.fee; });
      best = sorted[0].net;
      top = sorted.filter(function (x) { return x.net === best; });
      if (best <= 0) {
        msg = r.music === 'mu'
          ? 'どちらのプランも、足しても得になりません。Music Unlimitedの月1冊を使い、足りない本だけを1冊ずつ買うほうが' + (best < 0 ? '安い' : '同じか安い') + '計算です。'
          : (r.music === 'other' ? 'どれに入っても' : 'どちらのプランも') + '得になりません。聴きたい本だけを1冊ずつ買うほうが' + (best < 0 ? '安い' : '同じか安い') + '計算です。';
        if (r.gainAt) hint = '得になり始めるのは、' + (r.gainByPremium ? ifAll(r) : '') + '月約' + n(r.gainAt) + '時間からです。';
      } else {
        msg = top.length > 1
          ? top.map(function (x) { return x.name; }).join('と') + 'が同じで、月' + n(best) + '円得な計算です。'
          : r.music === 'mu' ? top[0].name + 'を足すと、月' + n(best) + '円得な計算です。'
          : r.music === 'other' ? 'いちばん得なのは「' + advice(top[0]) + '」で、月' + n(best) + '円得な計算です。'
          : top[0].name + 'のほうが、' + sorted[1].name + 'より月' + n(best - sorted[1].net) + '円得な計算です。';
        if (r.premiumAt) hint = 'プレミアムに入るのがいちばん得になるのは、' + ifAll(r) + '月約' + n(r.premiumAt) + '時間からです。';
      }
    }
    $('summary').textContent = msg;
    $('quick').textContent = !r.ok ? '' : best <= 0 ? 'どれも得にならない' : top.length > 1 ? top.map(function (x) { return x.name; }).join('と') + 'が同じ' : top[0].name + 'が得';
    $('music-result').textContent = !r.ok || r.music === 'none' ? '' : r.music === 'mu'
      ? 'Music Unlimitedは続けて、付いてくる月1冊を先に使い、2冊目からの分で比べています。'
      : 'Music Unlimitedに替える計算は、今の音楽サブスク(月' + n(r.musicNow) + '円)をやめて月' + n(r.feeM) + '円にし、付いてくる月1冊を聴く場合です。' + (best > 0 && top[0].name === M && $('have').checked ? '今のオーディブルもやめる計算です。' : '') + '次の本を選ぶと、前の月の本は聴けません。曲の数や使い勝手の違いは入れていません。';
    $('hint').textContent = hint;
    $('example-note').hidden = touched;
    var caution = $('caution');
    caution.hidden = !(r.ok && r.unknown && best > 0 && top[0].premium);
    caution.textContent = '聴きたい本が全部、聴き放題の対象だとした計算です。対象外の本が多いと、答えが変わることがあります。';
    bars(r);

    // 案内は、自分の数字を入れて得になり、まだ体験していない人にだけ出す
    var offer = $('offer'), services = [];
    offer.textContent = '';
    if (touched && best > 0) {
      if (top[0].music && !$('tried-music').checked) services.push('music');
      if ((!top[0].music || top[0].both) && !$('have').checked && !$('tried').checked) services.push('audible');
    }
    services.forEach(function (service, i) {
      var a = el('a', 'btn-trial');
      a.href = LINKS[service];
      a.target = '_blank';
      a.rel = 'sponsored noopener';
      a.dataset.service = service;
      a.dataset.placement = 'audible_plan';
      a.dataset.rank = String(i + 1);
      a.dataset.net = String(best);
      a.dataset.linkType = 'member_referral';
      a.appendChild(el('span', 'pr-tag', 'PR'));
      a.appendChild(document.createTextNode((service === 'music' ? M : 'オーディブル') + 'の無料体験の条件を見る'));
      a.appendChild(el('span', 'vh', '(Amazonのページが新しいタブで開きます)'));
      offer.appendChild(a);
      offer.appendChild(el('p', 'trial-note', '申し込みの画面で、' + (service === 'music' ? '個人プランになっているかと、' : top.length > 1 ? 'プランと' : (top[0].premium ? P : S) + 'プランになっているかと、') + '無料体験のあとの月額を確かめてください。' + TRIAL_NOTE));
    });
    if (services.length) offer.appendChild(el('p', 'trial-note', '得の額だけで機械的に選んでいます(紹介料の額は関係ありません)。'));

    if (!answered) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () { $('live').textContent = msg + (caution.hidden ? '' : caution.textContent); }, 800);
    clearTimeout(gaTimer);
    if (!r.ok) return;
    var sig = r.music + '/' + r.plans.map(function (x) { return x.net; }).join('/');
    gaTimer = setTimeout(function () {
      if (sig === lastSig || typeof window.gtag !== 'function') return;
      lastSig = sig;
      window.gtag('event', 'calc_complete', {
        top_service: services.length ? services[0] : 'none',
        n_profitable: best > 0 ? 1 : 0,
        n_rows: 1,
        music_band: r.music === 'mu' ? 'unlimited' : r.music === 'other' ? 'paying' : 'none',
        n_links: offer.querySelectorAll('a[data-service]').length,
        entry: 'audible_plan',
        listen_band: r.hours <= 10 ? '1-10' : r.hours <= 30 ? '11-30' : '31+'
      });
    }, 2000);
  }

  // 案内は数字を入れた後だけ。質問に答えただけなら計測だけ、「今入っている」「体験した」だけなら何もしない
  function onInput(e) {
    if (!e || e.target.type === 'number') touched = true;
    if (!e || e.target.type !== 'checkbox') answered = true;
    $('music-other').hidden = form.elements.music.value !== 'other';
    render();
  }
  form.addEventListener('input', onInput);
  document.querySelectorAll('.step[data-step]').forEach(function (b) {
    b.addEventListener('click', function () {
      $('hours').value = String(Math.min(744, Math.max(0, num('hours') + parseFloat(b.dataset.step))));
      onInput();
    });
  });
  $('music-other').hidden = form.elements.music.value !== 'other';
  render();
})();
