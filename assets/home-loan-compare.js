/* 셈판 — 내 집 마련 대출 통합 비교 계산기 (화면 렌더링)
 * 계산 로직은 assets/home-loan-calc.js (HLC), 상수는 data/constants-2026.js (LIFECALC.homeLoan).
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
  var REPAY_LABEL = { ep: '원리금균등', pr: '원금균등' };

  function wonOf(id) {
    /* 입력 단위: 만원 → 원 */
    return S.toNumber($(id).value) * 10000;
  }

  function numOf(id) {
    var n = parseFloat(String($(id).value || '').replace(/[^0-9.]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function readInput() {
    var house = $('hl-house').value;
    return {
      house: house,
      birthNewlywed: $('hl-birth-newlywed').checked,
      selfIncome: wonOf('hl-self'),
      spouseIncome: house === 'single' ? 0 : wonOf('hl-spouse'),
      firstHome: $('hl-first').value === 'yes',
      price: wonOf('hl-price'),
      region: $('hl-region').value,
      regulated: $('hl-regulated').checked,
      area: numOf('hl-area'),
      loan: wonOf('hl-loan'),
      years: parseInt($('hl-years').value, 10) || 30,
      repay: $('hl-repay').value,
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

  function payCell(p, ctx) {
    if (ctx.repay === 'pr') {
      return S.comma(Math.round(p.firstPay)) + '원<span class="hl-arrow"> → </span>' + S.comma(Math.round(p.lastPay)) + '원';
    }
    return S.comma(Math.round(p.monthly)) + '원';
  }

  function cardHTML(p, ctx) {
    var cls = 'hl-card' + (p.recommended ? ' is-win' : '') + (p.badge === 'no' ? ' is-off' : '');
    var tags = '';
    if (p.recommended) tags += '<span class="hl-pick">추천</span>';
    else if (p.lowestRate) tags += '<span class="hl-pick is-sub">최저금리</span>';
    tags += '<span class="hl-badge ' + badgeClass(p.badge) + '">' + p.badgeLabel + '</span>';

    var html = '';
    html += '<article class="' + cls + '" data-key="' + p.key + '">';
    html += '<div class="hl-card-top"><span class="hl-no">' + p.no + '</span><span class="hl-tags">' + tags + '</span></div>';
    html += '<h3 class="hl-name">' + p.name + '</h3>';
    html += '<p class="hl-sub">' + (p.short !== p.name ? p.short + ' · ' : '') + p.sub + '</p>';
    html += '<p class="hl-reason ' + badgeClass(p.badge) + '">' + p.reason + '</p>';

    html += '<div class="hl-rate-row"><span class="hl-rate-k">기본금리</span><span class="hl-rate-v">' + p.rateText + '</span></div>';
    html += '<p class="hl-rate-note">' + p.rateNote + '</p>';
    if (p.termNote) html += '<p class="hl-term">' + p.termNote + '</p>';

    html += '<dl class="hl-stats">';
    html += '<div class="hl-stat is-main"><dt>월 납입액 <small>' + REPAY_LABEL[ctx.repay] + '</small></dt><dd>' + payCell(p, ctx) + '</dd></div>';
    html += '<div><dt>예상 한도</dt><dd>' + shortWon(p.maxLoan) + '</dd></div>';
    html += '<div><dt>총 이자 (' + p.years + '년)</dt><dd>' + shortWon(p.interest) + '</dd></div>';
    html += '<div><dt>총 상환액</dt><dd>' + shortWon(p.total) + '</dd></div>';
    html += '<div><dt>DSR 참고 <small>연 원리금/소득</small></dt><dd>' + dsrLabel(p) +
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
      '<th scope="row">' + p.short + (p.recommended ? '<span class="hl-tbl-pick">추천</span>' : '') + '</th>' +
      '<td><span class="hl-badge ' + badgeClass(p.badge) + '">' + p.badgeLabel + '</span></td>' +
      '<td class="num">' + p.rateText + '</td>' +
      '<td class="num">' + shortWon(p.maxLoan) + (p.shortfall > 0 ? '<span class="small">부족 ' + shortWon(p.shortfall) + '</span>' : '') + '</td>' +
      '<td class="num">' + payCell(p, ctx) + '</td>' +
      '<td class="num">' + S.comma(Math.round(p.interest)) + '원</td>' +
      '<td class="num">' + S.comma(Math.round(p.total)) + '원</td>' +
      '<td class="num">' + dsrLabel(p) + '</td>' +
      '</tr>';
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

    $('hl-income-out').textContent = '부부합산 연소득 ' + S.korean(ctx.income) + (ctx.isDual ? ' (맞벌이)' : ' (외벌이)');

    /* 4대 상품 카드 */
    $('hl-cards').innerHTML = res.products.map(function (p) { return cardHTML(p, ctx); }).join('');
    $('hl-table-body').innerHTML = res.products.map(function (p) { return tableRow(p, ctx); }).join('');

    /* 영수증 명세 */
    var rows = '';
    rows += K.row('가구 형태', HOUSE_LABEL[ctx.house] + (ctx.house === 'birth' && ctx.isNewlywed ? ' · 신혼(7년 이내)' : ''), { unit: false });
    rows += K.row('부부합산 연소득', S.korean(ctx.income) + (ctx.isDual ? ' · 맞벌이' : ' · 외벌이'), { unit: false });
    rows += K.row('생애최초 주택구입', ctx.firstHome ? '예' : '아니오', { unit: false, sub: true });
    rows += K.row('주택가격 · 지역', S.korean(ctx.price) + ' · ' + (ctx.region === 'metro' ? '수도권' : '비수도권'), { unit: false });
    rows += K.row('전용면적', HL.comma(ctx.area) + '㎡', { unit: false, sub: true });
    rows += K.row('희망 대출 · 만기 · 상환', S.korean(ctx.loan) + ' · ' + ctx.years + '년 · ' + REPAY_LABEL[ctx.repay], { unit: false, sub: true });
    rows += '<div class="dashed" style="margin:6px 0"></div>';

    if (rec) {
      rows += K.row('추천 상품', '<strong>' + rec.name + '</strong>' + (rec.short !== rec.name ? ' <small>(' + rec.short + ')</small>' : ''), { unit: false });
      rows += K.row('기본금리', rec.rateText, { unit: false });
      rows += K.row('예상 한도', S.comma(rec.maxLoan));
      rows += K.row('적용 대출금액' + (rec.shortfall > 0 ? ' (한도 적용)' : ''), S.comma(rec.applied), { sub: rec.shortfall > 0 });
      if (rec.shortfall > 0) rows += K.row('부족분', S.comma(rec.shortfall), { sub: true });
      rows += K.row('총 이자 (' + rec.years + '년)', S.comma(rec.interest));
      rows += K.row('총 상환액', S.comma(rec.total));
    } else {
      rows += K.row('추천 상품', '자격 충족 상품 없음', { unit: false });
    }
    $('report-rows').innerHTML = rows;

    if (rec) {
      var headline = ctx.repay === 'pr' ? rec.firstPay : rec.monthly;
      K.total(Math.round(headline), {
        cap: '추천 월 납입액 (' + (ctx.repay === 'pr' ? '원금균등 첫 달' : '원리금균등') + ')',
        tag: rec.short + ' · 연 ' + rec.rate.toFixed(2) + '% · ' + rec.years + '년',
        sub: '대출 ' + S.won(rec.applied) + ' · 총 이자 ' + S.won(Math.round(rec.interest)) + ' · 총 상환 ' + S.won(Math.round(rec.total))
      });

      var words = '4개 상품 중 자격을 충족하고 희망 대출액을 채우는 상품 가운데 기본금리가 가장 낮은 <strong>' +
        rec.name + ' (' + rec.short + ')</strong>을 추천합니다. 연 ' + rec.rate.toFixed(2) + '%, 월 <strong>' +
        S.won(Math.round(headline)) + '</strong>' + (ctx.repay === 'pr' ? '(첫 달)' : '') +
        ', 총 이자 ' + S.won(Math.round(rec.interest)) + '입니다.';
      if (rec.shortfall > 0) {
        words += ' 다만 희망 대출액보다 한도가 ' + S.won(rec.shortfall) + ' 적어, 부족분은 다른 상품·자기자금으로 확인하세요.';
      }
      if (rec.warnings.length) {
        words += ' 주의: ' + rec.warnings.join(' / ') + '.';
      }
      K.verdict(words, 'is-ok');

      K.mbar('추천 월 납입액', S.won(Math.round(headline)));

      /* 단계별 산출식 */
      var months = rec.years * 12;
      var mi = rec.rate / 100 / 12;
      var payExpr;
      if (ctx.repay === 'pr') {
        payExpr = '월 원금 ' + S.comma(rec.applied / months) + '원 + 잔액 이자 → 첫 달 <b>' + S.comma(Math.round(rec.firstPay)) +
          '원</b> · 마지막 달 <b>' + S.comma(Math.round(rec.lastPay)) + '원</b>';
      } else {
        payExpr = S.comma(rec.applied) + '원 × 월이율 ' + (rec.rate / 12).toFixed(4) + '% ÷ (1 − (1 + ' + (rec.rate / 12).toFixed(4) +
          '%)^−' + months + ') = <b>' + S.comma(Math.round(rec.monthly)) + '원</b>';
      }
      var steps = [
        { t: '부부합산 연소득', e: koreanOrZero(ctx.selfIncome) + (ctx.spouseIncome > 0 ? ' + ' + koreanOrZero(ctx.spouseIncome) : '') + ' = <b>' + S.korean(ctx.income) + '</b>',
          w: ctx.isDual ? '맞벌이 — 신생아 특례는 합산 2억원·각 1인 1.3억원 이하' : '외벌이(단독) 기준' },
        { t: '4개 상품 자격 판정', e: res.products.map(function (p) { return p.short + ' <b>' + p.badgeLabel + '</b>'; }).join(' · '),
          w: '부적격 사유는 각 상품 카드의 배지 아래 한 줄에 표시됩니다.' },
        { t: '추천 상품 금리', e: rec.rateFormula + ' → <b>' + rec.rateText + '</b>', w: rec.rateNote },
        { t: '예상 한도', e: rec.limitText + ' → <b>' + S.korean(rec.maxLoan) + '</b>', w: '상품 한도·LTV·DTI·가격 상한 중 가장 작은 값입니다.' },
        { t: '적용 대출금액', e: 'min(희망 ' + S.korean(ctx.loan) + ', 한도 ' + S.korean(rec.maxLoan) + ') = <b>' + S.korean(rec.applied) + '</b>' + (rec.shortfall > 0 ? ' · 부족분 <b>' + S.korean(rec.shortfall) + '</b>' : ''),
          w: rec.shortfall > 0 ? '한도까지만 계산했으며 부족분은 별도 조달이 필요합니다.' : '희망 대출액 전액이 한도 안에 들어옵니다.' },
        { t: '월 납입액 (' + REPAY_LABEL[ctx.repay] + ', ' + rec.years + '년 = ' + months + '개월)', e: payExpr,
          w: ctx.repay === 'pr' ? '원금을 균등하게 나눠 갚아 납입액이 매달 줄어듭니다.' : '만기까지 매달 같은 금액을 냅니다.' },
        { t: '총 이자·총 상환액', e: '총 이자 <b>' + S.korean(Math.round(rec.interest)) + '</b> · 총 상환 <b>' + S.korean(Math.round(rec.total)) + '</b>',
          w: 'DSR 참고치(연 원리금 ÷ 연소득) ' + dsrLabel(rec) + ' · 실제 금리·한도는 기관 심사로 확정됩니다.' }
      ];
      $('steps').innerHTML = K.steps(steps);

      K.copy('[내 집 마련 대출 비교 · ' + H.asOfLabel + ' 기준]\n' +
        HOUSE_LABEL[ctx.house] + (ctx.isNewlywed ? '·신혼' : '') + ' · 부부합산 소득 ' + S.won(ctx.income) + '\n' +
        '주택가격 ' + S.won(ctx.price) + ' · 전용 ' + HL.comma(ctx.area) + '㎡ · ' + (ctx.region === 'metro' ? '수도권' : '비수도권') + '\n' +
        '희망 대출 ' + S.won(ctx.loan) + ' · ' + ctx.years + '년 · ' + REPAY_LABEL[ctx.repay] + '\n' +
        '추천: ' + rec.name + ' (' + rec.short + ') · 연 ' + rec.rate.toFixed(2) + '%\n' +
        '예상 한도 ' + S.won(rec.maxLoan) + ' · 적용 ' + S.won(rec.applied) + (rec.shortfall > 0 ? ' (부족 ' + S.won(rec.shortfall) + ')' : '') + '\n' +
        '월 납입액 ' + S.won(Math.round(headline)) + ' · 총 이자 ' + S.won(Math.round(rec.interest)) + ' · 총 상환 ' + S.won(Math.round(rec.total)));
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

  ['hl-house', 'hl-first', 'hl-region', 'hl-years', 'hl-repay'].forEach(function (id) {
    $(id).addEventListener('change', render);
  });
  ['hl-birth-newlywed', 'hl-regulated', 'hl-asset-over'].forEach(function (id) {
    $(id).addEventListener('change', render);
  });

  $('hl-bank-rate').addEventListener('input', function () {
    this.value = this.value.replace(/[^0-9.]/g, '');
    render();
  });
  $('hl-area').addEventListener('input', function () {
    this.value = this.value.replace(/[^0-9]/g, '').slice(0, 4);
    render();
  });

  $('btn-print').addEventListener('click', function () { window.print(); });

  render();
})();
