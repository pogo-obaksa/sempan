/* 셈판 — 내 집 마련 대출 통합 비교 계산 엔진
 * (신생아 특례 디딤돌 · 생애최초/일반 디딤돌 · 아낌e-보금자리론 · 시중은행 주담대)
 *
 * · 화면(DOM)과 분리된 순수 계산 모듈입니다. 브라우저에서는 window.HLC,
 *   Node 단위 테스트에서는 require() 로 불러 window.LIFECALC.homeLoan 상수를 씁니다.
 * · 기준일 2026.12.25 — 값은 data/constants-2026.js 의 homeLoan 블록 한 곳에서 관리합니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HLC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function constants() {
    var src = (typeof window !== 'undefined' && window.LIFECALC) ? window.LIFECALC
      : (typeof globalThis !== 'undefined' ? globalThis.LIFECALC : null);
    if (!src || !src.homeLoan) throw new Error('LIFECALC.homeLoan constants are not loaded');
    return src.homeLoan;
  }

  /* ---------- 숫자 도우미 ---------- */

  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function nonNeg(n) {
    n = Number(n);
    return isFinite(n) && n > 0 ? n : 0;
  }

  /* 만원 단위로 내림 (한도·부족분 표시를 깔끔하게) */
  function floorMan(n) {
    n = Number(n) || 0;
    if (!isFinite(n) || n <= 0) return 0;
    return Math.floor(n / 10000) * 10000;
  }

  function comma(n) {
    return new Intl.NumberFormat('ko-KR').format(Math.round(Number(n) || 0));
  }

  /* 238000000 → "2억 3,800만원" */
  function korean(n) {
    n = Math.round(Number(n) || 0);
    if (n === 0) return '0원';
    var neg = n < 0;
    n = Math.abs(n);
    var eok = Math.floor(n / 100000000);
    var man = Math.floor((n % 100000000) / 10000);
    var rest = n % 10000;
    var out = [];
    if (eok) out.push(eok + '억');
    if (man) out.push(comma(man) + '만');
    if (rest) out.push(comma(rest));
    return (neg ? '−' : '') + out.join(' ') + '원';
  }

  /* ---------- 상환 계산 ---------- */

  /* 원리금균등 월 납입액 (반올림 전) */
  function monthlyEqualPayment(P, annualRate, months) {
    if (P <= 0 || months <= 0) return 0;
    var i = annualRate / 100 / 12;
    if (i <= 0) return P / months;
    return P * i / (1 - Math.pow(1 + i, -months));
  }

  /* 상환 시뮬레이션 — method: 'ep' 원리금균등 / 'pr' 원금균등 */
  function simulate(P, annualRate, months, method) {
    P = nonNeg(P);
    months = Math.max(1, Math.round(months || 0));
    var rate = Math.max(0, Number(annualRate) || 0);
    var i = rate / 100 / 12;
    if (P <= 0) {
      return { monthly: 0, first: 0, last: 0, total: 0, interest: 0, firstYear: 0 };
    }
    if (method === 'pr') {
      var principal = P / months;
      var first = principal + P * i;
      var last = principal + principal * i;
      var interest = P * i * (months + 1) / 2;
      var total = P + interest;
      var firstYear = 0;
      for (var m = 1; m <= Math.min(12, months); m++) {
        firstYear += principal + (P - principal * (m - 1)) * i;
      }
      return {
        monthly: principal + P * i,
        first: first,
        last: last,
        total: total,
        interest: interest,
        firstYear: firstYear
      };
    }
    var pay = monthlyEqualPayment(P, rate, months);
    return {
      monthly: pay,
      first: pay,
      last: pay,
      total: pay * months,
      interest: pay * months - P,
      firstYear: pay * Math.min(12, months)
    };
  }

  /* 월 납입액 한도로 빌릴 수 있는 원금 (원리금균등 기준) */
  function presentValue(payment, annualRate, months) {
    payment = nonNeg(payment);
    months = Math.max(1, Math.round(months || 0));
    if (payment <= 0) return 0;
    var i = Math.max(0, Number(annualRate) || 0) / 100 / 12;
    if (i <= 0) return payment * months;
    return payment * (1 - Math.pow(1 + i, -months)) / i;
  }

  /* ---------- 상품별 공통 도우미 ---------- */

  function maturityFor(allowed, requested) {
    requested = Math.round(Number(requested) || 0);
    if (allowed.indexOf(requested) !== -1) return requested;
    var below = allowed.filter(function (y) { return y <= requested; });
    if (below.length) return Math.max.apply(null, below);
    return Math.min.apply(null, allowed);
  }

  /* { upTo, rates: [...] } 표에서 소득 구간·만기 인덱스의 금리 */
  function lookupRate(table, income, yearsIndex) {
    for (var i = 0; i < table.length; i++) {
      if (income <= table[i].upTo) return table[i].rates[yearsIndex];
    }
    return table[table.length - 1].rates[yearsIndex];
  }

  function baseProduct(ctx, meta) {
    var loan = ctx.loan;
    var applied = Math.min(loan, meta.maxLoan);
    var shortfall = Math.max(0, loan - meta.maxLoan);
    var sim = simulate(applied, meta.rate, meta.years * 12, ctx.repay);
    var dsrPct = ctx.income > 0 ? (sim.firstYear / ctx.income) * 100 : null;
    return {
      key: meta.key,
      no: meta.no,
      name: meta.name,
      short: meta.short,
      sub: meta.sub,
      badge: meta.badge,
      badgeLabel: meta.badgeLabel || (meta.badge === 'ok' ? '가능' : (meta.badge === 'warn' ? '조건부·주의' : '부적격')),
      reason: meta.reason,
      fails: meta.fails || [],
      warnings: meta.warnings || [],
      notes: meta.notes || [],
      rate: meta.rate,
      rateRange: meta.rateRange || null,
      rateText: '연 ' + r2(meta.rate).toFixed(2) + '%',
      rateNote: meta.rateNote || '',
      prefBestRate: meta.prefBestRate,
      years: meta.years,
      yearsRequested: ctx.years,
      termNote: meta.termNote || '',
      ltvPct: Math.round(meta.ltv * 100),
      capProduct: meta.capProduct,
      ltvLimit: meta.ltvLimit,
      dtiLimit: meta.dtiLimit,
      priceCap: meta.priceCap,
      maxLoan: meta.maxLoan,
      applied: applied,
      shortfall: shortfall,
      monthly: sim.monthly,
      firstPay: sim.first,
      lastPay: sim.last,
      total: sim.total,
      interest: sim.interest,
      dsrPct: dsrPct,
      dsrStressPct: meta.dsrStressPct != null ? meta.dsrStressPct : null,
      limitText: meta.limitText || '',
      rateFormula: meta.rateFormula || '',
      recommended: false,
      lowestRate: false
    };
  }

  /* ---------- 1. 신생아 특례 디딤돌 ---------- */

  function evalNewborn(ctx) {
    var K = constants();
    var N = K.newborn;
    var fails = [], warnings = [], notes = [];
    var years = maturityFor(N.maturities, ctx.years);
    var termNote = years !== ctx.years ? '희망 ' + ctx.years + '년 → 상품 최대 ' + years + '년 적용' : '';

    if (!ctx.isBirth) fails.push('2년 내 출산 가구가 아닙니다(2023.1.1 이후 출생아)');

    /* 소득 — 외벌이 1.3억 / 맞벌이 합산 2억(각 1.3억) */
    if (ctx.isDual) {
      if (ctx.income > N.incomeDual) {
        fails.push('맞벌이 합산소득 ' + korean(ctx.income) + ' > 2억');
      } else if (ctx.selfIncome > N.incomeEach || ctx.spouseIncome > N.incomeEach) {
        fails.push('맞벌이 각 1인 소득 1.3억 초과');
      }
    } else if (ctx.income > N.incomeSingle) {
      fails.push('연소득 ' + korean(ctx.income) + ' > 1.3억');
    }

    if (ctx.assetOver) fails.push('순자산 5억 1,100만원 초과');
    if (ctx.price > N.priceLimit) fails.push('주택가격 ' + korean(ctx.price) + ' > 9억');

    var areaOk = ctx.area > 0 && (ctx.area <= N.areaLimit || (ctx.region === 'local' && ctx.area <= N.areaLimitLocal));
    if (!areaOk) {
      fails.push('전용면적 ' + comma(ctx.area) + '㎡ > 85㎡' + (ctx.region === 'local' ? '' : ' (비수도권 읍·면만 100㎡)'));
    }
    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');

    var ltv = (ctx.firstHome && ctx.region === 'local') ? N.ltvFirstLocal : N.ltv;
    var ltvLimit = ctx.price * ltv;

    var yearsIdx = N.maturities.indexOf(years);
    var rate = lookupRate(N.rateTable, ctx.income, yearsIdx);
    if (ctx.region === 'local') rate -= K.localCut;
    rate = Math.max(N.floor, r2(rate));

    var months = years * 12;
    var dtiLimit = presentValue(ctx.income * N.dti / 12, rate, months);
    var maxLoan = floorMan(Math.min(N.loanCap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    notes.push('특례금리(A) 5년 적용 후 특례종료금리(A1·A2)로 전환 — 추가 출산 1명당 5년 연장(최장 20년)');
    notes.push('우대금리는 별도 없음 · 지방 소재 주택 기본금리 0.2%p 인하 반영');

    var limitText = '상품 한도 ' + korean(N.loanCap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI 60% 상환능력 ' + korean(floorMan(dtiLimit));

    return baseProduct(ctx, {
      key: 'newborn', no: '01', name: '신생아 특례 디딤돌', short: '신생아 특례 디딤돌',
      sub: '2년 내 출산 무주택 가구 · 특례금리 5년',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ') : '출산·소득·순자산·주택가격·면적 기준 충족',
      fails: fails, warnings: warnings, notes: notes,
      rate: rate, rateNote: '공식 범위 연 1.80~4.50% · 내 조건 연 ' + rate.toFixed(2) + '%',
      years: years, termNote: termNote, ltv: ltv, capProduct: N.loanCap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: N.priceLimit, maxLoan: maxLoan,
      limitText: limitText,
      rateFormula: '소득구간·만기 특례금리 ' + rate.toFixed(2) + '%' + (ctx.region === 'local' ? ' (지방 −0.2%p)' : '')
    });
  }

  /* ---------- 2. 생애최초 디딤돌 (일반 디딤돌 포함) ---------- */

  function evalDidimdol(ctx) {
    var K = constants();
    var D = K.didimdol;
    var fails = [], warnings = [], notes = [];
    var years = maturityFor(D.maturities, ctx.years);
    var termNote = years !== ctx.years ? '희망 ' + ctx.years + '년 → 상품 최대 ' + years + '년 적용' : '';
    var yearsIdx = D.maturities.indexOf(years);
    var months = years * 12;

    var mode = ctx.firstHome ? (ctx.isNewlywed ? 'firstNewlywed' : 'first') : 'general';
    var modeLabel = mode === 'firstNewlywed' ? '생애최초신혼 디딤돌'
      : (mode === 'first' ? '생애최초 디딤돌' : '일반 디딤돌');

    var incomeLimit, priceLimit, cap, ltv, floor, rateTable, pref = 0, prefName = '', areaLimit, areaLimitLocal;
    if (mode === 'firstNewlywed') {
      incomeLimit = D.incomeNewlywed;
      priceLimit = D.priceLimitNewlywed;
      cap = D.cap.newlywed;
      ltv = ctx.region === 'local' ? D.ltvFirst : 0.70;
      floor = D.floorFirstNewlywed;
      rateTable = D.rateTableFirstNewlywed;
      areaLimit = D.areaLimit; areaLimitLocal = D.areaLimitLocal;
    } else if (mode === 'first') {
      incomeLimit = D.incomeFirst;
      priceLimit = D.priceLimit;
      cap = ctx.isSingle ? D.cap.singleFirst : D.cap.first;
      ltv = ctx.region === 'local' ? D.ltvFirst : 0.70;
      floor = D.floor;
      rateTable = D.rateTable;
      pref = D.prefFirst; prefName = '생애최초 0.2%p(최대 5년)';
      areaLimit = ctx.isSingle ? D.areaLimitSingle : D.areaLimit;
      areaLimitLocal = ctx.isSingle ? D.areaLimitSingleLocal : D.areaLimitLocal;
    } else {
      incomeLimit = ctx.isNewlywed ? D.incomeNewlywed : D.income;
      priceLimit = ctx.isSingle ? D.priceLimitSingle : (ctx.isNewlywed ? D.priceLimitNewlywed : D.priceLimit);
      cap = ctx.isSingle ? D.cap.single : (ctx.isNewlywed ? D.cap.newlywed : D.cap.general);
      ltv = D.ltv;
      floor = D.floor;
      rateTable = D.rateTable;
      if (ctx.isNewlywed) { pref = D.prefNewlywed; prefName = '신혼 0.2%p(최대 5년)'; }
      areaLimit = ctx.isSingle ? D.areaLimitSingle : D.areaLimit;
      areaLimitLocal = ctx.isSingle ? D.areaLimitSingleLocal : D.areaLimitLocal;
    }

    /* 소득 — 신혼 1인 소득 특례(2026.10.19~): 합산 8,500만 초과라도 신청인 1인 6,000만 이하 */
    var oneIncome = false;
    if (ctx.isNewlywed && ctx.income > D.incomeNewlywed && ctx.isDual &&
        Math.min(ctx.selfIncome, ctx.spouseIncome) <= D.incomeNewlywedOne) {
      oneIncome = true;
      warnings.push('신혼 1인 소득 특례 적용(신청인 6,000만 이하) · 만기별 최고금리 +0.3%p');
    }
    if (ctx.income > incomeLimit && !oneIncome) {
      var limitLabel = mode === 'firstNewlywed' || (mode === 'general' && ctx.isNewlywed) ? '8,500만(신혼)'
        : (mode === 'first' ? '7,000만(생애최초)' : '6,000만');
      fails.push('소득 ' + korean(ctx.income) + ' > ' + limitLabel);
    }
    if (ctx.assetOver) fails.push('순자산 5억 1,100만원 초과');
    if (ctx.price > priceLimit) {
      fails.push('주택가격 ' + korean(ctx.price) + ' > ' + korean(priceLimit)
        + (mode === 'general' && ctx.isSingle ? '(미혼 단독)' : (priceLimit >= D.priceLimitNewlywed ? '(신혼)' : '')));
    }
    var areaOk = ctx.area > 0 && (ctx.area <= areaLimit || (ctx.region === 'local' && ctx.area <= areaLimitLocal));
    if (!areaOk) {
      fails.push('전용면적 ' + comma(ctx.area) + '㎡ > ' + areaLimit + '㎡'
        + (ctx.region === 'local' ? '' : ' (비수도권 읍·면 ' + areaLimitLocal + '㎡까지)'));
    }
    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');

    /* 금리 */
    var rate;
    if (oneIncome) {
      /* 신혼 1인 소득 특례: 만기별 최고 금리 + 0.3%p */
      var top = D.rateTableFirstNewlywed[D.rateTableFirstNewlywed.length - 1].rates;
      rate = top[yearsIdx] + D.oneIncomeAdd;
    } else {
      rate = lookupRate(rateTable, ctx.income, yearsIdx);
    }
    if (ctx.region === 'local') rate -= K.localCut;
    rate = Math.max(floor, r2(rate));

    var prefApplied = Math.min(pref, rate - floor);
    var prefBestRate = r2(Math.max(floor, rate - prefApplied));

    var ltvLimit = ctx.price * ltv;
    var dtiLimit = presentValue(ctx.income * D.dti / 12, rate, months);
    var maxLoan = floorMan(Math.min(cap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    if (ctx.isSingle) notes.push('만 30세 이상 미혼 단독세대주 기준 · 주택가격 3억·전용 60㎡(비수도권 읍·면 70㎡)·한도 1.5억(생애최초 2억)');
    if (mode === 'firstNewlywed') notes.push('생애최초신혼 디딤돌은 일반 생애최초 디딤돌보다 기본금리가 0.30%p 낮습니다');
    if (mode === 'general' && !ctx.isNewlywed && !ctx.isSingle) notes.push('2자녀 이상 가구는 소득 7,000만·집값 6억·한도 3.2억으로 완화됩니다');
    notes.push(mode === 'general' ? '거치 1년 또는 비거치 · 우대금리는 수탁은행 서류 심사로 확정' : '거치 1년 또는 비거치 · 우대금리는 최대 5년 적용, 수탁은행 심사로 확정');

    var limitText = '상품 한도 ' + korean(cap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI 60% 상환능력 ' + korean(floorMan(dtiLimit));

    var rateNote = '기본금리 연 ' + rate.toFixed(2) + '%'
      + (pref ? ' · ' + prefName + ' 반영 시 연 ' + prefBestRate.toFixed(2) + '%' : '')
      + (ctx.region === 'local' ? ' · 지방 −0.2%p 반영' : '');

    return baseProduct(ctx, {
      key: 'first', no: '02', name: '생애최초 디딤돌', short: modeLabel,
      sub: mode === 'firstNewlywed' ? '생애최초 + 신혼(7년 이내) · 소득 8,500만'
        : (mode === 'first' ? '생애최초 무주택 · 소득 7,000만' : '생애최초 아님 → 일반 디딤돌 기준'),
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : (mode === 'firstNewlywed' ? '생애최초·신혼·소득·집값·순자산·면적 충족' : (mode === 'first' ? '생애최초·소득·집값·순자산·면적 충족' : '소득·집값·순자산·면적 충족(일반 디딤돌)')),
      fails: fails, warnings: warnings, notes: notes,
      rate: rate, rateNote: rateNote, prefBestRate: prefBestRate,
      years: years, termNote: termNote, ltv: ltv, capProduct: cap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: priceLimit, maxLoan: maxLoan,
      limitText: limitText,
      rateFormula: modeLabel + ' · ' + (oneIncome ? '만기별 최고금리 + 0.3%p' : '소득구간·만기 기본금리') + ' ' + rate.toFixed(2) + '%'
        + (ctx.region === 'local' ? ' (지방 −0.2%p)' : '')
    });
  }

  /* ---------- 3. 아낌e-보금자리론 ---------- */

  function evalBogeumjari(ctx) {
    var K = constants();
    var B = K.bogeumjari;
    var fails = [], warnings = [], notes = [];
    var years = ctx.years;
    var months = years * 12;

    /* 소득 한도 — 신혼 8,500 / 미성년 자녀 1명 9,000 / 2명 이상 1억 / 일반 7,000 */
    var incomeLimit, limitTag;
    if (ctx.isBirth) { incomeLimit = B.incomeOneChild; limitTag = '1자녀 9,000만'; }
    else if (ctx.isNewlywed) { incomeLimit = B.incomeNewlywed; limitTag = '신혼 8,500만'; }
    else { incomeLimit = B.income; limitTag = '일반 7,000만'; }

    var oneIncome = false;
    if (ctx.isNewlywed && ctx.income > incomeLimit && ctx.isDual &&
        Math.min(ctx.selfIncome, ctx.spouseIncome) <= B.incomeOnePerson) {
      oneIncome = true;
      warnings.push('신혼소득특례 적용(신청인 7,000만 이하)');
    }
    if (ctx.income > incomeLimit && !oneIncome) {
      fails.push('소득 ' + korean(ctx.income) + ' > ' + limitTag);
    }
    if (ctx.price > B.priceLimit) fails.push('주택가격 ' + korean(ctx.price) + ' > 6억');
    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');

    var cap = ctx.firstHome ? B.cap.first : B.cap.general;
    /* LTV·DTI: 생애최초·실수요자(무주택·6억 이하·소득 7천 이하)는 규제지역에서도 차감 없음.
     * 그 밖의 일반 차주가 규제지역이면 아파트 LTV 60%·DTI 50%로 10%p씩 낮아집니다. */
    var regulatedCut = ctx.regulated && !ctx.firstHome && ctx.income > B.income;
    var ltv;
    if (ctx.firstHome) ltv = ctx.region === 'local' ? B.ltvFirst : B.ltv;
    else ltv = regulatedCut ? 0.60 : B.ltv;
    var dtiRate = regulatedCut ? 0.50 : B.dti;
    var ltvLimit = ctx.price * ltv;

    var rate = B.rates[String(years)];
    var addNote = '';
    if (ctx.regulated) { rate += B.regulatedAdd; addNote = ' · 규제지역 가산 +0.2%p'; }

    /* 우대금리 — 합산 최대 1.0%p (아낌e 전자약정·전자등기 0.1%p 포함) */
    var pref = 0, prefNote = [];
    if (ctx.income <= B.income) {
      if (ctx.isNewlywed) { pref += B.prefNewlywed; prefNote.push('신혼 0.3%p'); }
      else if (ctx.isBirth) { pref += B.prefNewborn; prefNote.push('신생아 출산 0.2%p'); }
    }
    pref += B.prefEcontract; prefNote.push('전자약정 0.1%p');
    var prefTotal = Math.min(B.prefCap, pref);
    var prefBestRate = r2(rate - prefTotal);

    if (years >= 40) {
      warnings.push(years === 50
        ? '50년 만기: 만 35세 미만(신혼 만 40세 미만) 확인 필요'
        : '40년 만기: 만 40세 미만(신혼 만 50세 미만) 확인 필요');
    }

    var dtiLimit = presentValue(ctx.income * dtiRate / 12, rate, months);
    var maxLoan = floorMan(Math.min(cap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    notes.push('아파트 LTV ' + Math.round(ltv * 100) + '% 기준(기타주택 65%)' + (regulatedCut ? ' · 규제지역 일반 차주 LTV 60%·DTI 50%' : ' · 규제지역도 생애최초·실수요자는 차감 없음') + ' · 순자산·면적 제한 없음 · DSR 미적용(DTI ' + Math.round(dtiRate * 100) + '%)');
    notes.push('우대금리: ' + prefNote.join('+') + (ctx.isBirth ? ' · 다자녀 0.5~0.7%p 별도(소득 1억 이하)' : '') + ' · 합산 최대 1.0%p');
    notes.push('40년·50년 만기는 연령 요건 충족 시 선택 · 규제지역 +0.2%p 가산은 생애최초도 동일');

    var limitText = '상품 한도 ' + korean(cap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI ' + Math.round(dtiRate * 100) + '% 상환능력 ' + korean(floorMan(dtiLimit));

    return baseProduct(ctx, {
      key: 'bogeum', no: '03', name: '아낌e-보금자리론', short: ctx.firstHome ? '생애최초 보금자리론' : '아낌e-보금자리론',
      sub: '한국주택금융공사 · 장기고정 · 2026.12 공시',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : ('소득(' + limitTag + ')·주택가격 6억 이내' + (ctx.firstHome ? ' · 생애최초 한도 4.2억' : '')),
      fails: fails, warnings: warnings, notes: notes,
      rate: r2(rate),
      rateNote: '기본금리 연 ' + r2(rate).toFixed(2) + '%' + addNote + ' · 우대 최대 1.0%p 반영 시 연 ' + prefBestRate.toFixed(2) + '%',
      prefBestRate: prefTotal,
      years: years, termNote: '', ltv: ltv, capProduct: cap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: B.priceLimit, maxLoan: maxLoan,
      limitText: limitText,
      rateFormula: '아낌e ' + years + '년 고시금리 ' + B.rates[String(years)].toFixed(2) + '%'
        + (ctx.regulated ? ' + 규제지역 0.2%p' : '')
    });
  }

  /* ---------- 4. 일반 시중은행 주담대 (참고) ---------- */

  function evalBank(ctx) {
    var K = constants();
    var BK = K.bank;
    var fails = [], warnings = [], notes = [];
    var years = ctx.years;
    var months = years * 12;

    var rate = r2(Math.min(15, Math.max(0.1, Number(ctx.bankRate) || BK.defaultRate)));

    var ltv;
    if (ctx.regulated) ltv = ctx.firstHome ? BK.ltvRegulatedFirst : BK.ltvRegulated;
    else if (ctx.region === 'local') ltv = ctx.firstHome ? BK.ltvLocalFirst : BK.ltvLocal;
    else ltv = ctx.firstHome ? BK.ltvMetroFirst : BK.ltvMetro;
    var ltvLimit = ctx.price * ltv;

    /* 수도권·규제지역 주택가격별 금액 상한 (15억 이하 6억 / 25억 이하 4억 / 초과 2억) */
    var priceCap = Infinity;
    if (ctx.regulated) {
      for (var i = 0; i < BK.priceCaps.length; i++) {
        if (ctx.price <= BK.priceCaps[i].upTo) { priceCap = BK.priceCaps[i].cap; break; }
      }
    }

    var stress = ctx.region === 'metro' ? BK.stressMetro : BK.stressLocal;
    var dsrLimit = Infinity;
    var dsrApplied = ctx.loan > 100000000;
    if (dsrApplied && ctx.income > 0) {
      dsrLimit = presentValue(ctx.income * BK.dsr / 12, rate + stress, months);
    }

    var maxLoan = floorMan(Math.min(ctx.price, ltvLimit, priceCap, dsrLimit));

    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');
    if (ctx.regulated && !ctx.firstHome) warnings.push('규제지역 무주택 LTV 40% 적용');
    if (ctx.regulated && priceCap < Infinity && priceCap <= maxLoan + 1) {
      notes.push('주택가격별 상한 ' + korean(priceCap) + ' 적용(시가 15억 이하 6억·25억 이하 4억·초과 2억)');
    }
    if (dsrApplied && dsrLimit <= maxLoan + 1) {
      warnings.push('DSR 40%(스트레스 +' + stress.toFixed(2) + '%p) 반영 한도 적용');
    }
    if (ctx.loan > maxLoan && maxLoan > 0) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    } else if (maxLoan === 0 && ctx.price > 0) {
      warnings.push('소득·LTV 기준으로 예상 한도가 0원입니다');
    }

    notes.push('참고 금리 기본값 연 ' + BK.defaultRate.toFixed(2) + '% — ' + BK.refNote);
    notes.push('방공제(서울 5,500만~그 밖 2,500만)·선순위채권·기존 대출 미반영 · 은행·신용도에 따라 달라짐');
    notes.push('스트레스 DSR: ' + (ctx.region === 'metro' ? '수도권 ' : '지방 ') + stress.toFixed(2) + '%p 가산(변동형 100%) · DSR 40%는 총대출 1억 초과 차주');

    var limitText = 'LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price) + ' = ' + korean(ltvLimit)
      + (ctx.regulated ? ' · 주택가격별 상한 ' + korean(priceCap) : '')
      + ' · DSR 40% 한도 ' + (dsrApplied ? korean(floorMan(dsrLimit)) + '(스트레스 +' + stress.toFixed(2) + '%p)' : '미적용(1억 이하)');

    var dsrStressPct = null;
    if (ctx.income > 0) {
      var stressSim = simulate(Math.min(ctx.loan, maxLoan), rate + stress, months, ctx.repay);
      dsrStressPct = (stressSim.firstYear / ctx.income) * 100;
    }

    return baseProduct(ctx, {
      key: 'bank', no: '04', name: '일반 시중은행 주담대', short: '시중은행 주담대',
      sub: '참고 금리 직접 수정 · 은행 심사',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : (ctx.regulated && !ctx.firstHome ? '규제지역 무주택 LTV 40% · 주택가격별 한도 적용'
          : 'LTV·DSR 추정 한도 내에서 신청 가능(은행 심사)'),
      fails: fails, warnings: warnings, notes: notes,
      rate: rate,
      rateNote: '입력 참고금리 연 ' + rate.toFixed(2) + '% · ' + BK.refNote,
      years: years, termNote: '', ltv: ltv, capProduct: Infinity,
      ltvLimit: ltvLimit, dtiLimit: isFinite(dsrLimit) ? floorMan(dsrLimit) : null, priceCap: priceCap, maxLoan: maxLoan,
      dsrStressPct: dsrStressPct,
      limitText: limitText,
      rateFormula: '참고금리 ' + rate.toFixed(2) + '%' + (ctx.region === 'metro' ? ' + 스트레스 3.0%p' : ' + 스트레스 0.75%p')
    });
  }

  /* ---------- 입력 정규화 & 전체 평가 ---------- */

  function normalize(raw) {
    raw = raw || {};
    var house = raw.house || 'birth';
    if (['single', 'newlywed', 'married', 'birth'].indexOf(house) === -1) house = 'birth';
    var isSingle = house === 'single';
    return {
      house: house,
      isSingle: isSingle,
      isBirth: house === 'birth',
      isNewlywed: house === 'newlywed' || (house === 'birth' && !!raw.birthNewlywed),
      selfIncome: nonNeg(raw.selfIncome),
      spouseIncome: isSingle ? 0 : nonNeg(raw.spouseIncome),
      firstHome: !!raw.firstHome,
      price: nonNeg(raw.price),
      region: raw.region === 'local' ? 'local' : 'metro',
      regulated: raw.region === 'local' ? false : !!raw.regulated,
      area: nonNeg(raw.area),
      loan: nonNeg(raw.loan),
      years: [10, 15, 20, 30, 40, 50].indexOf(Number(raw.years)) !== -1 ? Number(raw.years) : 30,
      repay: raw.repay === 'pr' ? 'pr' : 'ep',
      assetOver: !!raw.assetOver,
      bankRate: nonNeg(raw.bankRate) || 5.0
    };
  }

  function evaluate(raw) {
    var ctx = normalize(raw);
    ctx.income = ctx.selfIncome + ctx.spouseIncome;
    ctx.isDual = ctx.spouseIncome > 0;

    var products = [
      evalNewborn(ctx),
      evalDidimdol(ctx),
      evalBogeumjari(ctx),
      evalBank(ctx)
    ];

    /* 추천 — 자격 충족(부적격 아님) + 희망 대출액 충족 상품 우선, 기본금리 낮은 순 → 월 납입액 낮은 순 */
    var eligible = products.filter(function (p) { return p.badge !== 'no'; });
    var full = eligible.filter(function (p) { return p.shortfall === 0; });
    var pool = full.length ? full : eligible;
    pool.sort(function (a, b) {
      if (a.rate !== b.rate) return a.rate - b.rate;
      return a.monthly - b.monthly;
    });
    var rec = pool.length ? pool[0] : null;
    if (rec) rec.recommended = true;

    /* 최저금리 표시 — 자격 충족 상품 중 */
    if (eligible.length) {
      var minRate = Math.min.apply(null, eligible.map(function (p) { return p.rate; }));
      eligible.forEach(function (p) { if (p.rate === minRate) p.lowestRate = true; });
    }

    return {
      ctx: ctx,
      products: products,
      recommend: rec,
      eligibleCount: eligible.length
    };
  }

  return {
    monthlyEqualPayment: monthlyEqualPayment,
    simulate: simulate,
    presentValue: presentValue,
    maturityFor: maturityFor,
    lookupRate: lookupRate,
    comma: comma,
    floorMan: floorMan,
    korean: korean,
    normalize: normalize,
    evaluate: evaluate,
    evaluateProducts: {
      newborn: evalNewborn,
      didimdol: evalDidimdol,
      bogeumjari: evalBogeumjari,
      bank: evalBank
    }
  };
});
