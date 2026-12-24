// オーディブルの2プランの比較。入力値はこの端末の中だけで計算し、数字そのものは送らない(GA4には区分だけ)。
// 料金・リンクを変える時は、親フォルダのapp.js・charts.jsとこのページの本文・表も一緒に直す。
(function () {
  'use strict';
  var LINK = 'https://www.amazon.co.jp/b/ref=adbl_JP_as_0068?ie=UTF8&node=7471076051&tag=mototore03-22';
  var TRIAL_NOTE = '無料体験は対象の人だけが使えます。期間が終わると自動で有料に切り替わるので、続けない場合は期間内に解約してください。';
  var MEMBER_OFF = 0.3;  // プレミアム会員の単品割引(公式ヘルプ「休会方法」、2026-12-24確認)
  var S = 'スタンダード', P = 'プレミアム';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('plan-form');
  var touched = false, gaTimer = null, liveTimer = null, lastSig = '';

  function num(id) {
    var el = $(id), v = parseFloat(el.value);
    if (!isFinite(v) || v < 0) return 0;
    return Math.min(v, parseFloat(el.max));
  }
  function n(v) { return v.toLocaleString('ja-JP'); }
  function signed(v) { return v > 0 ? '+' + n(v) + '円 得' : v < 0 ? '−' + n(-v) + '円 損' : '±0円'; }
  // limitを上回る最初の整数の時間
  function over(limit) { return Math.floor(limit + 1e-9) + 1; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function compute() {
    var share = form.elements.share.value;
    var r = { hours: num('hours'), price: num('price'), bookHours: num('book-hours'), feeS: num('fee-s'), feeP: num('fee-p'), unknown: share === 'unknown' };
    r.share = r.unknown ? 1 : parseFloat(share);
    r.feesOk = [$('fee-s'), $('fee-p')].every(function (e) { return isFinite(parseFloat(e.value)); });
    r.ok = r.hours > 0 && r.price > 0 && r.bookHours > 0 && r.feesOk;
    if (!r.ok) return r;
    r.books = r.hours / r.bookHours;
    // スタンダードは全作品から月1冊まで。プレミアムは対象の本が聴き放題、対象外の本は会員割引で買う分だけ得
    var rate = r.share + (1 - r.share) * MEMBER_OFF;
    r.netS = Math.round(Math.min(r.books, 1) * r.price - r.feeS);
    r.netP = Math.round(r.books * rate * r.price - r.feeP);
    r.switchAt = over(r.bookHours * (1 + (r.feeP - r.feeS) / r.price) / rate);
    r.premiumAt = over(r.bookHours * r.feeP / r.price / rate);
    r.standardAt = r.price > r.feeS ? over(r.bookHours * r.feeS / r.price) : 0;
    return r;
  }

  function bars(r) {
    var box = $('plan-chart');
    box.textContent = '';
    if (!r.ok) return;
    var max = Math.max(Math.abs(r.netS), Math.abs(r.netP), 1);
    var loss = Math.min(r.netS, r.netP) < 0, gain = Math.max(r.netS, r.netP) > 0;
    box.style.setProperty('--zero', (loss && gain ? 50 : loss ? 100 : 0) + '%');
    [[S, r.netS], [P, r.netP]].forEach(function (x) {
      var row = el('div', 'rc-row'), track = el('div', 'rc-track'), b = el('div', 'rc-bar ' + (x[1] >= 0 ? 'is-gain' : 'is-loss'));
      b.style.width = Math.abs(x[1]) / max * (loss && gain ? 50 : 100) + '%';
      track.appendChild(b);
      row.appendChild(el('span', 'rc-name', x[0]));
      row.appendChild(track);
      row.appendChild(el('span', 'rc-val', signed(x[1])));
      box.appendChild(row);
    });
  }

  function render() {
    var r = compute(), msg, hint = '', best = 0;
    if (!r.ok) {
      msg = r.feesOk ? '時間・1冊の値段・1冊の長さに、0より大きい数字を入れてください。' : 'プランの月額を入れてください。';
    } else {
      best = Math.max(r.netS, r.netP);
      if (best <= 0) {
        msg = 'どちらのプランも得になりません。聴きたい本だけを1冊ずつ買うほうが' + (best < 0 ? '安い' : '同じか安い') + '計算です。';
        hint = r.standardAt ? 'スタンダードが月額を上回るのは、月約' + n(r.standardAt) + '時間からです。' : 'プレミアムが月額を上回るのは、月約' + n(r.premiumAt) + '時間からです。';
      } else if (r.netS === r.netP) {
        msg = 'どちらのプランも同じで、月' + n(best) + '円得な計算です。';
      } else {
        var isP = r.netP > r.netS;
        msg = (isP ? P : S) + 'のほうが、もう片方より月' + n(Math.abs(r.netP - r.netS)) + '円得な計算です。';
        // 1冊がスタンダードの月額以下なら、分かれ目の下は両方損なので、プレミアムが月額を上回る時間だけ出す
        if (r.feeP >= r.feeS) hint = r.standardAt ? '2つのプランの分かれ目は、' + (r.unknown ? '聴きたい本が全部、聴き放題の対象なら' : '') + '月約' + n(r.switchAt) + '時間です。' : 'プレミアムが月額を上回るのは、月約' + n(r.premiumAt) + '時間からです。';
      }
    }
    $('summary').textContent = msg;
    $('quick').textContent = !r.ok ? '' : best <= 0 ? 'どちらも得にならない' : r.netS === r.netP ? 'どちらも同じ' : (r.netP > r.netS ? P : S) + 'が得';
    $('hint').textContent = hint;
    $('example-note').hidden = touched;
    var caution = $('caution');
    caution.hidden = !(r.ok && r.unknown && r.netP > r.netS && best > 0);
    caution.textContent = '聴きたい本が全部、聴き放題の対象だとした計算です。対象外の本が多いと、答えが変わることがあります。';
    bars(r);

    // 案内は、自分の数字を入れて得になり、まだ体験していない人にだけ出す
    var offer = $('offer'), canTry = !$('have').checked && !$('tried').checked;
    offer.textContent = '';
    if (touched && best > 0 && canTry) {
      var a = el('a', 'btn-trial');
      a.href = LINK;
      a.target = '_blank';
      a.rel = 'sponsored noopener';
      a.dataset.service = 'audible';
      a.dataset.placement = 'audible_plan';
      a.dataset.rank = '1';
      a.dataset.net = String(best);
      a.dataset.linkType = 'member_referral';
      a.appendChild(el('span', 'pr-tag', 'PR'));
      a.appendChild(document.createTextNode('オーディブルの無料体験の条件を見る'));
      a.appendChild(el('span', 'vh', '(Amazonのページが新しいタブで開きます)'));
      offer.appendChild(a);
      offer.appendChild(el('p', 'trial-note', '申し込みの画面で、' + (r.netS === r.netP ? 'プランと' : (r.netP > r.netS ? P : S) + 'プランになっているかと、') + '無料体験のあとの月額を確かめてください。' + TRIAL_NOTE));
    }

    if (!touched) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () { $('live').textContent = msg + (caution.hidden ? '' : caution.textContent); }, 800);
    clearTimeout(gaTimer);
    if (!r.ok) return;
    var sig = r.netS + '/' + r.netP;
    gaTimer = setTimeout(function () {
      if (sig === lastSig || typeof window.gtag !== 'function') return;
      lastSig = sig;
      window.gtag('event', 'calc_complete', {
        top_service: best > 0 && canTry ? 'audible' : 'none',
        n_profitable: best > 0 ? 1 : 0,
        n_rows: 1,
        n_links: offer.querySelectorAll('a[data-service]').length,
        entry: 'audible_plan',
        listen_band: r.hours <= 10 ? '1-10' : r.hours <= 30 ? '11-30' : '31+'
      });
    }, 2000);
  }

  // 「今入っている」「体験した」だけでは、例の数字のままなので計測も案内もしない
  function onInput(e) { if (!e || e.target.type !== 'checkbox') touched = true; render(); }
  form.addEventListener('input', onInput);
  document.querySelectorAll('.step[data-step]').forEach(function (b) {
    b.addEventListener('click', function () {
      $('hours').value = String(Math.min(744, Math.max(0, num('hours') + parseFloat(b.dataset.step))));
      onInput();
    });
  });
  render();
})();
