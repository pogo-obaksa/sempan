/* 셈판 — 내 집 마련 대출 통합 비교 계산 엔진
 * (신생아 특례 디딤돌 · 생애최초/일반 디딤돌 · 아낌e-보금자리론 · 시중은행 주담대)
 *
 * · 화면(DOM)과 분리된 순수 계산 모듈입니다. 브라우저에서는 window.HLC,
 *   Node 단위 테스트에서는 require() 로 불러 window.LIFECALC.homeLoan 상수를 씁니다.
 * · 기준일 2026.12.25 — 값은 data/constants-2026.js 의 homeLoan 블록 한 곳에서 관리합니다.
 * · 상환방식: 원리금균등(ep) · 원금균등(pr) · 체증식(gr)
 *   - 체증식: HF(한국주택금융공사) 안내 「매월 상환액이 일정금액씩 증가」 구조.
 *     첫 회차 원리금 = 월 이자 × 1.02, 매월 일정액(d) 증가, d 는 전체 회차 현재가치 합 = 원금이 되도록 역산.
 *     (HF 공개 예시 1억·3%·10년 → 1년차 389만/10년차 2,019만/총이자 2,039만,
 *      3억·3.85%·30년 → 2회차 983,879원·매월 +2,921원·총이자 24,260만원과 0.5% 이내 일치)
 *   - 신생아 특례 디딤돌: 1~60회차 특례금리(A), 61회차부터 대출접수일 기준 전환금리(A1/A2) 2구간.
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

  /* 현재가치 계수
   *   S0 = Σ_{k=1..n} v^k            (매회 1원 연금현가)
   *   S1 = Σ_{k=1..n} (k-1)·v^k      (매회 증가분 연금현가)
   *   sumK = Σ_{k=1..n} k·v^k        (= S0 + S1)
   */
  function annuityFactors(annualRate, months) {
    var n = Math.max(1, Math.round(months || 0));
    var i = Math.max(0, Number(annualRate) || 0) / 100 / 12;
    if (i <= 0) {
      return { i: 0, S0: n, S1: n * (n - 1) / 2, sumK: n * (n + 1) / 2 };
    }
    var v = 1 / (1 + i);
    var vn = Math.pow(v, n);
    var S0 = (1 - vn) / i;
    var sumK = v * (1 - (n + 1) * vn + n * vn * v) / ((1 - v) * (1 - v));
    return { i: i, S0: S0, S1: sumK - S0, sumK: sumK };
  }

  /* 체증식 첫 회차 원리금·월 증가액 (HF 공시 예시 기준 근사)
   *   A1 = 월 이자 × 1.02   (첫 회차에도 소액의 원금을 포함)
   *   Σ (A1 + (k-1)·d) / (1+i)^k = P  를 d 에 대해 풀어 만기 잔액 0 보장
   */
  function graduatedParams(P, annualRate, months) {
    var n = Math.max(1, Math.round(months || 0));
    var f = annuityFactors(annualRate, n);
    if (!(P > 0)) return { A1: 0, d: 0 };
    var A1 = f.i > 0 ? P * f.i * 1.02 : P / n;
    var d = f.S1 > 0 ? (P - A1 * f.S0) / f.S1 : 0;
    if (!isFinite(d) || d < 0) d = 0;
    return { A1: A1, d: d };
  }

  /* 구간(금리·개월) 배열로 상환 시뮬레이션
   *   method: 'ep' 원리금균등 / 'pr' 원금균등 / 'gr' 체증식
   *   - ep: 구간이 바뀌면 남은 잔액·남은 기간으로 재산정 (신생아 특례 6년차 전환)
   *   - pr: 매월 원금 P/총개월 고정, 이자만 구간 금리 적용
   *   - gr: 첫 구간은 전체 기간 기준 체증식으로 A1·d 산정, 구간이 바뀌면 직전 회차 납입액에서
   *         이어 증가하도록 새 증가액 d 를 재산정 (납입액 단조 증가 유지 · 만기 잔액 0)
   */
  function simulateStages(P, stages, method) {
    P = nonNeg(P);
    var clean = [];
    stages = stages || [];
    for (var s = 0; s < stages.length; s++) {
      var mm = Math.max(0, Math.round(Number(stages[s].months) || 0));
      if (mm > 0) clean.push({ rate: Math.max(0, Number(stages[s].rate) || 0), months: mm });
    }
    var N = 0;
    for (var q = 0; q < clean.length; q++) N += clean[q].months;

    function emptyResult() {
      return {
        monthly: 0, first: 0, mid: 0, last: 0, midMonth: Math.ceil(N / 2) || 0,
        total: 0, interest: 0, firstYear: 0, dsrAnnual: 0, payments: [],
        stages: clean.map(function (st) { return { rate: st.rate, months: st.months, firstPay: 0, lastPay: 0 }; })
      };
    }
    if (P <= 0 || N <= 0 || !clean.length) return emptyResult();

    var multi = clean.length > 1;
    var midIdx = Math.ceil(N / 2);          /* 1-based 회차 (30년 → 180회차) */

    /* --- 원리금균등: 구간 1개면 기존 공식 그대로(1원 단위 동일) --- */
    if (method !== 'gr' && method !== 'pr') {
      if (!multi) {
        var pay = monthlyEqualPayment(P, clean[0].rate, N);
        var payListOne = [];
        for (var pk = 0; pk < N; pk++) payListOne.push(pay);
        var simOne = {
          monthly: pay, first: pay, mid: pay, last: pay, midMonth: midIdx,
          total: pay * N, interest: pay * N - P,
          firstYear: pay * Math.min(12, N), dsrAnnual: pay * Math.min(12, N),
          payments: payListOne,
          stages: [{ rate: clean[0].rate, months: N, firstPay: pay, lastPay: pay }]
        };
        return simOne;
      }
      var balE = P, remE = N, paymentsE = [], stageE = [], totalE = 0, intE = 0, firstYearE = 0;
      for (var se = 0; se < clean.length; se++) {
        var stE = clean[se];
        var ie = stE.i = stE.rate / 100 / 12;
        var payE = monthlyEqualPayment(balE, stE.rate, remE);
        var stageFirstE = payE, stageLastE = payE, balStartE = balE;
        for (var me = 1; me <= stE.months; me++) {
          var intPay = balE * ie;
          var curPay = payE;
          if (se === clean.length - 1 && me === stE.months) curPay = balE + intPay;
          var prinE = curPay - intPay;
          balE -= prinE;
          totalE += curPay;
          intE += intPay;
          if (paymentsE.length < 12) firstYearE += curPay;
          paymentsE.push(curPay);
          stageLastE = curPay;
        }
        remE -= stE.months;
        stageE.push({ rate: stE.rate, months: stE.months, firstPay: stageFirstE, lastPay: stageLastE, balanceStart: balStartE });
      }
      return {
        monthly: paymentsE[0], first: paymentsE[0], mid: paymentsE[midIdx - 1], last: paymentsE[N - 1],
        midMonth: midIdx, total: totalE, interest: totalE - P,
        firstYear: firstYearE, dsrAnnual: firstYearE, payments: paymentsE, stages: stageE
      };
    }

    /* --- 원금균등 --- */
    if (method === 'pr') {
      if (!multi) {
        var principal = P / N;
        var i = clean[0].rate / 100 / 12;
        var firstP = principal + P * i;
        var lastP = principal + principal * i;
        var interestP = P * i * (N + 1) / 2;
        var totalP = P + interestP;
        var firstYearP = 0;
        for (var m = 1; m <= Math.min(12, N); m++) {
          firstYearP += principal + (P - principal * (m - 1)) * i;
        }
        var midPayP = principal + (P - principal * (midIdx - 1)) * i;
        var payListPr = [];
        for (var pl = 0; pl < N; pl++) payListPr.push(principal + (P - principal * pl) * i);
        return {
          monthly: firstP, first: firstP, mid: midPayP, last: lastP, midMonth: midIdx,
          total: totalP, interest: interestP, firstYear: firstYearP, dsrAnnual: firstYearP, payments: payListPr,
          stages: [{ rate: clean[0].rate, months: N, firstPay: firstP, lastPay: lastP }]
        };
      }
      var principalP = P / N, balP = P, paymentsP = [], stageP = [], totalP2 = 0, intP2 = 0, firstYearP2 = 0;
      for (var sp = 0; sp < clean.length; sp++) {
        var stP = clean[sp], ip = stP.rate / 100 / 12;
        var sFirstP = 0, sLastP = 0, balStartP = balP;
        for (var mp = 1; mp <= stP.months; mp++) {
          var curPrin = (paymentsP.length === N - 1) ? balP : principalP;
          var intP = balP * ip;
          var curPayP = curPrin + intP;
          balP -= curPrin;
          totalP2 += curPayP;
          intP2 += intP;
          if (paymentsP.length < 12) firstYearP2 += curPayP;
          paymentsP.push(curPayP);
          if (mp === 1) sFirstP = curPayP;
          sLastP = curPayP;
        }
        stageP.push({ rate: stP.rate, months: stP.months, firstPay: sFirstP, lastPay: sLastP, balanceStart: balStartP });
      }
      return {
        monthly: paymentsP[0], first: paymentsP[0], mid: paymentsP[midIdx - 1], last: paymentsP[N - 1],
        midMonth: midIdx, total: totalP2, interest: totalP2 - P,
        firstYear: firstYearP2, dsrAnnual: firstYearP2, payments: paymentsP, stages: stageP
      };
    }

    /* --- 체증식 --- */
    var g0 = graduatedParams(P, clean[0].rate, N);
    var A1 = g0.A1, d = g0.d;
    var balG = P, paymentsG = [], stageG = [], totalG = 0, intG = 0, firstYearG = 0;
    var kG = 0, lastPayG = 0;
    var gradInfo = { A1: A1, d: d, d2: 0 };
    for (var sg = 0; sg < clean.length; sg++) {
      var stG = clean[sg], ig = stG.rate / 100 / 12;
      var isLastG = sg === clean.length - 1;
      if (sg > 0) {
        var remG = 0;
        for (var tg = sg; tg < clean.length; tg++) remG += clean[tg].months;
        var fG = annuityFactors(stG.rate, remG);
        var dNext = fG.sumK > 0 ? (balG - lastPayG * fG.S0) / fG.sumK : 0;
        if (!isFinite(dNext) || dNext < 0) dNext = 0;
        d = dNext;
        gradInfo.d2 = d;
      }
      var sFirstG = 0, sLastG = 0, balStartG = balG;
      var basePayG = lastPayG;   /* 2구간 이후: 직전 구간 마지막 회차 납입액에서 이어서 증가 */
      for (var mg = 1; mg <= stG.months; mg++) {
        var curPayG = sg === 0 ? (A1 + kG * d) : (basePayG + mg * d);
        var intGm = balG * ig;
        if (isLastG && mg === stG.months) curPayG = balG + intGm;
        var prinG = curPayG - intGm;
        balG -= prinG;
        totalG += curPayG;
        intG += intGm;
        if (paymentsG.length < 12) firstYearG += curPayG;
        paymentsG.push(curPayG);
        if (mg === 1) sFirstG = curPayG;
        sLastG = curPayG;
        lastPayG = curPayG;
        kG++;
      }
      stageG.push({ rate: stG.rate, months: stG.months, firstPay: sFirstG, lastPay: sLastG, balanceStart: balStartG });
    }
    /* DTI·DSR 참고: HF 기준 체증식은 초기 10년(만기 10년이면 5년) 평균 상환액으로 산정 */
    var dsrWindow = (N === 120) ? 60 : Math.min(120, N);
    var avgWindow = 0;
    for (var w = 0; w < dsrWindow; w++) avgWindow += paymentsG[w];
    avgWindow = avgWindow / dsrWindow;
    return {
      monthly: paymentsG[0], first: paymentsG[0], mid: paymentsG[midIdx - 1], last: paymentsG[N - 1],
      midMonth: midIdx, total: totalG, interest: totalG - P,
      firstYear: firstYearG, dsrAnnual: avgWindow * 12, payments: paymentsG, stages: stageG, grad: gradInfo
    };
  }

  /* 상환 시뮬레이션 — method: 'ep' 원리금균등 / 'pr' 원금균등 / 'gr' 체증식 */
  function simulate(P, annualRate, months, method) {
    P = nonNeg(P);
    months = Math.max(1, Math.round(months || 0));
    var rate = Math.max(0, Number(annualRate) || 0);
    if (P <= 0) {
      return { monthly: 0, first: 0, mid: 0, last: 0, midMonth: Math.ceil(months / 2), total: 0, interest: 0, firstYear: 0, dsrAnnual: 0, stages: [] };
    }
    if (method !== 'gr' && method !== 'pr') {
      var pay = monthlyEqualPayment(P, rate, months);
      return {
        monthly: pay, first: pay, mid: pay, last: pay, midMonth: Math.ceil(months / 2),
        total: pay * months, interest: pay * months - P,
        firstYear: pay * Math.min(12, months), dsrAnnual: pay * Math.min(12, months),
        stages: [{ rate: rate, months: months, firstPay: pay, lastPay: pay }]
      };
    }
    if (method === 'pr') {
      var principal = P / months;
      var i = rate / 100 / 12;
      var first = principal + P * i;
      var last = principal + principal * i;
      var interest = P * i * (months + 1) / 2;
      var total = P + interest;
      var firstYear = 0;
      for (var m = 1; m <= Math.min(12, months); m++) {
        firstYear += principal + (P - principal * (m - 1)) * i;
      }
      return {
        monthly: first, first: first, mid: principal + (P - principal * (Math.ceil(months / 2) - 1)) * i,
        last: last, midMonth: Math.ceil(months / 2), total: total, interest: interest,
        firstYear: firstYear, dsrAnnual: firstYear,
        stages: [{ rate: rate, months: months, firstPay: first, lastPay: last }]
      };
    }
    return simulateStages(P, [{ rate: rate, months: months }], 'gr');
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

  /* ---------- 우대금리 적용 ---------- */

  /* baseRate 에서 우대금리(raw, 상한 cap, 하한 floor)를 반영한 적용금리 계산 */
  function applyPreference(baseRate, raw, cap, floor) {
    raw = Math.max(0, Number(raw) || 0);
    cap = Math.max(0, Number(cap) || 0);
    var capped = Math.min(raw, cap);
    var maxDiscount = (floor == null) ? capped : Math.max(0, r2(baseRate - floor));
    var applied = Math.min(capped, maxDiscount);
    applied = Math.round(applied * 100) / 100;
    var rate = applied > 0 ? r2(baseRate - applied) : baseRate;
    return {
      raw: r2(raw), cap: cap, capped: r2(capped), applied: applied, rate: rate,
      floor: (floor == null ? null : floor),
      floorHit: floor != null && capped > maxDiscount + 1e-9
    };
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

  /* 체증식 선택 가능 여부 — 상품별 공식 요건(2026.12 KB·하나은행 공시 / HF 상품안내) */
  function repayDecision(ctx, productKey) {
    if (ctx.repay !== 'gr') return { method: ctx.repay, fallback: false, badge: '', reason: '' };
    if (productKey === 'bank') {
      return {
        method: 'ep', fallback: true, badge: '체증식 미지원 · 원리금균등 기준',
        reason: '일반 시중은행 주담대는 체증식 분할상환을 취급하지 않아 원리금균등으로 계산합니다.'
      };
    }
    if (!ctx.under40) {
      return {
        method: 'ep', fallback: true, badge: '체증식 미지원 · 원리금균등 기준',
        reason: '체증식 분할상환은 접수일 현재 만 40세 미만 근로소득자만 선택할 수 있어 원리금균등으로 계산합니다.'
      };
    }
    if (productKey === 'bogeum' && ctx.years === 50) {
      return {
        method: 'ep', fallback: true, badge: '체증식 미지원 · 원리금균등 기준',
        reason: '아낌e-보금자리론 체증식은 50년 만기를 선택할 수 없어(최대 40년) 원리금균등으로 계산합니다.'
      };
    }
    return {
      method: 'gr', fallback: false, badge: '체증식 적용',
      reason: productKey === 'bogeum' ? '만 40세 미만 · 공사 사전심사 조건' : '만 40세 미만 · 고정금리 선택 조건'
    };
  }

  function baseProduct(ctx, meta) {
    var loan = ctx.loan;
    var applied = Math.min(loan, meta.maxLoan);
    var shortfall = Math.max(0, loan - meta.maxLoan);
    var method = meta.repayMethod || ctx.repay;
    var stages = meta.stages || [{ rate: meta.effRate != null ? meta.effRate : meta.rate, months: meta.years * 12 }];
    var sim = simulateStages(applied, stages, method);
    var dsrPct = ctx.income > 0 ? (sim.dsrAnnual / ctx.income) * 100 : null;
    var effRate = meta.effRate != null ? meta.effRate : meta.rate;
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
      effRate: effRate,
      rateRange: meta.rateRange || null,
      rateText: '연 ' + r2(meta.rate).toFixed(2) + '%',
      effRateText: '연 ' + r2(effRate).toFixed(2) + '%',
      rateNote: meta.rateNote || '',
      prefBestRate: meta.prefBestRate,
      prefInfo: meta.prefInfo || null,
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
      midPay: sim.mid,
      midMonth: sim.midMonth,
      lastPay: sim.last,
      total: sim.total,
      interest: sim.interest,
      stageInfo: sim.stages,
      gradInfo: sim.grad || null,
      switchInfo: meta.switchInfo || null,
      repayRequested: ctx.repay,
      repayMethod: method,
      repayFallback: !!meta.repayFallback,
      repayBadge: meta.repayBadge || '',
      repayReason: meta.repayReason || '',
      dsrPct: dsrPct,
      dsrStressPct: meta.dsrStressPct != null ? meta.dsrStressPct : null,
      limitText: meta.limitText || '',
      rateFormula: meta.rateFormula || '',
      rateType: meta.rateType || null,
      rateTypeAdd: meta.rateTypeAdd != null ? meta.rateTypeAdd : null,
      rateTypeForced: !!meta.rateTypeForced,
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
    if (ctx.area <= 0) {
      fails.push('전용면적을 입력하세요');
    } else if (!areaOk) {
      fails.push('전용면적 ' + comma(ctx.area) + '㎡ > 85㎡' + (ctx.region === 'local' ? '' : ' (비수도권 읍·면만 100㎡)'));
    }
    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');
    if (ctx.income <= 0) warnings.push('연소득을 입력하세요');

    var ltv = (ctx.firstHome && ctx.region === 'local') ? N.ltvFirstLocal : N.ltv;
    var ltvLimit = ctx.price * ltv;

    var yearsIdx = N.maturities.indexOf(years);
    var rate = lookupRate(N.rateTable, ctx.income, yearsIdx);
    if (ctx.localCut) rate -= K.localCut;
    rate = Math.max(N.floor, r2(rate));          /* 특례금리 A (지방 인하 반영) */

    /* 우대금리(B): 중복 가능, 최대 0.5%p, 최저 연 1.2% */
    var pref = applyPreference(rate, ctx.pref.newborn + ctx.pref.direct, N.prefCap, N.floor);
    var eff1 = pref.applied > 0 ? pref.rate : rate;

    /* 6년차 전환금리 (대출접수일 기준 · 2026.11.26 KB 공시)
     *  A1 (접수 시 부부합산 8,500만 이하): 특례금리(A) + 0.75%p
     *  A2 (8,500만 초과): 한국은행 예금은행 주담대 금리 vs 은행연합회 최저금리 중 작은 값(4.77%, 2026.11 접수분)
     *      하한 — 1.3억 이하: 8,500만 이하 전환 후 최고금리(4.90%), 1.3억 초과: 특례금리 + 0.2%p
     */
    var switchBase, switchLabel, switchNote;
    if (ctx.income <= N.afterThreshold) {
      switchBase = r2(rate + N.afterA1Add);
      switchLabel = 'A1';
      switchNote = 'A1 · 특례금리 + ' + N.afterA1Add.toFixed(2) + '%p (2026.11.26 기준)';
    } else {
      var lower = ctx.income <= N.afterA2UpperThreshold ? N.afterA2FloorMaxA1 : r2(rate + N.afterA2UpperAdd);
      switchBase = r2(Math.max(N.afterA2Rate, lower));
      switchLabel = 'A2';
      switchNote = 'A2 · 시중 주담대 최저 ' + N.afterA2Rate.toFixed(2) + '%(2026.11 접수분)'
        + (switchBase > N.afterA2Rate ? ' · 하한 ' + lower.toFixed(2) + '% 적용' : '');
    }
    var eff2 = pref.applied > 0 ? Math.max(N.floor, r2(switchBase - pref.applied)) : switchBase;
    var months = years * 12;
    var stages = [{ rate: eff1, months: Math.min(N.specialMonths, months) }];
    if (months > N.specialMonths) stages.push({ rate: eff2, months: months - N.specialMonths });

    var repay = repayDecision(ctx, 'newborn');
    if (repay.fallback) warnings.push(repay.reason);
    if (repay.method === 'gr') notes.push('체증식 분할상환: ' + repay.reason + ' · 초회차 납입액이 가장 적고 매월 일정액씩 늘어납니다');

    var dtiLimit = presentValue(ctx.income * N.dti / 12, eff1, months);
    var maxLoan = floorMan(Math.min(N.loanCap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    notes.push('특례금리(A) 5년 적용 후 6년차부터 대출접수일 기준 전환금리(' + switchLabel + ') — 추가 출산 1명당 5년 연장(최장 20년, 2026.10.19~)');
    notes.push('우대금리(B) 중복 가능 · 최대 ' + N.prefCap.toFixed(1) + '%p · 최종 하한 연 1.2%' + (ctx.localCut ? ' · 지방 소재 주택 기본금리 0.20%p 인하 반영' : ''));
    notes.push('최종 적용 금리방식(고정/변동 주기)은 대출 실행 약정서에서 확인');

    var limitText = '상품 한도 ' + korean(N.loanCap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI 60% 상환능력 ' + korean(floorMan(dtiLimit));

    var rateNote = '공식 범위 연 1.80~4.50% · 특례 연 ' + rate.toFixed(2) + '% (1~5년) → 6년차 연 ' + switchBase.toFixed(2) + '% (' + switchLabel + ')';
    if (pref.applied > 0) {
      rateNote += ' · 우대 −' + pref.applied.toFixed(2) + '%p 반영 시 연 ' + eff1.toFixed(2) + '% → 6년차 연 ' + eff2.toFixed(2) + '%';
    }

    return baseProduct(ctx, {
      key: 'newborn', no: '01', name: '신생아 특례 디딤돌', short: '신생아 특례 디딤돌',
      sub: '2년 내 출산 무주택 가구 · 특례금리 5년 → 6년차 전환',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ') : '출산·소득·순자산·주택가격·면적 기준 충족',
      fails: fails, warnings: warnings, notes: notes,
      rate: rate, effRate: eff1, stages: stages,
      rateNote: rateNote,
      prefInfo: pref,
      switchInfo: { label: switchLabel, baseRate: switchBase, effRate: eff2, note: switchNote, month: N.specialMonths, maxYears: N.specialMaxYears },
      years: years, termNote: termNote, ltv: ltv, capProduct: N.loanCap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: N.priceLimit, maxLoan: maxLoan,
      repayMethod: repay.method, repayFallback: repay.fallback, repayBadge: repay.badge, repayReason: repay.reason,
      limitText: limitText,
      rateFormula: '소득구간·만기 특례금리 ' + rate.toFixed(2) + '%' + (ctx.localCut ? ' (지방 −0.20%p)' : '')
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
    if (ctx.area <= 0) {
      fails.push('전용면적을 입력하세요');
    } else if (!areaOk) {
      fails.push('전용면적 ' + comma(ctx.area) + '㎡ > ' + areaLimit + '㎡'
        + (ctx.region === 'local' ? '' : ' (비수도권 읍·면 ' + areaLimitLocal + '㎡까지)'));
    }
    if (ctx.price <= 0) warnings.push('주택가격을 입력하세요');
    if (ctx.income <= 0) warnings.push('연소득을 입력하세요');

    /* 금리 */
    /* 체증식 분할상환은 고정금리만 선택 가능(공식) → 만기까지 고정(+0.30%p) 자동 적용 */
    var repay = repayDecision(ctx, 'first');
    var grFixed = repay.method === 'gr';
    var rateType = grFixed ? 'fixed' : ctx.rateType;
    var rateTypeAdd = 0;
    if (rateType === 'five') rateTypeAdd = D.rateTypeAdd.five;
    else if (rateType === 'ten') rateTypeAdd = (years === 10) ? D.rateTypeAdd.fixed : D.rateTypeAdd.ten;
    else if (rateType === 'fixed') rateTypeAdd = D.rateTypeAdd.fixed;
    var rateTypeLabel = rateType === 'five' ? '5년 단위 변동 +0.10%p'
      : (rateType === 'ten' ? (years === 10 ? '10년 만기 · 10년 고정 후 변동 → 만기까지 고정 +0.30%p' : '10년 고정 후 변동 +0.20%p')
        : (rateType === 'fixed' ? '만기까지 고정 +0.30%p' : '변동금리(가산 없음)'));

    var lookupBase;
    if (oneIncome) {
      /* 신혼 1인 소득 특례: 만기별 최고 금리 + 0.3%p */
      var top = D.rateTableFirstNewlywed[D.rateTableFirstNewlywed.length - 1].rates;
      lookupBase = top[yearsIdx] + D.oneIncomeAdd;
    } else {
      lookupBase = lookupRate(rateTable, ctx.income, yearsIdx);
    }
    var formulaAdj = '';
    var baseAfterCut = lookupBase;
    if (ctx.localCut) { baseAfterCut -= K.localCut; formulaAdj += ' − 지방 0.20%p'; }
    if (rateTypeAdd) formulaAdj += ' + 금리방식 ' + rateTypeAdd.toFixed(2) + '%p';
    var rate = Math.max(floor, r2(baseAfterCut + rateTypeAdd));

    var prefApplied = Math.min(pref, rate - floor);
    var prefBestRate = r2(Math.max(floor, rate - prefApplied));

    /* 우대금리: 금리우대(택1) + 추가우대(중복) + 직접 입력, 상한 0.5%p(다자녀 0.7%p), 하한 일반 1.5%·생애최초신혼 1.2% */
    var prefFloor = (mode === 'firstNewlywed') ? D.floorFirstNewlywed : D.floor;
    var prefInfo = applyPreference(rate, ctx.pref.didimdol + ctx.pref.direct, ctx.pref.didimdolCap, prefFloor);
    var effRate = prefInfo.applied > 0 ? prefInfo.rate : rate;

    if (repay.fallback) warnings.push(repay.reason);
    if (repay.method === 'gr') notes.push('체증식 분할상환: ' + repay.reason + ' · 초회차 납입액이 가장 적고 매월 일정액씩 늘어납니다');

    var ltvLimit = ctx.price * ltv;
    var dtiLimit = presentValue(ctx.income * D.dti / 12, effRate, months);
    var maxLoan = floorMan(Math.min(cap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    if (ctx.isSingle) notes.push('만 30세 이상 미혼 단독세대주 기준 · 주택가격 3억·전용 60㎡(비수도권 읍·면 70㎡)·한도 1.5억(생애최초 2억)');
    if (mode === 'firstNewlywed') notes.push('생애최초신혼 디딤돌은 일반 생애최초 디딤돌보다 기본금리가 0.30%p 낮습니다');
    if (mode === 'general' && !ctx.isNewlywed && !ctx.isSingle) notes.push('2자녀 이상 가구는 소득 7,000만·집값 6억·한도 3.2억으로 완화됩니다');
    notes.push(mode === 'general' ? '거치 1년 또는 비거치 · 우대금리는 수탁은행 서류 심사로 확정' : '거치 1년 또는 비거치 · 우대금리는 최대 5년 적용, 수탁은행 심사로 확정');
    notes.push('우대금리 상한 0.5%p(다자녀가구 0.7%p) · 하한 연 ' + prefFloor.toFixed(1) + '%' + (ctx.localCut ? ' · 지방 소재 0.20%p 인하는 기본금리에 반영' : ''));
    notes.push('체증식은 접수일 현재 만 40세 미만 근로소득자만 가능(고정금리 자동 적용) · 실행 후 상환방식 변경 불가 · 금리방식 ' + rateTypeLabel);

    var limitText = '상품 한도 ' + korean(cap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI 60% 상환능력 ' + korean(floorMan(dtiLimit));

    var rateNote = '기본금리 연 ' + rate.toFixed(2) + '%'
      + ' · 금리방식 ' + rateTypeLabel + (grFixed ? ' (체증식은 고정금리만)' : '')
      + (pref ? ' · ' + prefName + ' 반영 시 연 ' + prefBestRate.toFixed(2) + '%' : '')
      + (ctx.localCut ? ' · 지방 −0.20%p 반영' : '');
    if (prefInfo.applied > 0) {
      rateNote += ' · 우대 −' + prefInfo.applied.toFixed(2) + '%p 반영 시 연 ' + effRate.toFixed(2) + '%'
        + (prefInfo.floorHit ? ' (하한 연 ' + prefFloor.toFixed(1) + '%)' : '');
    }

    return baseProduct(ctx, {
      key: 'first', no: '02', name: '생애최초 디딤돌', short: modeLabel,
      sub: mode === 'firstNewlywed' ? '생애최초 + 신혼(7년 이내) · 소득 8,500만'
        : (mode === 'first' ? '생애최초 무주택 · 소득 7,000만' : '생애최초 아님 → 일반 디딤돌 기준'),
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : (mode === 'firstNewlywed' ? '생애최초·신혼·소득·집값·순자산·면적 충족' : (mode === 'first' ? '생애최초·소득·집값·순자산·면적 충족' : '소득·집값·순자산·면적 충족(일반 디딤돌)')),
      fails: fails, warnings: warnings, notes: notes,
      rate: rate, effRate: effRate,
      stages: [{ rate: effRate, months: months }],
      rateNote: rateNote, prefBestRate: prefBestRate, prefInfo: prefInfo,
      rateType: rateType, rateTypeAdd: rateTypeAdd, rateTypeForced: grFixed,
      years: years, termNote: termNote, ltv: ltv, capProduct: cap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: priceLimit, maxLoan: maxLoan,
      repayMethod: repay.method, repayFallback: repay.fallback, repayBadge: repay.badge, repayReason: repay.reason,
      limitText: limitText,
      rateFormula: modeLabel + ' · ' + (oneIncome ? '만기별 최고금리 + 0.30%p' : '소득구간·만기 기본금리') + ' ' + r2(lookupBase).toFixed(2) + '%'
        + formulaAdj + (formulaAdj ? ' = ' + rate.toFixed(2) + '%' : '')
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
    if (ctx.income <= 0) warnings.push('연소득을 입력하세요');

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
    var baseRate = r2(rate);

    /* 우대금리 — 합산 최대 1.0%p (아낌e 전자약정·전자등기 0.1%p 포함, 0.1%p는 한도 밖 별도) */
    var pref = 0, prefNote = [];
    if (ctx.income <= B.income) {
      if (ctx.isNewlywed) { pref += B.prefNewlywed; prefNote.push('신혼 0.3%p'); }
      else if (ctx.isBirth) { pref += B.prefNewborn; prefNote.push('신생아 출산 0.2%p'); }
    }
    pref += B.prefEcontract; prefNote.push('전자약정 0.1%p');
    var prefTotal = Math.min(B.prefCap, pref);
    var prefBestRate = r2(rate - prefTotal);

    /* 체크·직접 입력 우대금리: 합산 1.0%p 상한 + 전자약정 0.1%p(한도 밖) */
    var econtract = Math.min(B.prefEcontract, ctx.pref.bogeumEcontract);   /* 0 또는 0.1 */
    var prefInfo = applyPreference(baseRate, ctx.pref.bogeum + ctx.pref.direct, B.prefCap, null);
    if (econtract > 0) {
      prefInfo = applyPreference(baseRate, prefInfo.capped + econtract, B.prefCap + econtract, null);
      prefInfo.cap = B.prefCap;
      prefInfo.econtract = econtract;
      prefInfo.beyond = econtract;
    } else {
      prefInfo.econtract = 0;
      prefInfo.beyond = 0;
    }
    var effRate = prefInfo.applied > 0 ? prefInfo.rate : baseRate;

    var repay = repayDecision(ctx, 'bogeum');
    if (repay.fallback) warnings.push(repay.reason);
    if (repay.method === 'gr') notes.push('체증식 분할상환: ' + repay.reason + ' · 50년 만기 불가 · 실행 후 상환방식 변경 불가');

    if (years >= 40) {
      warnings.push(years === 50
        ? '50년 만기: 만 35세 미만(신혼 만 40세 미만) 확인 필요'
        : '40년 만기: 만 40세 미만(신혼 만 50세 미만) 확인 필요');
    }

    var dtiLimit = presentValue(ctx.income * dtiRate / 12, effRate, months);
    var maxLoan = floorMan(Math.min(cap, ltvLimit, ctx.price, dtiLimit));
    if (ctx.loan > maxLoan) {
      warnings.push('희망 대출 ' + korean(ctx.loan) + ' > 예상 한도 ' + korean(maxLoan) + ' (부족 ' + korean(ctx.loan - maxLoan) + ')');
    }

    notes.push('아파트 LTV ' + Math.round(ltv * 100) + '% 기준(기타주택 65%)' + (regulatedCut ? ' · 규제지역 일반 차주 LTV 60%·DTI 50%' : ' · 규제지역도 생애최초·실수요자는 차감 없음') + ' · 순자산·면적 제한 없음 · DSR 미적용(DTI ' + Math.round(dtiRate * 100) + '%)');
    notes.push('우대금리: ' + prefNote.join('+') + (ctx.isBirth ? ' · 다자녀 0.5~0.7%p 별도(소득 1억 이하)' : '') + ' · 합산 최대 1.0%p(전자약정 0.1%p는 한도 밖)');
    notes.push('40년·50년 만기는 연령 요건 충족 시 선택 · 규제지역 +0.2%p 가산은 생애최초도 동일');
    notes.push('체증식은 만 40세 미만 채무자 + 공사 사전심사 · 50년 만기 불가(10·15·20·30·40년) · 우대금리 합산 최대 1.0%p');

    var limitText = '상품 한도 ' + korean(cap) + ' · LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price)
      + ' = ' + korean(ltvLimit) + ' · DTI ' + Math.round(dtiRate * 100) + '% 상환능력 ' + korean(floorMan(dtiLimit));

    var rateNote = '기본금리 연 ' + baseRate.toFixed(2) + '%' + addNote + ' · 우대 최대 1.0%p 반영 시 연 ' + prefBestRate.toFixed(2) + '%';
    if (prefInfo.applied > 0) {
      rateNote += ' · 입력 우대 −' + prefInfo.applied.toFixed(2) + '%p 반영 시 연 ' + effRate.toFixed(2) + '%';
    }

    return baseProduct(ctx, {
      key: 'bogeum', no: '03', name: '아낌e-보금자리론', short: ctx.firstHome ? '생애최초 보금자리론' : '아낌e-보금자리론',
      sub: '한국주택금융공사 · 장기고정 · 2026.12 공시',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : ('소득(' + limitTag + ')·주택가격 6억 이내' + (ctx.firstHome ? ' · 생애최초 한도 4.2억' : '')),
      fails: fails, warnings: warnings, notes: notes,
      rate: baseRate, effRate: effRate,
      stages: [{ rate: effRate, months: months }],
      rateNote: rateNote,
      prefBestRate: prefTotal, prefInfo: prefInfo,
      years: years, termNote: '', ltv: ltv, capProduct: cap,
      ltvLimit: ltvLimit, dtiLimit: dtiLimit, priceCap: B.priceLimit, maxLoan: maxLoan,
      repayMethod: repay.method, repayFallback: repay.fallback, repayBadge: repay.badge, repayReason: repay.reason,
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
    if (ctx.income <= 0) warnings.push('연소득을 입력하세요');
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
    notes.push('일반 시중은행 주담대는 체증식 분할상환 미지원(원리금균등·원금균등) · 우대금리는 입력한 참고금리에 반영해 직접 수정');

    var limitText = 'LTV ' + Math.round(ltv * 100) + '% × 집값 ' + korean(ctx.price) + ' = ' + korean(ltvLimit)
      + (ctx.regulated ? ' · 주택가격별 상한 ' + korean(priceCap) : '')
      + ' · DSR 40% 한도 ' + (dsrApplied ? korean(floorMan(dsrLimit)) + '(스트레스 +' + stress.toFixed(2) + '%p)' : '미적용(1억 이하)');

    var repay = repayDecision(ctx, 'bank');
    if (repay.fallback) warnings.push(repay.reason);

    var dsrStressPct = null;
    if (ctx.income > 0) {
      var stressSim = simulateStages(Math.min(ctx.loan, maxLoan), [{ rate: rate + stress, months: months }], repay.method);
      dsrStressPct = (stressSim.dsrAnnual / ctx.income) * 100;
    }

    return baseProduct(ctx, {
      key: 'bank', no: '04', name: '일반 시중은행 주담대', short: '시중은행 주담대',
      sub: '참고 금리 직접 수정 · 은행 심사',
      badge: fails.length ? 'no' : (warnings.length ? 'warn' : 'ok'),
      reason: fails.length ? fails.join(' · ')
        : (ctx.regulated && !ctx.firstHome ? '규제지역 무주택 LTV 40% · 주택가격별 한도 적용'
          : 'LTV·DSR 추정 한도 내에서 신청 가능(은행 심사)'),
      fails: fails, warnings: warnings, notes: notes,
      rate: rate, effRate: rate,
      stages: [{ rate: rate, months: months }],
      rateNote: '입력 참고금리 연 ' + rate.toFixed(2) + '% · ' + BK.refNote,
      years: years, termNote: '', ltv: ltv, capProduct: Infinity,
      ltvLimit: ltvLimit, dtiLimit: isFinite(dsrLimit) ? floorMan(dsrLimit) : null, priceCap: priceCap, maxLoan: maxLoan,
      dsrStressPct: dsrStressPct,
      repayMethod: repay.method, repayFallback: repay.fallback, repayBadge: repay.badge, repayReason: repay.reason,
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
    var prefRaw = raw.pref || {};
    var repay = raw.repay === 'pr' ? 'pr' : (raw.repay === 'gr' ? 'gr' : 'ep');
    var region = raw.region === 'local' ? 'local' : 'metro';
    /* 지방 소재(서울·인천·경기 외) 기본금리 0.20%p 인하 — region 이 local 일 때만, 체크박스로 끌 수 있음(기본 적용) */
    var localCut = region === 'local' && (raw.localCut == null ? true : !!raw.localCut);
    /* 금리방식 가산 — 내집마련 디딤돌에만 적용(신생아 특례·보금자리론·시중은행은 미적용) */
    var rateType = ['variable', 'five', 'ten', 'fixed'].indexOf(raw.rateType) !== -1 ? raw.rateType : 'variable';
    return {
      house: house,
      isSingle: isSingle,
      isBirth: house === 'birth',
      isNewlywed: house === 'newlywed' || (house === 'birth' && !!raw.birthNewlywed),
      selfIncome: nonNeg(raw.selfIncome),
      spouseIncome: isSingle ? 0 : nonNeg(raw.spouseIncome),
      firstHome: !!raw.firstHome,
      price: nonNeg(raw.price),
      region: region,
      localCut: localCut,
      regulated: region === 'local' ? false : !!raw.regulated,
      area: nonNeg(raw.area),
      loan: nonNeg(raw.loan),
      years: [10, 15, 20, 30, 40, 50].indexOf(Number(raw.years)) !== -1 ? Number(raw.years) : 30,
      repay: repay,
      under40: !!raw.under40,
      rateType: rateType,
      pref: {
        didimdol: nonNeg(prefRaw.didimdol),
        newborn: nonNeg(prefRaw.newborn),
        bogeum: nonNeg(prefRaw.bogeum),
        bogeumEcontract: Math.min(0.1, nonNeg(prefRaw.bogeumEcontract)),
        direct: Math.min(1.5, nonNeg(prefRaw.direct)),
        didimdolCap: Number(prefRaw.didimdolCap) === 0.7 ? 0.7 : 0.5
      },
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

    /* 추천 — 자격 충족(부적격 아님) + 희망 대출액 충족 상품 우선, 적용금리(우대 반영) 낮은 순 → 월 납입액 낮은 순 */
    var eligible = products.filter(function (p) { return p.badge !== 'no'; });
    var full = eligible.filter(function (p) { return p.shortfall === 0; });
    var pool = full.length ? full : eligible;
    pool.sort(function (a, b) {
      if (a.effRate !== b.effRate) return a.effRate - b.effRate;
      return a.monthly - b.monthly;
    });
    var rec = pool.length ? pool[0] : null;
    if (rec) rec.recommended = true;

    /* 최저금리 표시 — 자격 충족 상품 중 적용금리 최저 */
    if (eligible.length) {
      var minRate = Math.min.apply(null, eligible.map(function (p) { return p.effRate; }));
      eligible.forEach(function (p) { if (p.effRate === minRate) p.lowestRate = true; });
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
    annuityFactors: annuityFactors,
    graduatedParams: graduatedParams,
    simulate: simulate,
    simulateStages: simulateStages,
    presentValue: presentValue,
    applyPreference: applyPreference,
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
