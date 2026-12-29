/* 셈판 — 후순위 · 생활안정자금 대출 한도 계산기 (화면 렌더링)
 * 계산 로직은 assets/sub-loan-calc.js (window.SLC).
 * 기준일 2026.12.29 — 금융위 6·27 대책 · 10·15 대책 · 은행업감독규정 별표6 · 주택임대차보호법 시행령 §10
 */
(function () {
  'use strict';

  var S = window.SEM;
  var K = window.KIT;
  var SLC = window.SLC;
  var $ = function (id) { return document.getElementById(id); };

  function wonOf(id) {
    /* 입력 단위: 만원 → 원 */
    return S.toNumber($(id).value) * 10000;
  }

  function numOf(id) {
    var n = parseFloat(String($(id).value || '').replace(/[^0-9.]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function bangsLabel(n) {
    return S.comma(Math.round(n / 10000)) + '만원';
  }

  function financeLabel(f) {
    return f === 'nonbank' ? '2금융권' : '1금융권(은행)';
  }

  function ltvPct(ltv) {
    return Math.round(ltv * 100) + '%';
  }

  function readInput() {
    return {
      region: $('al-region').value,
      houses: $('al-houses').value,
      ltvMode: $('al-ltvmode').value,
      price: wonOf('al-price'),
      senior: wonOf('al-senior'),
      deposit: wonOf('al-deposit'),
      bangsApply: $('al-bangs').checked,
      income: wonOf('al-income'),
      existingRepay: wonOf('al-existing'),
      rate: numOf('al-rate'),
      years: parseInt($('al-years').value, 10) || 20,
      finance: $('al-finance').value
    };
  }

  function setBadge(text, cls) {
    var el = $('al-badge');
    if (!el) return;
    el.textContent = text;
    el.className = 'receipt-badge' + (cls ? ' ' + cls : '');
  }

  function checklistItem(who, req, sub, mark, markCls) {
    return '<li><span class="who">' + who + '</span>' +
      '<span class="req">' + req + (sub ? '<small>' + sub + '</small>' : '') + '</span>' +
      '<span class="mark' + (markCls ? ' ' + markCls : '') + '">' + mark + '</span></li>';
  }

  function renderLtvCompare(r) {
    var block = $('al-ltv-block');
    var wrap = $('al-ltv-compare');
    var note = $('al-ltv-note');
    if (!block || !wrap) return;
    var regulated = r.region.regulated;
    block.hidden = !regulated;
    if (!regulated) {
      wrap.innerHTML = '';
      note.textContent = '';
      return;
    }

    var chosen = r.ltvModeReg === 0.50 ? 50 : 40;
    function card(ltvRate, res, title, isPicked) {
      var amountText;
      if (r.banned) amountText = '취급 금지';
      else if (res.finalAmount > 0) amountText = S.korean(res.finalAmount);
      else amountText = '0원';
      var d = '여력 ' + S.korean(res.room);
      if (r.capApplied) d += ' → 1억 상한 ' + S.korean(res.afterCap);
      if (res.dsrLimit != null) d += ' → DSR ' + r.dsrPercent + '% 한도 ' + S.korean(res.dsrLimit);
      if (res.dsrBinding) d += ' (DSR 적용)';
      return '<div class="col' + (isPicked ? ' is-win is-picked' : '') + '">' +
        '<div class="k">' + title + '</div>' +
        '<div class="v">' + amountText + '</div>' +
        '<div class="d">' + d + '</div></div>';
    }
    wrap.innerHTML =
      card(40, r.ltv40, 'LTV 40% · 10·15 강화 기준' + (chosen === 40 ? ' (적용 중)' : ''), chosen === 40) +
      card(50, r.ltv50, 'LTV 50% · 감독규정 별표6 원문' + (chosen === 50 ? ' (적용 중)' : ''), chosen === 50);
    note.textContent = '규제지역은 은행업감독규정 별표6 원문 50%와 10·15 대책 강화 기준 40%가 함께 표기됩니다. ' +
      '어느 비율이 적용되는지는 금융회사의 심사 기준으로 확인하세요.';
  }

  function render() {
    var raw = readInput();
    var r = SLC.compute(raw);
    var sel = r.selected;
    var region = r.region;
    var pct = Math.round(sel.ltv * 100);

    /* ---- 입력 영역 보조 표시 ---- */
    $('al-region-note').textContent = region.short + ' · ' +
      (region.regulated ? '규제지역' : '비규제지역') + ' · ' +
      (region.metro ? '수도권' : '비수도권') + ' · 방공제 ' + bangsLabel(region.bangs);
    $('al-region-help').textContent = region.note;

    var ltvEl = $('al-ltvmode');
    if (ltvEl) ltvEl.disabled = !region.regulated;
    $('al-ltvmode-help').textContent = region.regulated
      ? '규제지역은 40%(10·15 대책)와 50%(감독규정 별표6)를 함께 계산해 비교 카드에 모두 표시합니다.'
      : '비규제지역은 LTV 70% 고정입니다. 규제지역 LTV 기준은 적용되지 않습니다.';

    var yearsHelp = $('al-years-help');
    if (yearsHelp) {
      var stressTxt = '스트레스 +' + r.stress + '%p';
      if (r.metroOrReg) {
        yearsHelp.textContent = '수도권·규제지역은 2025.6.28부터 주담대 만기가 30년 이내로 제한됩니다. DSR은 참고 금리에 ' +
          stressTxt + '를 더해 원리금균등·입력 만기로 계산합니다.' + (r.yearsClamped ? ' 선택한 ' + r.years + '년은 30년으로 계산합니다.' : '');
      } else {
        yearsHelp.textContent = 'DSR은 참고 금리에 ' + stressTxt + '를 더해 원리금균등·입력 만기로 계산합니다.';
      }
    }

    /* ---- 배지 ---- */
    if (r.banned) setBadge('취급 금지', 'is-no');
    else if (sel.finalAmount <= 0) setBadge('한도 0원', 'is-warn');
    else if (sel.dsrBinding) setBadge('DSR 한도 적용', 'is-warn');
    else setBadge('가능 예상', '');

    /* ---- 체크리스트 ---- */
    var check = [];
    if (r.banned) {
      check.push(checklistItem('취급 조건', '수도권·규제지역 내 2주택 이상 — 취급 금지',
        '금융위 6·27 대책(2025.6.28 시행) · 해당 주택 담보 생활안정자금 주담대 금지', '금지', 'is-no'));
    } else if (r.capApplied) {
      check.push(checklistItem('취급 조건', '수도권·규제지역 1주택 이하 — 취급 가능',
        '최대 1억원 상한 · 수도권·규제지역 내 보유 주택 수 기준', '가능', 'is-ok'));
    } else {
      check.push(checklistItem('취급 조건', '지방(비수도권) 담보 — 금융회사 자율',
        '1억원 상한·2주택 이상 금지 미적용', '자율', ''));
    }
    if (sel.room > 0) {
      check.push(checklistItem('LTV 여유', pct + '% × 담보평가액 − 선순위 − 임차보증금 = ' + S.korean(sel.room),
        '담보평가액 × ' + pct + '% = ' + S.korean(sel.ltvLimit) + ' · 공제 합계 ' + S.korean(r.senior + r.deduction), '여력 있음', 'is-ok'));
    } else {
      check.push(checklistItem('LTV 여유', pct + '% 기준 여력 ' + S.korean(sel.room) + ' → 0원',
        '담보평가액 × ' + pct + '% = ' + S.korean(sel.ltvLimit) + ' · 공제 합계 ' + S.korean(r.senior + r.deduction), '여력 없음', 'is-no'));
    }
    if (r.capApplied && sel.usable <= 0) {
      check.push(checklistItem('1억 상한', '수도권·규제지역 1억원 상한 — 반영할 여력 없음',
        '상한 반영 전 여력 ' + S.korean(sel.usable) + ' → 반영 ' + S.korean(sel.afterCap), '해당 없음', ''));
    } else if (r.capApplied) {
      check.push(checklistItem('1억 상한', '수도권·규제지역 1억원 상한 적용',
        '상한 반영 전 여력 ' + S.korean(sel.usable) + ' → 반영 ' + S.korean(sel.afterCap), '적용', 'is-ok'));
    } else {
      check.push(checklistItem('1억 상한', '지방 비수도권 담보 — 1억원 상한 미적용',
        '금융회사 자율 한도', '미적용', ''));
    }
    var dsrName = 'DSR ' + r.dsrPercent + '%';
    if (r.banned) {
      check.push(checklistItem(dsrName, '취급 금지로 DSR 해당 없음', '—', '—', ''));
    } else if (sel.dsrLimit == null) {
      check.push(checklistItem(dsrName, 'DSR 미적용 — 총대출 1억원 이하 또는 소득 미입력',
        r.income > 0 ? '총대출(선순위 + 신규) 1억원 초과 시 적용' : '연소득을 입력하면 DSR 한도를 계산합니다', '미적용', ''));
    } else if (sel.dsrBinding) {
      check.push(checklistItem(dsrName, 'DSR 한도 ' + S.korean(sel.dsrLimit) + ' — 최종 한도 축소',
        financeLabel(r.finance) + ' · 스트레스 금리 +' + r.stress + '%p (적용 금리 연 ' + r.stressRate + '%)', '한도 축소', 'is-no'));
    } else {
      check.push(checklistItem(dsrName, 'DSR 한도 ' + S.korean(sel.dsrLimit) + ' — LTV 한도 이내',
        financeLabel(r.finance) + ' · 스트레스 금리 +' + r.stress + '%p (적용 금리 연 ' + r.stressRate + '%)', '여력 내', 'is-ok'));
    }
    check.push(checklistItem('약정', '추가 주택 매수 금지 약정 필요',
      '대출기간 중 신규 주택 추가 구입 금지 · 위반 시 기한의 이익 상실 및 3년간 주택 관련 대출 제한', '필요', ''));
    $('checklist').innerHTML = check.join('');

    /* ---- 영수증 행 ---- */
    var rows = [];
    rows.push(K.row('담보주택 지역', region.short, { unit: false }));
    rows.push(K.row('지역 판정', (region.regulated ? '규제지역' : '비규제지역') + ' · ' + (region.metro ? '수도권' : '비수도권') + ' · 방공제 ' + bangsLabel(region.bangs), { unit: false, sub: true }));
    rows.push(K.row('담보평가액', S.korean(r.price), { unit: false }));
    rows.push(K.row('적용 LTV', pct + '%' + (region.regulated ? (sel.ltv === 0.50 ? ' (감독규정 원문 50%)' : ' (10·15 강화 기준 40%)') : ' (비규제지역)'), { unit: false, sub: true }));
    rows.push(K.row('LTV 한도액', S.korean(sel.ltvLimit), { unit: false, sub: true }));
    rows.push(K.row('선순위 채권최고액', S.korean(r.senior), { unit: false, sub: true }));
    rows.push(K.row('임차보증금 공제', S.korean(r.deduction) + (r.deduction > 0 ? (r.bangsUsed ? ' (방공제)' : ' (임차보증금)') : ''), { unit: false, sub: true }));
    rows.push(K.row('LTV 여유', S.korean(sel.room), { unit: false }));
    if (r.capApplied) {
      rows.push(K.row('수도권·규제지역 1억 상한', sel.usable <= 0 ? '해당 없음 (여력 0원)' : (sel.usable > SLC.CAP_METRO ? '상한 적용 → ' + S.korean(sel.afterCap) : '이내 (' + S.korean(sel.afterCap) + ')'), { unit: false }));
    } else {
      rows.push(K.row('1억원 상한', '미적용 (지방 비수도권)', { unit: false }));
    }
    rows.push(K.row(dsrName + ' 한도', sel.dsrLimit == null ? '미적용 (총대출 1억 이하)' : S.korean(sel.dsrLimit) + ' (스트레스 +' + r.stress + '%p)', { unit: false }));
    rows.push(K.row('월 예상 원리금', sel.finalAmount > 0 ? S.won(Math.round(sel.monthlyPayment)) + ' <small>(' + r.rate.toFixed(2) + '% · ' + r.yearsApplied + '년 원리금균등)</small>' : '0원', { unit: false, sub: true }));
    $('report-rows').innerHTML = rows.join('');

    /* ---- LTV 기준별 비교 ---- */
    renderLtvCompare(r);

    /* ---- 총액 ---- */
    var tag;
    if (r.banned) tag = '취급 금지 · 2주택 이상';
    else {
      tag = (region.regulated ? 'LTV ' + pct + '% 기준' : 'LTV 70% 기준') +
        (r.capApplied ? ' · 1억 상한 적용' : ' · 1억 상한 미적용') +
        (sel.dsrBinding ? ' · DSR ' + r.dsrPercent + '% 한도' : '');
    }
    var sub;
    if (r.banned) {
      sub = '수도권·규제지역 내 2주택 이상 — 해당 주택 담보 생활안정자금 주담대 취급 금지';
    } else {
      sub = 'LTV 여유 ' + S.korean(sel.room) + ' · ' +
        (r.capApplied ? '1억 상한 반영 ' + S.korean(sel.afterCap) : '1억 상한 미적용') + ' · ' +
        'DSR ' + r.dsrPercent + '% 한도 ' + (sel.dsrLimit == null ? '미적용' : S.korean(sel.dsrLimit));
    }
    K.total(sel.finalAmount, { cap: '예상 후순위 대출 한도', tag: tag, sub: sub });

    /* ---- 판정 ---- */
    var verdictText, verdictKind;
    if (r.banned) {
      verdictText = '수도권·규제지역 내 2주택 이상 보유 세대는 해당 주택을 담보로 한 생활안정자금 목적 주담대를 받을 수 없습니다(금융위 2025.6.27 대책 · 2025.6.28 시행). ' +
        '지방 소재 주택을 담보로 하면 1억원 상한 없이 금융회사 자율로 가능할 수 있으니, 담보주택 지역을 지방으로 바꿔 확인하세요.';
      verdictKind = 'is-no';
    } else if (sel.finalAmount <= 0) {
      verdictText = pct + '% 기준 LTV 여유가 ' + S.korean(sel.room) + '이어서 예상 한도가 <strong>0원</strong>입니다. 담보평가액 × LTV에서 선순위 채권최고액과 임차보증금을 빼고 남는 금액이 없습니다.';
      if (region.regulated && sel.ltv === 0.40 && r.ltv50.finalAmount > 0) {
        verdictText += ' 감독규정 원문 LTV 50% 기준으로는 최대 <strong>' + S.korean(r.ltv50.finalAmount) + '</strong>까지 여력이 생깁니다(LTV 기준을 50%로 바꿔 확인).';
      }
      verdictText += ' 전세보증금이 큰 경우 1금융권은 취급을 꺼리는 경우가 많고, 임대차계약서·확정일자·대항력 등 세입자 확인이 필요합니다.';
      verdictKind = '';
    } else {
      verdictText = '예상 후순위 한도는 <strong>' + S.korean(sel.finalAmount) + '</strong>입니다. ';
      if (sel.dsrBinding) {
        verdictText += 'DSR ' + r.dsrPercent + '% 한도(' + S.korean(sel.dsrLimit) + ')가 LTV·상한 한도 ' + S.korean(sel.afterCap) + '보다 작아 이 금액으로 줄었습니다. ';
      } else if (r.capApplied && sel.usable > SLC.CAP_METRO) {
        verdictText += 'LTV 여유 ' + S.korean(sel.room) + '에서 수도권·규제지역 1억원 상한을 적용했습니다. ';
      } else if (!r.capApplied) {
        verdictText += '지방 비수도권 담보로 1억원 상한이 적용되지 않았습니다. ';
      } else {
        verdictText += 'LTV 여유 ' + S.korean(sel.room) + '이 그대로 반영되었습니다. ';
      }
      verdictText += '대출기간 중 추가 주택 매수 금지 약정이 붙고, 실제 한도·금리는 금융회사 심사로 확정됩니다.';
      verdictKind = 'is-ok';
    }
    K.verdict(verdictText, verdictKind);
    if (r.banned) {
      var vbox = $('verdict');
      var mark = vbox ? vbox.querySelector('.mark') : null;
      if (mark) mark.textContent = '금지';
    }

    /* ---- 계산식 6단계 ---- */
    var steps = [];
    steps.push({
      t: '담보주택 지역 판정',
      e: region.short + ' → <b>' + (region.metro ? '수도권' : '비수도권') + ' · ' + (region.regulated ? '규제지역' : '비규제지역') +
        (r.capApplied ? ' · 1억원 상한 대상' : ' · 1억원 상한 미적용') + '</b> · 방공제 ' + bangsLabel(region.bangs),
      w: region.note
    });
    if (r.banned) {
      steps.push({
        t: '취급 가능 여부',
        e: '수도권·규제지역 내 <b>2주택 이상</b> → 생활안정자금 목적 주담대 <b>취급 금지</b>',
        w: '금융위 2025.6.27 대책 · 2025.6.28 시행(전 금융권). 취급 금지이므로 이후 LTV·DSR과 관계없이 한도는 0원입니다.'
      });
    } else {
      steps.push({
        t: '취급 가능 여부',
        e: (r.capApplied ? '수도권·규제지역 내 <b>1주택</b> → 취급 가능 · 최대 1억원' : '지방(비수도권) 담보 → <b>금융회사 자율</b> · 1억원 상한 미적용'),
        w: '보유 주택 수는 수도권·규제지역 내 주택 기준(지방 소재 주택 수 무관)입니다.'
      });
    }
    steps.push({
      t: 'LTV 여유 (' + pct + '%)',
      e: S.korean(r.price) + ' × ' + pct + '% = ' + S.korean(sel.ltvLimit) +
        ' − 선순위 ' + S.korean(r.senior) +
        ' − 임차보증금 ' + S.korean(r.deduction) + (r.bangsUsed ? '(방공제)' : '') +
        ' = <b>' + S.korean(sel.room) + '</b>',
      w: '은행업감독규정 별표6: 주택구입 목적 + 생활안정자금 목적 주담대 합산 LTV · ' +
        (region.regulated ? '규제지역 ' + pct + '% 기준' : '비규제지역 70%')
    });
    steps.push({
      t: '수도권·규제지역 1억원 상한',
      e: r.capApplied
        ? 'min(' + S.korean(sel.usable) + ', 1억원) = <b>' + S.korean(sel.afterCap) + '</b>'
        : '지방 비수도권 담보 — 1억원 상한 <b>미적용</b> (' + S.korean(sel.afterCap) + ')',
      w: '금융위 6·27 대책: 수도권(서울·인천·경기)·규제지역 담보 1주택 최대 1억원, 해당 지역 2채 이상 보유 시 취급 금지'
    });
    if (r.banned) {
      steps.push({
        t: dsrName + ' 한도 (' + financeLabel(r.finance) + ' · 스트레스 +' + r.stress + '%p)',
        e: '취급 금지 — 해당 없음',
        w: '2주택 이상 취급 금지로 DSR을 적용하지 않습니다.'
      });
    } else if (sel.dsrLimit != null) {
      var annualAllowed = Math.max(0, r.income * r.dsrRatio - r.existingRepay);
      steps.push({
        t: dsrName + ' 한도 (' + financeLabel(r.finance) + ' · 스트레스 +' + r.stress + '%p)',
        e: '연소득 ' + S.korean(r.income) + ' × ' + r.dsrPercent + '% = ' + S.korean(r.income * r.dsrRatio) +
          (r.existingRepay > 0 ? ' − 기존 원리금 ' + S.korean(r.existingRepay) : '') +
          ' → 월 ' + S.won(Math.round(annualAllowed / 12)) +
          ' → 금리 ' + r.stressRate.toFixed(2) + '%(' + r.rate.toFixed(2) + '% + ' + r.stress + '%p) · ' + r.yearsApplied + '년 현재가치 = <b>' + S.korean(sel.dsrLimit) + '</b>',
        w: '총대출(신청금액 포함) 1억원 초과 시 적용 · 수도권·규제지역 +3.0%p, 지방 +0.75%p · 만기 ' + r.yearsApplied + '년' +
          (r.yearsClamped ? '(수도권·규제지역 30년 제한)' : '')
      });
    } else {
      steps.push({
        t: dsrName + ' 한도 (' + financeLabel(r.finance) + ' · 스트레스 +' + r.stress + '%p)',
        e: '총대출 1억원 이하 또는 소득 미입력 — <b>DSR 미적용</b>',
        w: '은행권은 총대출액 1억원 초과 차주에게 DSR 40%를 적용합니다.'
      });
    }
    steps.push({
      t: '최종 예상 한도',
      e: r.banned
        ? '<b>0원 (취급 금지)</b>'
        : 'min(LTV·상한 반영 ' + S.korean(sel.afterCap) + ', DSR 한도 ' + (sel.dsrLimit == null ? '미적용' : S.korean(sel.dsrLimit)) + ') = <b>' + S.korean(sel.finalAmount) + '</b>',
      w: sel.finalAmount > 0
        ? '월 예상 원리금 ' + S.won(Math.round(sel.monthlyPayment)) + ' (참고금리 ' + r.rate.toFixed(2) + '% · ' + r.yearsApplied + '년 원리금균등) · 실제 한도는 금융회사 심사로 확정됩니다.'
        : 'LTV 여유·취급 조건을 바꾸면 한도가 달라집니다.'
    });
    $('steps').innerHTML = K.steps(steps);

    /* ---- 모바일 요약 바 ---- */
    K.mbar('예상 후순위 한도', S.won(sel.finalAmount));

    /* ---- 복사용 텍스트 ---- */
    var lines = [
      '[셈판 후순위 · 생활안정자금 대출 한도 · 2026.12.29 기준]',
      '담보주택: ' + region.short + ' (' + (region.regulated ? '규제지역' : '비규제지역') + ' · ' + (region.metro ? '수도권' : '비수도권') + ') · 방공제 ' + bangsLabel(region.bangs),
      '담보평가액 ' + S.won(r.price) + ' · 선순위 채권최고액 ' + S.won(r.senior) + ' · 임차보증금 공제 ' + S.won(r.deduction),
      '보유 주택 수(수도권·규제지역): ' + r.houses + '주택 · 금융권: ' + financeLabel(r.finance) + ' · LTV 기준: ' + pct + '%',
      'LTV 한도 ' + S.won(sel.ltvLimit) + ' → 여유 ' + S.won(sel.room) + ' → 1억 상한 반영 ' + S.won(sel.afterCap),
      'DSR ' + r.dsrPercent + '% 한도 ' + (sel.dsrLimit == null ? '미적용' : S.won(sel.dsrLimit)) + ' · 스트레스 +' + r.stress + '%p · 만기 ' + r.yearsApplied + '년 · 참고금리 ' + r.rate.toFixed(2) + '%',
      '최종 예상 한도: ' + S.won(sel.finalAmount) + (r.banned ? ' (취급 금지 — 수도권·규제지역 내 2주택 이상)' : ''),
      '월 예상 원리금: ' + S.won(Math.round(sel.monthlyPayment))
    ];
    if (region.regulated) {
      lines.push('LTV 40% 기준 여력 ' + S.won(r.ltv40.room) + ' / 최종 ' + S.won(r.ltv40.finalAmount) +
        ' · LTV 50% 기준 여력 ' + S.won(r.ltv50.room) + ' / 최종 ' + S.won(r.ltv50.finalAmount));
    }
    K.copy(lines.join('\n'));
  }

  /* ---------- 이벤트 ---------- */
  K.bindMoney(['al-price', 'al-senior', 'al-deposit', 'al-income', 'al-existing'], render);
  ['al-region', 'al-houses', 'al-ltvmode', 'al-finance', 'al-years', 'al-bangs'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('change', render);
  });
  var rateEl = $('al-rate');
  if (rateEl) {
    rateEl.addEventListener('input', function () {
      this.value = this.value.replace(/[^0-9.]/g, '').slice(0, 5);
      render();
    });
    rateEl.addEventListener('change', function () {
      var v = parseFloat(this.value);
      if (!isFinite(v) || v < 0) v = 0;
      if (v > 20) v = 20;
      this.value = v.toFixed(1);
      render();
    });
  }
  $('btn-print').addEventListener('click', function () { window.print(); });

  render();
})();
