/* 셈판 — 내 집 마련 대출 통합 비교 계산기 (화면 렌더링)
 * 계산 로직은 assets/home-loan-calc.js (HLC), 상수는 data/constants-2026.js (LIFECALC.homeLoan).
 * 2026.12.25 — 체증식 분할상환 · 우대금리 체크/직접 입력 · 신생아 특례 1~5년/6년차 전환 2구간 표시
 */
(function () {
  'use strict';

  var S = window.SEM;
  var K = window.KIT;
  var C = window.LIFECALC;
  var HL = window.HLC;
  var H = C.homeLoan;
  var $ = K.$;

  var HOUSE_LABEL = {
    single: '미혼 단독',
    newlywed: '신혼 (혼인 7년 이내)',
    married: '일반 기혼',
    birth: '2년 내 출산'
  };
  var REPAY_LABEL = { ep: '원리금균등', pr: '원금균등', gr: '체증식 분할상환' };
  var RATE_TYPE_LABEL = { variable: '변동금리', five: '5년 단위 변동', ten: '10년 고정 후 변동', fixed: '만기까지 고정' };
  var rateTypeHelpDefault = '';

  function wonOf(id) {
    /* 입력 단위: 만원 → 원 */
    return S.toNumber($(id).value) * 10000;
  }

  function numOf(id) {
    var n = parseFloat(String($(id).value || '').replace(/[^0-9.]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function won(n) {
    return S.comma(Math.round(Number(n) || 0)) + '원';
  }

  function pct(n) {
    return (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
  }

  function isChecked(id) {
    var el = $(id);
    return !!(el && el.checked);
  }

  function prefVal(id) {
    var el = $(id);
    if (!el) return 0;
    var v = parseFloat(String(el.value || '').replace(/[^0-9.]/g, ''));
    return isFinite(v) ? v : 0;
  }

  function readPref() {
    var ddBase = prefVal('hl-pref-dd-base');
    var dd = ddBase + prefVal('hl-pref-dd-saving')
      + (isChecked('hl-pref-dd-contract') ? 0.1 : 0)
      + (isChecked('hl-pref-dd-small') ? 0.1 : 0)
      + (isChecked('hl-pref-dd-repay') ? 0.2 : 0)
      + (isChecked('hl-pref-dd-local') ? 0.2 : 0);
    var nb = prefVal('hl-pref-nb-extra') + prefVal('hl-pref-nb-old') + prefVal('hl-pref-nb-saving')
      + (isChecked('hl-pref-nb-contract') ? 0.1 : 0)
      + (isChecked('hl-pref-nb-small') ? 0.1 : 0)
      + (isChecked('hl-pref-nb-repay') ? 0.2 : 0)
      + (isChecked('hl-pref-nb-local') ? 0.2 : 0);
    var bg = prefVal('hl-pref-bg-lowbirth') + prefVal('hl-pref-bg-child')
      + (isChecked('hl-pref-bg-single') ? 0.7 : 0)
      + (isChecked('hl-pref-bg-disabled') ? 0.7 : 0)
      + (isChecked('hl-pref-bg-multi') ? 0.7 : 0)
      + (isChecked('hl-pref-bg-youth') ? 0.1 : 0)
      + (isChecked('hl-pref-bg-green') ? 0.1 : 0)
      + (isChecked('hl-pref-bg-unsold') ? 0.2 : 0)
      + (isChecked('hl-pref-bg-fraud') ? 1.0 : 0);
    var direct = prefVal('hl-pref-direct');
    return {
      didimdol: r2(dd),
      newborn: r2(nb),
      bogeum: r2(bg),
      bogeumEcontract: isChecked('hl-pref-bg-econtract') ? 0.1 : 0,
      direct: Math.max(0, Math.min(1.5, r2(direct))),
      didimdolCap: ddBase >= 0.7 ? 0.7 : 0.5
    };
  }

  function readInput() {
    var house = $('hl-house').value;
    var region = $('hl-region').value;
    var rateSel = $('hl-ratetype');
    var localCutEl = $('hl-local-cut');
    return {
      house: house,
      birthNewlywed: $('hl-birth-newlywed').checked,
      selfIncome: wonOf('hl-self'),
      spouseIncome: house === 'single' ? 0 : wonOf('hl-spouse'),
      firstHome: $('hl-first').value === 'yes',
      price: wonOf('hl-price'),
      region: region,
      localCut: localCutEl ? localCutEl.checked : region === 'local',
      regulated: $('hl-regulated').checked,
      area: numOf('hl-area'),
      loan: wonOf('hl-loan'),
      years: parseInt($('hl-years').value, 10) || 30,
      repay: $('hl-repay').value,
      under40: $('hl-under40').checked,
      rateType: rateSel ? rateSel.value : 'variable',
      pref: readPref(),
      assetOver: $('hl-asset-over').checked,
      bankRate: numOf('hl-bank-rate') || H.bank.defaultRate
    };
  }

  function badgeClass(b) {
    return b === 'ok' ? 'is-ok' : (b === 'warn' ? 'is-warn' : 'is-no');
  }

  function shortWon(n) {
    return S.korean(Math.round(Number(n) || 0));
  }

  function dsrLabel(p) {
    if (p.dsrPct == null) return '—';
    return p.dsrPct.toFixed(1) + '%';
  }

  function hasSwitch(p) {
    return !!(p.switchInfo && p.stageInfo && p.stageInfo.length > 1);
  }

  /* 카드·표 공용: 월 납입액 셀 */
  function payCell(p, ctx) {
    if (p.repayMethod === 'gr') {
      return '초회차 ' + won(p.firstPay) + '<span class="hl-arrow"> → </span>최종 ' + won(p.lastPay);
    }
    if (p.repayMethod === 'pr') {
      return won(p.firstPay) + '<span class="hl-arrow"> → </span>' + won(p.lastPay);
    }
    if (hasSwitch(p)) {
      return won(p.firstPay) + '<span class="hl-arrow"> → </span>6년차 ' + won(p.stageInfo[1].firstPay);
    }
    return won(p.monthly);
  }

  function repayTag(p, ctx) {
    if (ctx.repay !== 'gr') return '';
    if (p.repayFallback) return '<span class="hl-repay is-no">' + p.repayBadge + '</span>';
    return '<span class="hl-repay is-ok">' + (p.key === 'bogeum' ? '체증식 · 사전심사' : '체증식 적용') + '</span>';
  }

  function cardHTML(p, ctx) {
    var cls = 'hl-card' + (p.recommended ? ' is-win' : '') + (p.badge === 'no' ? ' is-off' : '');
    var tags = '';
    if (p.recommended) tags += '<span class="hl-pick">추천</span>';
    else if (p.lowestRate) tags += '<span class="hl-pick is-sub">최저금리</span>';
    tags += repayTag(p, ctx);
    tags += '<span class="hl-badge ' + badgeClass(p.badge) + '">' + p.badgeLabel + '</span>';

    var isGr = p.repayMethod === 'gr';
    var sw = hasSwitch(p);
    var mainLabel = isGr ? '체증식 초회차' : REPAY_LABEL[p.repayMethod];
    if (sw) mainLabel += ' · 1~5년';

    var html = '';
    html += '<article class="' + cls + '" data-key="' + p.key + '" data-repay="' + p.repayMethod + '">';
    html += '<div class="hl-card-top"><span class="hl-no">' + p.no + '</span><span class="hl-tags">' + tags + '</span></div>';
    html += '<h3 class="hl-name">' + p.name + '</h3>';
    html += '<p class="hl-sub">' + (p.short !== p.name ? p.short + ' · ' : '') + p.sub + '</p>';
    html += '<p class="hl-reason ' + badgeClass(p.badge) + '">' + p.reason + '</p>';

    html += '<div class="hl-rate-row"><span class="hl-rate-k">' + (p.key === 'newborn' ? '특례금리 (1~5년)' : '기본금리') + '</span><span class="hl-rate-v">' + p.rateText + '</span></div>';
    html += '<p class="hl-rate-note">' + p.rateNote + '</p>';
    var pref = p.prefInfo;
    if (pref && pref.applied > 0) {
      html += '<div class="hl-rate-row is-sub"><span class="hl-rate-k">우대 반영 적용금리</span><span class="hl-rate-v">' + p.effRateText + '</span></div>';
      html += '<p class="hl-rate-note hl-pref-note">우대 −' + pct(pref.applied) + '%p'
        + (pref.beyond ? ' (한도 밖 전자약정 ' + pct(pref.beyond) + '%p 포함)' : '')
        + ' · 상한 ' + pct(pref.cap) + '%p' + (pref.floor != null ? ' · 하한 연 ' + pref.floor.toFixed(1) + '%' : '')
        + (pref.floorHit ? ' · 하한 적용' : '') + '</p>';
    }
    if (sw) {
      html += '<div class="hl-rate-row is-sub"><span class="hl-rate-k">6년차 전환금리 (' + p.switchInfo.label + ')</span><span class="hl-rate-v">연 ' + p.switchInfo.effRate.toFixed(2) + '%</span></div>';
      html += '<p class="hl-rate-note">' + p.switchInfo.note + ' · 대출접수일 기준</p>';
    }
    if (p.termNote) html += '<p class="hl-term">' + p.termNote + '</p>';

    html += '<dl class="hl-stats">';
    html += '<div class="hl-stat is-main"><dt>월 납입액 <small>' + mainLabel + '</small></dt><dd>' + payCell(p, ctx) + '</dd></div>';
    if (isGr) {
      html += '<div><dt>중간 (' + Math.ceil(p.midMonth / 12) + '년차)</dt><dd>' + won(p.midPay) + '</dd></div>';
      html += '<div><dt>최종 회차</dt><dd>' + won(p.lastPay) + '</dd></div>';
    }
    if (sw) {
      var s2 = p.stageInfo[1];
      var s2text = won(s2.firstPay) + (p.repayMethod !== 'ep' ? '<span class="hl-arrow"> → </span>' + won(s2.lastPay) : '');
      html += '<div><dt>6년차 이후 월 납입액 <small>연 ' + s2.rate.toFixed(2) + '% · ' + p.switchInfo.label + '</small></dt><dd>' + s2text + '</dd></div>';
    }
    html += '<div><dt>예상 한도</dt><dd>' + shortWon(p.maxLoan) + '</dd></div>';
    html += '<div><dt>총 이자 (' + p.years + '년' + (sw ? ' · 2구간' : '') + ')</dt><dd>' + shortWon(p.interest) + '</dd></div>';
    html += '<div><dt>총 상환액</dt><dd>' + shortWon(p.total) + '</dd></div>';
    html += '<div><dt>DSR 참고 <small>연 원리금/소득' + (isGr ? ' · 초기 10년 평균' : '') + '</small></dt><dd>' + dsrLabel(p) +
      (p.key === 'bank' && p.dsrStressPct != null ? ' <small>스트레스 ' + p.dsrStressPct.toFixed(1) + '%</small>' : '') + '</dd></div>';
    html += '<div><dt>적용 만기</dt><dd>' + p.years + '년</dd></div>';
    html += '</dl>';

    if (p.shortfall > 0) {
      html += '<p class="hl-short is-warn">희망 ' + shortWon(ctx.loan) + ' > 한도 ' + shortWon(p.maxLoan) + ' · <b>부족분 ' + shortWon(p.shortfall) + '</b></p>';
    } else if (p.badge === 'no') {
      html += '<p class="hl-short is-no">자격 요건 미충족 — 참고용 계산값</p>';
    } else {
      html += '<p class="hl-short is-ok">희망 대출 ' + shortWon(ctx.loan) + ' — 한도 내' + (p.applied < ctx.loan ? '' : ' 충족') + '</p>';
    }

    var extraWarn = p.warnings.filter(function (w) { return w.indexOf('희망 대출') !== 0; });
    if (extraWarn.length) {
      html += '<ul class="hl-warns">' + extraWarn.map(function (w) { return '<li>' + w + '</li>'; }).join('') + '</ul>';
    }

    html += '<p class="hl-limit">' + p.limitText + '</p>';
    if (p.notes && p.notes.length) {
      html += '<ul class="hl-notes">' + p.notes.map(function (n) { return '<li>' + n + '</li>'; }).join('') + '</ul>';
    }
    html += '</article>';
    return html;
  }

  function tableRow(p, ctx) {
    return '<tr' + (p.recommended ? ' class="is-key"' : '') + '>' +
      '<th scope="row">' + p.short + (p.recommended ? '<span class="hl-tbl-pick">추천</span>' : '') +
      (ctx.repay === 'gr' ? '<span class="hl-tbl-repay ' + (p.repayFallback ? 'is-no' : 'is-ok') + '">' + (p.repayFallback ? '체증식 미지원' : '체증식') + '</span>' : '') + '</th>' +
      '<td><span class="hl-badge ' + badgeClass(p.badge) + '">' + p.badgeLabel + '</span></td>' +
      '<td class="num">' + p.rateText + (p.prefInfo && p.prefInfo.applied > 0 ? '<span class="small">적용 ' + p.effRateText + '</span>' : '') + '</td>' +
      '<td class="num">' + shortWon(p.maxLoan) + (p.shortfall > 0 ? '<span class="small">부족 ' + shortWon(p.shortfall) + '</span>' : '') + '</td>' +
      '<td class="num">' + payCell(p, ctx) + '</td>' +
      '<td class="num">' + S.comma(Math.round(p.interest)) + '원</td>' +
      '<td class="num">' + S.comma(Math.round(p.total)) + '원</td>' +
      '<td class="num">' + dsrLabel(p) + '</td>' +
      '</tr>';
  }

  function prefSummary(res) {
    var p = res.products[0].prefInfo, d = res.products[1].prefInfo, b = res.products[2].prefInfo, bk = res.products[3].prefInfo;
    var ctxPref = res.ctx.pref;
    var txt = '체크 합산 — 디딤돌 ' + pct(ctxPref.didimdol) + '%p · 신생아 ' + pct(ctxPref.newborn) + '%p · 보금자리론 ' + pct(ctxPref.bogeum) + '%p'
      + (ctxPref.bogeumEcontract ? '(+전자약정 ' + pct(ctxPref.bogeumEcontract) + '%p)' : '')
      + ' · 직접 ' + pct(ctxPref.direct) + '%p';
    var appliedBits = [];
    if (p && p.applied > 0) appliedBits.push('신생아 −' + pct(p.applied) + '%p');
    if (d && d.applied > 0) appliedBits.push('디딤돌 −' + pct(d.applied) + '%p');
    if (b && b.applied > 0) appliedBits.push('보금자리론 −' + pct(b.applied) + '%p');
    if (appliedBits.length) txt += ' → 상한·하한 반영: ' + appliedBits.join(' · ');
    if (bk) txt += ' · 시중은행은 입력 금리에 직접 반영';
    return txt;
  }

  function render() {
    var input = readInput();
    var res = HL.evaluate(input);
    var ctx = res.ctx;
    var rec = res.recommend;

    /* 입력 상태에 따라 보조 필드 표시/비활성 */
    $('hl-spouse').disabled = ctx.isSingle;
    var bwField = $('hl-birth-newlywed-field');
    if (bwField) bwField.hidden = ctx.house !== 'birth';
    var regField = $('hl-regulated-field');
    if (regField) regField.hidden = ctx.region !== 'metro';
    $('hl-regulated').disabled = ctx.region !== 'metro';

    /* 지방 소재 인하 체크박스: 비수도권일 때만 표시 */
    var localCutField = $('hl-local-cut-field');
    if (localCutField) localCutField.hidden = ctx.region !== 'local';

    /* 금리방식: 체증식(정책대출) 선택 시 만기까지 고정(고정금리) 자동 */
    var rateSel = $('hl-ratetype');
    if (rateSel) {
      var forceFixed = ctx.repay === 'gr' && ctx.under40;
      rateSel.disabled = forceFixed;
      var rateHelp = $('hl-ratetype-help');
      if (rateHelp) {
        rateHelp.innerHTML = forceFixed
          ? '<strong>체증식 분할상환은 고정금리만 선택할 수 있어 만기까지 고정(+0.30%p)</strong>이 내집마련 디딤돌에 자동 적용됩니다. 신생아 특례 디딤돌은 특례기간 고정금리, 아낌e-보금자리론은 만기까지 고정금리입니다.'
          : rateTypeHelpDefault;
      }
    }

    $('hl-income-out').textContent = '부부합산 연소득 ' + S.korean(ctx.income) + (ctx.isDual ? ' (맞벌이)' : ' (외벌이)');
    var prefOut = $('hl-pref-out');
    if (prefOut) prefOut.textContent = prefSummary(res);

    /* 4대 상품 카드 */
    $('hl-cards').innerHTML = res.products.map(function (p) { return cardHTML(p, ctx); }).join('');
    $('hl-table-body').innerHTML = res.products.map(function (p) { return tableRow(p, ctx); }).join('');

    /* 영수증 명세 */
    var rows = '';
    rows += K.row('가구 형태', HOUSE_LABEL[ctx.house] + (ctx.house === 'birth' && ctx.isNewlywed ? ' · 신혼(7년 이내)' : ''), { unit: false });
    rows += K.row('부부합산 연소득', S.korean(ctx.income) + (ctx.isDual ? ' · 맞벌이' : ' · 외벌이'), { unit: false });
    rows += K.row('생애최초 주택구입', ctx.firstHome ? '예' : '아니오', { unit: false, sub: true });
    rows += K.row('주택가격 · 지역', S.korean(ctx.price) + ' · ' + (ctx.region === 'metro' ? '수도권' : '비수도권') + (ctx.localCut ? ' (지방 −0.20%p 적용)' : ''), { unit: false });
    rows += K.row('전용면적', HL.comma(ctx.area) + '㎡', { unit: false, sub: true });
    rows += K.row('희망 대출 · 만기 · 상환', S.korean(ctx.loan) + ' · ' + ctx.years + '년 · ' + (ctx.repay === 'gr' && rec && rec.repayFallback ? '체증식(미지원→원리금균등)' : REPAY_LABEL[ctx.repay]), { unit: false, sub: true });
    rows += '<div class="dashed" style="margin:6px 0"></div>';

    if (rec) {
      rows += K.row('추천 상품', '<strong>' + rec.name + '</strong>' + (rec.short !== rec.name ? ' <small>(' + rec.short + ')</small>' : ''), { unit: false });
      rows += K.row(rec.key === 'newborn' ? '기본 특례금리 (1~5년)' : '기본금리', rec.rateText, { unit: false });
      if (rec.rateType) {
        rows += K.row('금리방식', RATE_TYPE_LABEL[rec.rateType] + ' +' + Number(rec.rateTypeAdd || 0).toFixed(2) + '%p' + (rec.rateTypeForced ? ' (체증식 → 고정 자동)' : ''), { unit: false, sub: true });
      }
      if (rec.prefInfo && rec.prefInfo.applied > 0) {
        rows += K.row('우대금리', '−' + pct(rec.prefInfo.applied) + '%p' + (rec.prefInfo.floorHit ? ' (하한 적용)' : '') + ' → 적용금리 ' + rec.effRateText, { unit: false });
      }
      if (rec.switchInfo) rows += K.row('6년차 전환금리 (' + rec.switchInfo.label + ')', '연 ' + rec.switchInfo.effRate.toFixed(2) + '%', { unit: false });
      rows += K.row('예상 한도', S.comma(rec.maxLoan));
      rows += K.row('적용 대출금액' + (rec.shortfall > 0 ? ' (한도 적용)' : ''), S.comma(rec.applied), { sub: rec.shortfall > 0 });
      if (rec.shortfall > 0) rows += K.row('부족분', S.comma(rec.shortfall), { sub: true });
      if (rec.repayMethod === 'gr') {
        rows += K.row('초회차 월 납입액 (체증식)', S.comma(Math.round(rec.firstPay)));
        rows += K.row('중간 (' + Math.ceil(rec.midMonth / 12) + '년차)', S.comma(Math.round(rec.midPay)));
        rows += K.row('최종 회차 월 납입액', S.comma(Math.round(rec.lastPay)));
      } else if (rec.repayMethod === 'pr') {
        rows += K.row('월 납입액 (원금균등)', S.comma(Math.round(rec.firstPay)) + ' → ' + S.comma(Math.round(rec.lastPay)));
      } else {
        rows += K.row('월 납입액 (원리금균등' + (rec.switchInfo ? ' · 1~5년' : '') + ')', S.comma(Math.round(rec.firstPay)));
      }
      if (rec.switchInfo) {
        var r2s = rec.stageInfo[1];
        rows += K.row('6년차 이후 월 납입액', rec.repayMethod === 'ep' ? S.comma(Math.round(r2s.firstPay)) : S.comma(Math.round(r2s.firstPay)) + ' → ' + S.comma(Math.round(r2s.lastPay)));
      }
      rows += K.row('총 이자' + (rec.switchInfo ? ' (' + rec.years + '년 · 2구간)' : ' (' + rec.years + '년)'), S.comma(rec.interest));
      rows += K.row('총 상환액', S.comma(rec.total));
    } else {
      rows += K.row('추천 상품', '자격 충족 상품 없음', { unit: false });
    }
    $('report-rows').innerHTML = rows;

    if (rec) {
      var isGr = rec.repayMethod === 'gr';
      var sw = hasSwitch(rec);
      var headline = (ctx.repay === 'pr' || isGr) ? rec.firstPay : rec.monthly;
      var capLabel = isGr ? '추천 월 납입액 (체증식 초회차' + (sw ? ' · 1~5년' : '') + ')'
        : (rec.repayMethod === 'pr' ? '추천 월 납입액 (원금균등 첫 달)'
          : '추천 월 납입액 (원리금균등' + (sw ? ' · 1~5년' : '') + ')');
      var tag = rec.short + ' · 연 ' + rec.effRate.toFixed(2) + '%' + (sw ? ' → 6년차 ' + rec.switchInfo.effRate.toFixed(2) + '%' : '') + ' · ' + rec.years + '년';
      K.total(Math.round(headline), {
        cap: capLabel,
        tag: tag,
        sub: '대출 ' + S.won(rec.applied) + ' · 총 이자 ' + S.won(Math.round(rec.interest)) + ' · 총 상환 ' + S.won(Math.round(rec.total))
      });

      var words = '4개 상품 중 자격을 충족하고 희망 대출액을 채우는 상품 가운데 적용금리가 가장 낮은 <strong>' +
        rec.name + (rec.short !== rec.name ? ' (' + rec.short + ')' : '') + '</strong>을 추천합니다. 연 ' + rec.effRate.toFixed(2) + '%'
        + (rec.prefInfo && rec.prefInfo.applied > 0 ? '(우대 ' + pct(rec.prefInfo.applied) + '%p 반영)' : '')
        + (sw ? ' → 6년차 연 ' + rec.switchInfo.effRate.toFixed(2) + '%' : '')
        + ', ' + (isGr ? '체증식 초회차 ' : (rec.repayMethod === 'pr' ? '원금균등 첫 달 ' : '월 ')) + '<strong>' +
        S.won(Math.round(headline)) + '</strong>'
        + (isGr ? ' · 최종 ' + S.won(Math.round(rec.lastPay)) : (rec.repayMethod === 'pr' ? '(첫 달)' : (sw ? '(1~5년)' : '')))
        + ', 총 이자 ' + S.won(Math.round(rec.interest)) + '입니다.';
      if (sw) {
        words += ' 6년차부터는 전환금리 ' + rec.switchInfo.label + ' 연 ' + rec.switchInfo.effRate.toFixed(2) + '%가 적용되어 월 <strong>' + S.won(Math.round(rec.stageInfo[1].firstPay)) + '</strong>으로 바뀝니다.';
      }
      if (ctx.repay === 'gr' && rec.repayFallback) {
        words += ' 체증식 분할상환은 이 상품에서 선택할 수 없어 원리금균등으로 계산했습니다.';
      }
      if (rec.shortfall > 0) {
        words += ' 다만 희망 대출액보다 한도가 ' + S.won(rec.shortfall) + ' 적어, 부족분은 다른 상품·자기자금으로 확인하세요.';
      }
      if (rec.warnings.length) {
        var warnText = rec.warnings.join(' / ');
        words += ' 주의: ' + warnText + (/[.!?]$/.test(warnText) ? '' : '.');
      }
      K.verdict(words, 'is-ok');

      K.mbar(isGr ? '추천 월 납입액 (체증식 초회차)' : (rec.repayMethod === 'pr' ? '추천 월 납입액 (원금균등 첫 달)' : '추천 월 납입액'), S.won(Math.round(headline)));

      /* 단계별 산출식 */
      var months = rec.years * 12;
      var steps = [
        { t: '부부합산 연소득', e: koreanOrZero(ctx.selfIncome) + (ctx.spouseIncome > 0 ? ' + ' + koreanOrZero(ctx.spouseIncome) : '') + ' = <b>' + S.korean(ctx.income) + '</b>',
          w: ctx.isDual ? '맞벌이 — 신생아 특례는 합산 2억원·각 1인 1.3억원 이하' : '외벌이(단독) 기준' },
        { t: '4개 상품 자격 판정', e: res.products.map(function (p) { return p.short + ' <b>' + p.badgeLabel + '</b>'; }).join(' · '),
          w: '부적격 사유는 각 상품 카드의 배지 아래 한 줄에 표시됩니다.' }
      ];

      if (rec.prefInfo && rec.prefInfo.applied > 0) {
        steps.push({
          t: '우대금리 적용 (' + (rec.key === 'newborn' ? '신생아 특례' : (rec.key === 'first' ? '디딤돌' : '아낌e-보금자리론')) + ')',
          e: '체크·직접 입력 합계 <b>' + pct(rec.prefInfo.raw) + '%p</b> → 상한 ' + pct(rec.prefInfo.cap) + '%p → 적용 <b>−' + pct(rec.prefInfo.applied) + '%p</b>'
            + (rec.prefInfo.floor != null ? ' · 하한 연 ' + rec.prefInfo.floor.toFixed(1) + '%' : '')
            + (rec.prefInfo.floorHit ? ' <b>(하한 적용)</b>' : '')
            + ' → 적용금리 <b>' + rec.effRateText + '</b>',
          w: '기본금리 연 ' + rec.rate.toFixed(2) + '% − 우대 ' + pct(rec.prefInfo.applied) + '%p = 연 ' + rec.effRate.toFixed(2) + '%'
        });
      }

      steps.push({ t: '추천 상품 금리', e: rec.rateFormula + ' → <b>' + rec.rateText + '</b>'
        + (rec.prefInfo && rec.prefInfo.applied > 0 ? ' → 우대 반영 <b>' + rec.effRateText + '</b>' : ''), w: rec.rateNote });

      if (rec.switchInfo) {
        steps.push({
          t: '신생아 특례 6년차 전환금리 (' + rec.switchInfo.label + ')',
          e: (rec.switchInfo.label === 'A1'
            ? '특례금리 ' + rec.rate.toFixed(2) + '% + ' + H.newborn.afterA1Add.toFixed(2) + '%p = <b>연 ' + rec.switchInfo.baseRate.toFixed(2) + '%</b>'
            : '시중 주담대 최저 ' + H.newborn.afterA2Rate.toFixed(2) + '% · 하한 반영 = <b>연 ' + rec.switchInfo.baseRate.toFixed(2) + '%</b>')
            + (rec.prefInfo && rec.prefInfo.applied > 0 ? ' − 우대 ' + pct(rec.prefInfo.applied) + '%p = <b>연 ' + rec.switchInfo.effRate.toFixed(2) + '%</b>' : ''),
          w: '대출접수일 기준 산정 · 1~5년(60회차) 특례금리 후 61회차부터 적용 · 추가 출산 1명당 5년 연장(최장 20년)'
        });
      }

      steps.push({ t: '예상 한도', e: rec.limitText + ' → <b>' + S.korean(rec.maxLoan) + '</b>', w: '상품 한도·LTV·DTI·가격 상한 중 가장 작은 값입니다.' });
      steps.push({ t: '적용 대출금액', e: 'min(희망 ' + S.korean(ctx.loan) + ', 한도 ' + S.korean(rec.maxLoan) + ') = <b>' + S.korean(rec.applied) + '</b>' + (rec.shortfall > 0 ? ' · 부족분 <b>' + S.korean(rec.shortfall) + '</b>' : ''),
        w: rec.shortfall > 0 ? '한도까지만 계산했으며 부족분은 별도 조달이 필요합니다.' : '희망 대출액 전액이 한도 안에 들어옵니다.' });

      var mi = 1;
      if (rec.repayMethod === 'gr') {
        var gi = rec.gradInfo || { A1: rec.firstPay, d: 0, d2: 0 };
        steps.push({
          t: '월 납입액 (체증식 분할상환, ' + rec.years + '년 = ' + months + '개월)',
          e: '첫 회차 = 대출원금 × 월이율 × 1.02 = <b>' + S.comma(Math.round(gi.A1)) + '원</b> · 매월 증가액 <b>' + S.comma(Math.round(gi.d)) + '원</b>'
            + (rec.switchInfo ? ' (61회차 전환 후 <b>' + S.comma(Math.round(gi.d2)) + '원</b>)' : '')
            + ' → 초회차 <b>' + S.comma(Math.round(rec.firstPay)) + '원</b> · ' + rec.midMonth + '회차 <b>' + S.comma(Math.round(rec.midPay)) + '원</b> · 최종 <b>' + S.comma(Math.round(rec.lastPay)) + '원</b>',
          w: '매월 원리금이 일정액씩 늘어나고 전체 회차의 현재가치 합이 대출원금과 같도록 증가액을 역산합니다(HF 공시 예시 대조). 공사 내부 산식·첫 납입일 일수에 따라 수백~수천 원 차이가 날 수 있습니다.'
        });
      } else if (rec.repayMethod === 'pr') {
        var prExpr = '월 원금 ' + S.comma(rec.applied / months) + '원 + 잔액 이자 → 첫 달 <b>' + S.comma(Math.round(rec.firstPay)) + '원</b>';
        if (rec.switchInfo) {
          prExpr += ' (1~60회차 특례 ' + rec.stageInfo[0].rate.toFixed(2) + '%) → 6년차 <b>' + S.comma(Math.round(rec.stageInfo[1].firstPay)) + '원</b> (61회차부터 ' + rec.stageInfo[1].rate.toFixed(2) + '%)';
        }
        prExpr += ' · 마지막 달 <b>' + S.comma(Math.round(rec.lastPay)) + '원</b>';
        steps.push({
          t: '월 납입액 (' + REPAY_LABEL[rec.repayMethod] + ', ' + rec.years + '년 = ' + months + '개월)',
          e: prExpr,
          w: '원금을 균등하게 나눠 갚아 납입액이 매달 줄어듭니다.' + (rec.switchInfo ? ' 61회차부터는 전환금리를 적용합니다.' : '')
        });
      } else {
        var epExpr = S.comma(rec.applied) + '원 × 월이율 ' + (rec.rate / 12).toFixed(4) + '% ÷ (1 − (1 + ' + (rec.rate / 12).toFixed(4) +
          '%)^−' + months + ') = <b>' + S.comma(Math.round(rec.monthly)) + '원</b>';
        if (rec.switchInfo) {
          epExpr = '1~60회차: 특례 ' + rec.stageInfo[0].rate.toFixed(2) + '% · ' + months + '개월 기준 = <b>' + S.comma(Math.round(rec.firstPay)) + '원</b>'
            + ' → 61회차부터 잔액 ' + S.korean(Math.floor(rec.stageInfo[1].balanceStart || 0)) + '을 ' + (months - 60) + '개월·' + rec.stageInfo[1].rate.toFixed(2) + '%로 재산정 = <b>' + S.comma(Math.round(rec.stageInfo[1].firstPay)) + '원</b>';
        }
        steps.push({
          t: '월 납입액 (' + REPAY_LABEL[rec.repayMethod] + ', ' + rec.years + '년 = ' + months + '개월)',
          e: epExpr,
          w: rec.switchInfo ? '특례 5년 뒤 6년차부터 전환금리(A1/A2)를 적용해 남은 기간을 다시 계산합니다.' : '만기까지 매달 같은 금액을 냅니다.'
        });
      }

      steps.push({
        t: '총 이자·총 상환액',
        e: '총 이자 <b>' + S.korean(Math.round(rec.interest)) + '</b> · 총 상환 <b>' + S.korean(Math.round(rec.total)) + '</b>'
          + (rec.switchInfo ? ' (1~5년 특례 + 6년차 이후 전환금리 합산)' : ''),
        w: 'DSR 참고치(연 원리금 ÷ 연소득) ' + dsrLabel(rec) + ' · 실제 금리·한도는 기관 심사로 확정됩니다.'
      });
      $('steps').innerHTML = K.steps(steps);

      var copyLines = [
        '[내 집 마련 대출 비교 · ' + H.asOfLabel + ' 기준]',
        HOUSE_LABEL[ctx.house] + (ctx.isNewlywed ? '·신혼' : '') + ' · 부부합산 소득 ' + S.won(ctx.income),
        '주택가격 ' + S.won(ctx.price) + ' · 전용 ' + HL.comma(ctx.area) + '㎡ · ' + (ctx.region === 'metro' ? '수도권' : '비수도권') + (ctx.localCut ? ' (지방 −0.20%p 적용)' : ''),
        '희망 대출 ' + S.won(ctx.loan) + ' · ' + ctx.years + '년 · ' + (ctx.repay === 'gr' && rec.repayFallback ? '체증식(미지원→원리금균등)' : REPAY_LABEL[ctx.repay]),
        '추천: ' + rec.name + (rec.short !== rec.name ? ' (' + rec.short + ')' : '') + ' · 연 ' + rec.effRate.toFixed(2) + '%'
          + (rec.prefInfo && rec.prefInfo.applied > 0 ? ' (우대 ' + pct(rec.prefInfo.applied) + '%p 반영)' : '')
          + (rec.switchInfo ? ' → 6년차 연 ' + rec.switchInfo.effRate.toFixed(2) + '% (' + rec.switchInfo.label + ')' : '')
          + (rec.rateType ? ' · 금리방식 ' + RATE_TYPE_LABEL[rec.rateType] + ' +' + Number(rec.rateTypeAdd || 0).toFixed(2) + '%p' + (rec.rateTypeForced ? '(체증식→고정 자동)' : '') : ''),
        '예상 한도 ' + S.won(rec.maxLoan) + ' · 적용 ' + S.won(rec.applied) + (rec.shortfall > 0 ? ' (부족 ' + S.won(rec.shortfall) + ')' : '')
      ];
      if (rec.repayMethod === 'gr') {
        copyLines.push('체증식 초회차 월 납입액 ' + S.won(Math.round(rec.firstPay)) + ' · 중간(' + Math.ceil(rec.midMonth / 12) + '년차) ' + S.won(Math.round(rec.midPay)) + ' · 최종 ' + S.won(Math.round(rec.lastPay)));
      } else {
        copyLines.push('월 납입액 ' + S.won(Math.round(headline)));
      }
      if (rec.switchInfo) copyLines.push('6년차 이후 월 납입액 ' + S.won(Math.round(rec.stageInfo[1].firstPay)) + ' · 전환금리 연 ' + rec.switchInfo.effRate.toFixed(2) + '%');
      copyLines.push('총 이자 ' + S.won(Math.round(rec.interest)) + ' · 총 상환 ' + S.won(Math.round(rec.total)));
      K.copy(copyLines.join('\n'));
    } else {
      K.total(0, { cap: '추천 상품 없음', tag: '—', sub: '입력 조건을 바꿔 다시 확인하세요.' });
      K.verdict('입력 조건에서 자격을 충족하는 상품이 없습니다. 소득·주택가격·지역 조건을 조정해 보세요.', 'is-note');
      K.mbar('추천 월 납입액', '0원');
      $('steps').innerHTML = K.steps([
        { t: '4개 상품 자격 판정', e: res.products.map(function (p) { return p.short + ' <b>' + p.badgeLabel + '</b>'; }).join(' · '),
          w: '소득·집값·지역·면적을 조정하면 자격이 달라집니다.' }
      ]);
      K.copy('[내 집 마련 대출 비교 · ' + H.asOfLabel + ' 기준]\n자격 충족 상품이 없습니다.');
    }
  }

  function koreanOrZero(n) {
    return S.korean(n || 0);
  }

  /* ---------- 이벤트 ---------- */

  K.bindMoney(['hl-self', 'hl-spouse', 'hl-price', 'hl-loan'], render);

  ['hl-house', 'hl-first', 'hl-years', 'hl-repay'].forEach(function (id) {
    $(id).addEventListener('change', render);
  });
  var regionEl = $('hl-region');
  var localCutEl = $('hl-local-cut');
  if (regionEl) {
    regionEl.addEventListener('change', function () {
      if (localCutEl) localCutEl.checked = this.value === 'local';
      render();
    });
  }
  if (localCutEl) localCutEl.addEventListener('change', render);
  var rateTypeEl = $('hl-ratetype');
  if (rateTypeEl) rateTypeEl.addEventListener('change', render);
  if ($('hl-ratetype-help')) rateTypeHelpDefault = $('hl-ratetype-help').innerHTML;
  ['hl-birth-newlywed', 'hl-regulated', 'hl-asset-over', 'hl-under40'].forEach(function (id) {
    $(id).addEventListener('change', render);
  });

  /* 우대금리 항목: 셀렉트·체크박스 */
  ['hl-pref-dd-base', 'hl-pref-dd-saving', 'hl-pref-nb-extra', 'hl-pref-nb-old', 'hl-pref-nb-saving',
    'hl-pref-bg-lowbirth', 'hl-pref-bg-child'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('change', render);
  });
  ['hl-pref-dd-contract', 'hl-pref-dd-small', 'hl-pref-dd-repay', 'hl-pref-dd-local',
    'hl-pref-nb-contract', 'hl-pref-nb-small', 'hl-pref-nb-repay', 'hl-pref-nb-local',
    'hl-pref-bg-single', 'hl-pref-bg-disabled', 'hl-pref-bg-multi', 'hl-pref-bg-youth',
    'hl-pref-bg-green', 'hl-pref-bg-unsold', 'hl-pref-bg-fraud', 'hl-pref-bg-econtract'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('change', render);
  });

  $('hl-bank-rate').addEventListener('input', function () {
    this.value = this.value.replace(/[^0-9.]/g, '');
    render();
  });
  $('hl-area').addEventListener('input', function () {
    this.value = this.value.replace(/[^0-9]/g, '').slice(0, 4);
    render();
  });
  var prefDirectEl = $('hl-pref-direct');
  if (prefDirectEl) {
    prefDirectEl.addEventListener('input', function () {
      this.value = this.value.replace(/[^0-9.]/g, '').slice(0, 5);
      render();
    });
    prefDirectEl.addEventListener('change', function () {
      var v = parseFloat(this.value);
      if (!isFinite(v) || v < 0) v = 0;
      if (v > 1.5) v = 1.5;
      this.value = String(Math.round(v * 100) / 100);
      render();
    });
  }

  $('btn-print').addEventListener('click', function () { window.print(); });

  render();
})();
