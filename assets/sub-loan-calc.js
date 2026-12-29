/* 셈판 — 후순위 · 생활안정자금 대출 한도 계산 엔진 (순수 계산 모듈)
 *
 * · 기준일 2026.12.29
 * · 근거: 금융위원회 2025.6.27 「수도권 중심의 가계부채 관리 강화 방안」,
 *   국토교통부·금융위원회 등 2025.10.15 「주택시장 안정화 대책」,
 *   은행업감독규정 [별표 6] 주택 관련 담보대출 등에 대한 리스크관리기준,
 *   주택임대차보호법 시행령 제10조(소액임차보증금 방공제),
 *   국토교통부공고 제2026-882호·제2026-883호(2026.7.1 경기 3곳 추가 지정),
 *   금융위원회 2026.8.13 「부동산 시장 안정을 위한 금융 종합대책」.
 *
 * · 브라우저에서는 window.SLC, Node 단위 테스트에서는 require() 로 씁니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SLC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var AS_OF = '2026-12-29';
  var CAP_METRO = 100000000;          // 수도권·규제지역 1주택 생활안정자금 최대 1억원
  var LTV_REG_DEFAULT = 0.40;         // 규제지역 10·15 대책 강화 기준
  var LTV_REG_RULE = 0.50;            // 은행업감독규정 별표6 원문(규제지역 50%)
  var LTV_NONREG = 0.70;              // 비규제지역 70%
  var DSR_BANK = 0.40;                // 은행권 DSR 40%
  var DSR_NONBANK = 0.50;             // 2금융권 DSR 50% (2026.8.13 금융 종합대책)
  var STRESS_METRO = 3.0;             // 수도권·규제지역 스트레스 금리 +3.0%p
  var STRESS_LOCAL = 0.75;            // 지방 +0.75%p
  var MAX_YEARS_METRO = 30;           // 수도권·규제지역 주담대 만기 30년 제한

  /* 담보주택 지역 구분
   * metro     : 수도권(서울·인천·경기) — 1억원 상한, 2주택 이상 취급 금지, 스트레스 +3.0%p
   * regulated : 규제지역(투기과열지구·조정대상지역) — LTV 40%/50%, 스트레스 +3.0%p
   * bangs     : 주택임대차보호법 시행령 제10조 소액임차보증금(방공제)
   */
  var REGIONS = {
    seoul: {
      label: '서울특별시 (25개 자치구 전역)', short: '서울특별시',
      metro: true, regulated: true, bangs: 55000000,
      note: '서울 25개 자치구 전역이 조정대상지역·투기과열지구입니다.'
    },
    gyeonggiReg: {
      label: '경기 규제지역 15곳 (광명·과천·성남 등)',
      short: '경기 규제지역 15곳', metro: true, regulated: true, bangs: 48000000,
      note: '경기 15곳 — 과천 · 광명 · 성남(분당·수정·중원) · 수원(영통·장안·팔달) · 안양(동안) · 용인(수지·기흥) · 의왕 · 하남 · 화성(동탄) · 구리. 시·구 일부만 지정된 곳은 행정구역(동·구)을 확인하세요.'
    },
    incheon: {
      label: '인천광역시 (강화·옹진 제외)', short: '인천광역시',
      metro: true, regulated: false, bangs: 48000000,
      note: '수도권 비규제 — LTV 70%지만 1억원 상한·2주택 이상 금지는 적용됩니다.'
    },
    gyeonggi4800: {
      label: '경기 비규제 (방공제 4,800만)',
      short: '경기 비규제 (방공제 4,800만)', metro: true, regulated: false, bangs: 48000000,
      note: '과밀억제권역·용인·화성·김포 — 수도권 비규제, LTV 70%, 1억원 상한·2주택 이상 금지·스트레스 +3.0%p 적용.'
    },
    gyeonggi2800: {
      label: '경기 비규제 (방공제 2,800만)',
      short: '경기 비규제 (방공제 2,800만)', metro: true, regulated: false, bangs: 28000000,
      note: '안산·광주·파주·이천·평택 — 수도권 비규제, LTV 70%, 1억원 상한·2주택 이상 금지·스트레스 +3.0%p 적용.'
    },
    gyeonggi2500: {
      label: '경기 비규제 (방공제 2,500만)',
      short: '경기 비규제 (방공제 2,500만)', metro: true, regulated: false, bangs: 25000000,
      note: '그 밖의 경기 시·군 — 수도권 비규제, LTV 70%, 1억원 상한·2주택 이상 금지·스트레스 +3.0%p 적용.'
    },
    sejong: {
      label: '세종특별자치시 (방공제 4,800만)', short: '세종특별자치시',
      metro: false, regulated: false, bangs: 48000000,
      note: '비수도권 비규제 — LTV 70%, 1억원 상한 미적용, 스트레스 +0.75%p.'
    },
    metro2800: {
      label: '부산·대구·광주·대전·울산 (군 제외)',
      short: '광역시 (방공제 2,800만)', metro: false, regulated: false, bangs: 28000000,
      note: '부산·대구·광주·대전·울산(군 지역 제외) — 비수도권 비규제, LTV 70%, 1억원 상한 미적용, 스트레스 +0.75%p.'
    },
    local2500: {
      label: '그 밖의 지방 (군 지역·제주 등)', short: '그 밖의 지방',
      metro: false, regulated: false, bangs: 25000000,
      note: '군 지역·제주 등 — 비수도권 비규제, LTV 70%, 1억원 상한 미적용, 스트레스 +0.75%p.'
    }
  };

  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function nonNeg(n) {
    n = Number(n);
    return isFinite(n) && n > 0 ? n : 0;
  }

  /* 만원 단위 반올림(음수 포함) */
  function roundMan(n) {
    n = Number(n) || 0;
    return (n < 0 ? -1 : 1) * Math.round(Math.abs(n) / 10000) * 10000;
  }

  /* 만원 단위 내림(한도는 넘지 않게) */
  function floorMan(n) {
    n = Number(n) || 0;
    if (!isFinite(n) || n <= 0) return 0;
    /* 부동소수점 곱셈 오차(예: 14억 × 0.7 = 979,999,999.999…)가 만원 내림에서 1만원을 깎지 않도록 먼저 원 단위로 반올림합니다. */
    return Math.floor(Math.round(n) / 10000) * 10000;
  }

  /* 원리금균등 월 납입액 */
  function monthlyPayment(P, annualRate, months) {
    P = nonNeg(P);
    months = Math.max(1, Math.round(Number(months) || 0));
    if (P <= 0) return 0;
    var i = nonNeg(annualRate) / 100 / 12;
    if (i <= 0) return P / months;
    return P * i / (1 - Math.pow(1 + i, -months));
  }

  /* 월 납입액 한도로 빌릴 수 있는 원금 (원리금균등 기준) */
  function presentValue(payment, annualRate, months) {
    payment = nonNeg(payment);
    months = Math.max(1, Math.round(Number(months) || 0));
    if (payment <= 0) return 0;
    var i = nonNeg(annualRate) / 100 / 12;
    if (i <= 0) return payment * months;
    return payment * (1 - Math.pow(1 + i, -months)) / i;
  }

  function normalize(raw) {
    raw = raw || {};
    var regionKey = REGIONS[raw.region] ? raw.region : 'seoul';
    var region = REGIONS[regionKey];
    var houses = (raw.houses === '2' || raw.houses === 2 || Number(raw.houses) >= 2) ? 2 : 1;
    var years = Math.max(1, Math.round(Number(raw.years) || 20));
    var metroOrReg = region.metro || region.regulated;
    var yearsCap = metroOrReg ? MAX_YEARS_METRO : 50;
    return {
      regionKey: regionKey,
      region: region,
      metroOrReg: metroOrReg,
      houses: houses,
      price: roundMan(nonNeg(raw.price)),
      senior: roundMan(nonNeg(raw.senior)),
      deposit: roundMan(nonNeg(raw.deposit)),
      bangsApply: !!raw.bangsApply,
      income: roundMan(nonNeg(raw.income)),
      existingRepay: roundMan(nonNeg(raw.existingRepay)),
      rate: Math.max(0, Math.min(20, Number(raw.rate) || 0)),
      years: years,
      yearsCap: yearsCap,
      yearsApplied: Math.min(years, yearsCap),
      yearsClamped: years > yearsCap,
      finance: raw.finance === 'nonbank' ? 'nonbank' : 'bank',
      ltvModeReg: raw.ltvMode === '50' ? 0.50 : 0.40
    };
  }

  function compute(raw) {
    var c = normalize(raw);
    var region = c.region;

    /* 임차보증금 공제: 방공제 자동 적용 시 입력 보증금과 법정 소액임차보증금 중 큰 금액 */
    var deduction = c.bangsApply ? Math.max(c.deposit, region.bangs) : c.deposit;
    var bangsUsed = c.bangsApply && region.bangs >= c.deposit;

    var capApplied = c.metroOrReg;                  // 수도권·규제지역 1억원 상한
    var cap = capApplied ? CAP_METRO : Infinity;
    var banned = c.houses >= 2 && capApplied;       // 수도권·규제지역 내 2주택 이상 취급 금지

    var dsrRatio = c.finance === 'nonbank' ? DSR_NONBANK : DSR_BANK;
    var stress = c.metroOrReg ? STRESS_METRO : STRESS_LOCAL;
    var stressRate = r2(c.rate + stress);
    var months = c.yearsApplied * 12;

    function evalLtv(ltv) {
      var ltvLimit = floorMan(c.price * ltv);
      var room = roundMan(ltvLimit - c.senior - deduction);
      var usable = Math.max(0, room);
      var afterCap = capApplied ? Math.min(usable, CAP_METRO) : usable;
      var thresholdMet = !banned && afterCap > 0 && (c.senior + afterCap > CAP_METRO || c.existingRepay > 0);
      var dsrLimit = null;
      if (thresholdMet && c.income > 0) {
        var annualAllowed = Math.max(0, c.income * dsrRatio - c.existingRepay);
        dsrLimit = floorMan(presentValue(annualAllowed / 12, stressRate, months));
      }
      var finalAmount = banned ? 0 : afterCap;
      var dsrBinding = false;
      if (!banned && dsrLimit != null && dsrLimit < finalAmount) {
        finalAmount = dsrLimit;
        dsrBinding = true;
      }
      var monthlyAtRate = monthlyPayment(finalAmount, c.rate, months);
      var annualRepay = monthlyAtRate * 12 + (finalAmount > 0 ? c.existingRepay : 0);
      var dsrPct = c.income > 0 && finalAmount > 0 ? (monthlyAtRate * 12 + c.existingRepay) / c.income * 100 : null;
      return {
        ltv: ltv,
        ltvLimit: ltvLimit,
        room: room,
        usable: usable,
        afterCap: afterCap,
        capApplied: capApplied,
        dsrApplicable: thresholdMet,
        dsrLimit: dsrLimit,
        dsrBinding: dsrBinding,
        finalAmount: finalAmount,
        monthlyPayment: monthlyAtRate,
        annualRepay: annualRepay,
        dsrPct: dsrPct
      };
    }

    var ltv40 = evalLtv(LTV_REG_DEFAULT);
    var ltv50 = evalLtv(LTV_REG_RULE);
    var ltv70 = evalLtv(LTV_NONREG);
    var selected = region.regulated ? (c.ltvModeReg === 0.50 ? ltv50 : ltv40) : ltv70;

    return {
      asOf: AS_OF,
      input: c,
      region: region,
      regionKey: c.regionKey,
      metroOrReg: c.metroOrReg,
      houses: c.houses,
      banned: banned,
      capApplied: capApplied,
      cap: cap,
      ltvModeReg: c.ltvModeReg,
      deduction: deduction,
      bangsApply: c.bangsApply,
      bangsUsed: bangsUsed,
      bangsAmount: region.bangs,
      senior: c.senior,
      deposit: c.deposit,
      price: c.price,
      income: c.income,
      existingRepay: c.existingRepay,
      rate: c.rate,
      years: c.years,
      yearsCap: c.yearsCap,
      yearsApplied: c.yearsApplied,
      yearsClamped: c.yearsClamped,
      finance: c.finance,
      dsrRatio: dsrRatio,
      dsrPercent: Math.round(dsrRatio * 100),
      stress: stress,
      stressRate: stressRate,
      selected: selected,
      ltv40: ltv40,
      ltv50: ltv50,
      ltv70: ltv70
    };
  }

  return {
    AS_OF: AS_OF,
    CAP_METRO: CAP_METRO,
    REGIONS: REGIONS,
    normalize: normalize,
    compute: compute,
    monthlyPayment: monthlyPayment,
    presentValue: presentValue,
    roundMan: roundMan,
    floorMan: floorMan
  };
});
