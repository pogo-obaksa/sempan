(function () {
  'use strict';

  var C = window.LIFECALC;
  var nf = new Intl.NumberFormat('ko-KR');

  /* ---------- GA4 이벤트 ----------
   * 태그가 없거나(로컬·차단 환경) 전송이 꺼져 있어도 절대 에러가 나지 않도록 가드합니다.
   * 페이지뷰는 gtag config가 자동 전송하고, 아래 상호작용만 따로 기록합니다.
   */
  function track(name, params) {
    try {
      if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
    } catch (e) { /* 통계 전송 실패가 계산 기능에 영향을 주지 않게 합니다. */ }
  }
  var slugMatch = /([^/]+)\.html$/.exec(window.location.pathname || '');
  var pageSlug = slugMatch ? slugMatch[1] : 'home';

  function toNumber(value) {
    var digits = String(value == null ? '' : value).replace(/[^0-9.-]/g, '');
    var n = parseFloat(digits);
    return isFinite(n) ? n : 0;
  }

  function comma(n) {
    return nf.format(Math.round(n || 0));
  }

  function won(n) {
    return comma(n) + '원';
  }

  /* 238,000,000 → "2억 3,800만원" */
  function korean(n) {
    n = Math.round(n || 0);
    if (n === 0) return '0원';
    var neg = n < 0;
    n = Math.abs(n);
    var eok = Math.floor(n / 100000000);
    var man = Math.floor((n % 100000000) / 10000);
    var rest = n % 10000;
    var out = [];
    if (eok) out.push(eok + '억');
    if (man) out.push(nf.format(man) + '만');
    if (rest) out.push(nf.format(rest));
    return (neg ? '−' : '') + out.join('\u00A0') + '원';
  }

  function pct(n, digits) {
    var d = typeof digits === 'number' ? digits : 2;
    var v = (n || 0).toFixed(d);
    return v.replace(/\.?0+$/, '') + '%';
  }

  /* 통화 입력: 숫자만 남기고 천 단위 구분 */
  function bindMoney(input, onChange) {
    if (!input) return;
    input.addEventListener('input', function () {
      var caretEnd = input.selectionStart === input.value.length;
      var raw = toNumber(input.value);
      input.value = input.value.trim() === '' ? '' : comma(raw);
      if (caretEnd) {
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
      }
      if (onChange) onChange(raw);
    });
    input.addEventListener('focus', function () {
      if (input.value === '0') input.select();
    });
  }

  function copyText(text, button) {
    var done = function (ok) {
      if (!button) return;
      var original = button.getAttribute('data-label') || button.textContent;
      button.setAttribute('data-label', original);
      button.textContent = ok ? '복사됨' : '복사 실패';
      window.setTimeout(function () { button.textContent = original; }, 1600);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    done(ok);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  window.SEM = {
    toNumber: toNumber,
    comma: comma,
    won: won,
    korean: korean,
    pct: pct,
    bindMoney: bindMoney,
    copyText: copyText,
    esc: esc,
    constants: C
  };

  /* 기준일 표기 */
  document.querySelectorAll('[data-asof]').forEach(function (el) {
    el.textContent = C.meta.asOfLabel;
  });

  /* 홈 계산기 필터 & 검색 */
  var filters = document.querySelectorAll('.filter[data-filter]');
  var rows = document.querySelectorAll('.calc-row[data-cat]');
  var searchInput = document.getElementById('calc-search');
  var calcEmpty = document.getElementById('calc-empty');
  var currentFilter = 'all';
  if (filters.length && rows.length) {
    /* 카테고리 별칭 — ?cat=realestate / family 로 들어와도 같은 필터를 켭니다. */
    var CAT_ALIAS = { all: 'all', realestate: 'realty', realty: 'realty', tax: 'tax', family: 'care', care: 'care', work: 'work' };
    var applyFilter = function (key, btn) {
      currentFilter = key || 'all';
      filters.forEach(function (b) { b.setAttribute('aria-selected', String(b === btn)); });
      var q = searchInput ? searchInput.value.trim().toLowerCase() : '';
      var visible = 0;
      rows.forEach(function (row) {
        var catMatch = currentFilter === 'all' || row.getAttribute('data-cat') === currentFilter;
        var textMatch = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        var show = catMatch && textMatch;
        row.hidden = !show;
        if (show) visible++;
      });
      if (calcEmpty) calcEmpty.hidden = visible > 0;
      var live = document.getElementById('filter-status');
      if (live && btn) {
        live.textContent = btn.textContent.replace(/\s+/g, ' ').trim() + ' ' + visible + '종 표시';
      }
    };
    filters.forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyFilter(btn.getAttribute('data-filter'), btn);
        track('filter_click', { page: pageSlug, filter: btn.getAttribute('data-filter') });
      });
    });
    /* (내비게이션 링크 처리는 아래 applyCatFromUrl·클릭 핸들러에서 합니다.) */
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var activeBtn = document.querySelector('.filter[aria-selected="true"]') || filters[0];
        applyFilter(currentFilter, activeBtn);
      });
    }

    /* 상단 내비게이션의 카테고리 링크(?cat=tax#calcs 또는 예전 #f-tax)로 들어오면
       해당 필터를 켜고 계산기 목록(#calcs)으로 이동합니다. */
    var scrollToCalcs = function () {
      var el = document.getElementById('calcs');
      if (!el) return;
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      catch (e) { el.scrollIntoView(); }
    };
    var catFromUrl = function () {
      var q = '';
      try { q = new URLSearchParams(window.location.search).get('cat') || ''; } catch (e) { q = ''; }
      if (q) return CAT_ALIAS[q.toLowerCase()] || '';
      var m = /^#f-([a-z]+)$/.exec(window.location.hash || '');
      return m ? (CAT_ALIAS[m[1]] || '') : '';
    };
    var applyCatFromUrl = function (scroll) {
      var key = catFromUrl();
      if (!key) return false;
      var target = document.querySelector('.filter[data-filter="' + key + '"]');
      if (!target) return false;
      applyFilter(key, target);
      if (scroll) scrollToCalcs();
      return true;
    };
    applyCatFromUrl(true);
    window.addEventListener('hashchange', function () { applyCatFromUrl(true); });
    window.addEventListener('popstate', function () { applyCatFromUrl(false); });

    /* 홈에서 상단 내비게이션(계산기 전체·카테고리)을 누르면 새로고침 없이 필터를 켜고 목록으로 스크롤합니다. */
    document.querySelectorAll('a.header-nav .nav-link[href*="cat="], a.crumbs a[href*="cat="]').forEach(function (link) {
      link.addEventListener('click', function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button > 0) return;
        var m = /[?&]cat=([a-z]+)/.exec(link.getAttribute('href') || '');
        if (!m) return;
        var key = CAT_ALIAS[m[1]] || 'all';
        var target = document.querySelector('.filter[data-filter="' + key + '"]');
        if (!target) return;
        ev.preventDefault();
        applyFilter(key, target);
        track('filter_click', { page: pageSlug, filter: key });
        try { history.pushState(null, '', '?cat=' + key + '#calcs'); } catch (e) {}
        scrollToCalcs();
      });
    });
  }

  /* 모바일 2026 기준 요약표 접기/펼치기 */
  var factsheetMore = document.getElementById('factsheet-more');
  if (factsheetMore) {
    var factsheet = factsheetMore.closest('.factsheet');
    factsheetMore.addEventListener('click', function () {
      var expanded = factsheet.classList.toggle('is-expanded');
      factsheetMore.setAttribute('aria-expanded', String(expanded));
      factsheetMore.textContent = expanded ? '기준표 접기 ▴' : '나머지 기준 4개 더 보기 ▾';
    });
  }

  /* 모바일 하단 고정 요약 바 — 클릭하면 결과 명세서로 이동 */
  var mbar = document.getElementById('mbar');
  if (mbar && !document.getElementById('total-amount')) {
    mbar.remove();
    mbar = null;
  }
  if (mbar) {
    document.body.classList.add('has-mbar');
    var go = mbar.querySelector('.mbar-go');
    var target = mbar.getAttribute('data-target') || '.total';
    if (go) {
      go.addEventListener('click', function () {
        track('mbar_click', { page: pageSlug });
        var el = document.querySelector(target);
        if (!el) return;
        try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        catch (e) { el.scrollIntoView(); }
      });
    }
  }

  /* 복사 버튼 */
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var src = document.getElementById(btn.getAttribute('data-copy'));
      if (!src) return;
      track('copy_result', { page: pageSlug });
      copyText(src.textContent.replace(/\s+\n/g, '\n').trim(), btn);
    });
  });

  /* ---------- 입력값 자동 이어받기 ----------
   * 입력란에 data-carry="deposit" 처럼 공통 필드명을 달아 두면
   * 연관 계산기 카드로 이동할 때 그 값을 ?deposit=300000000 형태로 넘기고,
   * 대상 페이지는 같은 data-carry 필드에 값을 채운 뒤 즉시 다시 계산합니다.
   */
  var CARRY_KIND = {
    deposit: 'money', deposit2: 'money', jeonse: 'money', monthly: 'money', rent: 'money',
    price: 'money', loan: 'money', salary: 'money', salary2: 'money', wage: 'money',
    income: 'money', asset: 'money', bonus: 'money', principal: 'money', hourly: 'money',
    rate: 'num', hours: 'num', hours2: 'num', years: 'num', grace: 'num',
    dependents: 'num', kids: 'num', days: 'num', order: 'num', region: 'text', loanType: 'text'
  };
  var CARRY_ORDER = ['deposit', 'deposit2', 'jeonse', 'price', 'monthly', 'rent', 'loan', 'principal',
    'salary', 'salary2', 'wage', 'hourly', 'income', 'asset', 'bonus', 'rate', 'hours', 'hours2', 'years',
    'grace', 'dependents', 'kids', 'days', 'order', 'region', 'loanType'];

  function carryFields() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-carry]'));
  }

  function carrySnapshot() {
    var seen = {};
    var out = [];
    carryFields().forEach(function (el) {
      var key = el.getAttribute('data-carry');
      if (!key || seen[key] || CARRY_KIND[key] == null) return;
      var value = '';
      if (el.type === 'checkbox') {
        if (!el.checked) return;
        value = '1';
      } else {
        value = String(el.value == null ? '' : el.value).trim();
        if (!value || value === '0' || toNumber(value) === 0 && CARRY_KIND[key] !== 'text') return;
        if (CARRY_KIND[key] === 'money' || CARRY_KIND[key] === 'num') value = String(toNumber(value));
      }
      seen[key] = true;
      out.push([key, value]);
    });
    return out;
  }

  function refreshCarryLinks() {
    var pairs = carrySnapshot();
    var qs = pairs.map(function (p) {
      return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]);
    }).join('&');
    document.querySelectorAll('a.related-card').forEach(function (a) {
      var href = a.getAttribute('data-href') || a.getAttribute('href') || '';
      if (!href) return;
      a.setAttribute('data-href', href);
      var base = href.split('#')[0];
      a.setAttribute('href', qs ? base + (base.indexOf('?') >= 0 ? '&' : '?') + qs : href);
    });
  }

  function applyCarryFromQuery() {
    var query = window.location.search || '';
    if (query.length < 2) return;
    var params = {};
    query.replace(/^\?/, '').split('&').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      var k = decodeURIComponent(i < 0 ? part : part.slice(0, i));
      var v = i < 0 ? '' : decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
      if (k) params[k] = v;
    });
    var applied = [];
    carryFields().forEach(function (el) {
      var key = el.getAttribute('data-carry');
      if (!key || !Object.prototype.hasOwnProperty.call(params, key)) return;
      var raw = params[key];
      if (el.type === 'checkbox') {
        el.checked = raw === '1' || raw === 'true';
      } else if (el.tagName === 'SELECT') {
        var match = Array.prototype.some.call(el.options, function (o) { return o.value === raw; });
        if (!match) return;
        el.value = raw;
      } else if (CARRY_KIND[key] === 'money') {
        var amount = toNumber(raw);
        if (!String(raw).trim() || amount <= 0) return;
        el.value = comma(amount);
      } else if (CARRY_KIND[key] === 'num') {
        var digits = String(raw).replace(/[^0-9.]/g, '');
        if (!digits || !isFinite(parseFloat(digits))) return;
        el.value = digits;
      } else {
        el.value = String(raw).slice(0, 40);
      }
      applied.push(key);
    });
    if (!applied.length) return;
    window.SEM.carried = applied;
    var panel = document.querySelector('.panel');
    if (!panel) return;
    var note = document.createElement('p');
    note.className = 'carry-note';
    note.setAttribute('role', 'status');
    note.innerHTML = '<span class="carry-tag">이어받음</span> 앞 계산의 ' + applied.length +
      '개 입력값을 그대로 채웠습니다. <a href="' + window.location.pathname + '">초기값으로</a>';
    var head = panel.querySelector('.panel-head');
    if (head && head.nextSibling) panel.insertBefore(note, head.nextSibling);
    else panel.insertBefore(note, panel.firstChild);
  }

  applyCarryFromQuery();
  if (document.querySelector('a.related-card') && carryFields().length) {
    refreshCarryLinks();
    document.addEventListener('input', refreshCarryLinks, true);
    document.addEventListener('change', refreshCarryLinks, true);
  }

  /* 원클릭 예시 프리셋 — 버튼 하나로 입력값을 채우고 다시 계산합니다. */
  var presetBtns = Array.prototype.slice.call(document.querySelectorAll('[data-preset]'));
  var fire = function (el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  };
  presetBtns.forEach(function (btn) {
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', function () {
      var map;
      try { map = JSON.parse(btn.getAttribute('data-preset') || '{}'); } catch (e) { return; }

      var tab = btn.getAttribute('data-preset-tab');
      if (tab) {
        var tabEl = document.querySelector(tab);
        if (tabEl) tabEl.click();
      }

      var clicks = btn.getAttribute('data-preset-click');
      if (clicks) {
        clicks.split('|').forEach(function (sel) {
          var el = document.querySelector(sel.trim());
          if (el) el.click();
        });
      }

      Object.keys(map).forEach(function (sel) {
        var el = document.querySelector(sel);
        if (!el) return;
        if (el.type === 'checkbox') {
          el.checked = !!map[sel];
          fire(el, 'change');
        } else if (el.tagName === 'SELECT') {
          el.value = String(map[sel]);
          fire(el, 'change');
        } else {
          var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, String(map[sel]));
          fire(el, 'input');
          fire(el, 'change');
        }
      });

      presetBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      track('preset_click', {
        page: pageSlug,
        preset: String(btn.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)
      });
    });
  });

  /* 연관 계산기 카드 이동 */
  document.querySelectorAll('a.related-card').forEach(function (a) {
    a.addEventListener('click', function () {
      var base = String(a.getAttribute('data-href') || a.getAttribute('href') || '').split('?')[0].split('#')[0];
      var to = base.replace(/^.*\//, '').replace(/\.html$/, '') || base;
      track('related_click', { from: pageSlug, to: to });
    });
  });

  /* 계산 실행 — 입력이 멈춘 뒤 한 번만 기록합니다(프리셋 클릭도 포함). */
  var calcPanel = document.querySelector('.panel');
  if (calcPanel && document.getElementById('total-amount')) {
    var runTimer = null;
    var runCount = 0;
    var scheduleRun = function () {
      runCount += 1;
      window.clearTimeout(runTimer);
      runTimer = window.setTimeout(function () {
        track('calc_run', { page: pageSlug, changes: runCount });
        runCount = 0;
      }, 800);
    };
    calcPanel.addEventListener('input', scheduleRun, true);
    calcPanel.addEventListener('change', scheduleRun, true);
  }

  /* ---------- 네이티브 <select> → 터치 1회 선택 칩 UI ----------
   * 안드로이드·iOS 시스템 피커(이전/다음/완료)를 띄우지 않도록 모든 <select>를
   * 버튼형 칩(radiogroup) 또는 인페이지 선택 패널(선택 즉시 자동 닫힘)로 바꿉니다.
   * 기존 <select>는 DOM에 그대로 두고(시각적으로만 숨김) 칩을 누르면 selectedIndex를
   * 바꾸고 change 이벤트를 보내므로 기존 계산 로직·프리셋·이어받기가 그대로 동작합니다.
   */
  (function enhanceNativeSelects() {
    var selects = Array.prototype.slice.call(document.querySelectorAll('select'));
    if (!selects.length) return;
    var uid = 0;

    function nextId(prefix) {
      uid += 1;
      return prefix + '-' + uid;
    }

    function optionTexts(sel) {
      return Array.prototype.map.call(sel.options, function (o) {
        return String(o.textContent || o.label || o.value || '').replace(/\s+/g, ' ').trim();
      });
    }

    function isMobile() {
      return !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches);
    }

    selects.forEach(function (sel) {
      if (sel.getAttribute('data-chip-enhanced')) return;
      sel.setAttribute('data-chip-enhanced', '1');

      /* <label>텍스트 <select></select></label> 구조(우대금리 항목)는
       * 라벨 클릭이 네이티브 피커를 여는 일이 없도록 div 구조로 바꿉니다. */
      var host = null;
      var labelEl = null;
      if (sel.parentElement && sel.parentElement.tagName === 'LABEL') {
        var lab = sel.parentElement;
        var text = '';
        Array.prototype.forEach.call(lab.childNodes, function (n) {
          if (n === sel) return;
          text += n.textContent || '';
        });
        host = document.createElement('div');
        host.className = 'pref-field';
        labelEl = document.createElement('span');
        labelEl.className = 'pref-field-label';
        labelEl.id = nextId('chip-lbl');
        labelEl.textContent = text.replace(/\s+/g, ' ').trim();
        host.appendChild(labelEl);
        lab.parentNode.insertBefore(host, lab);
        lab.parentNode.removeChild(lab);
      } else if (sel.id) {
        labelEl = document.querySelector('label[for="' + sel.id + '"]');
        if (labelEl) {
          if (!labelEl.id) labelEl.id = nextId('chip-lbl');
          /* 라벨을 눌러도 숨긴 select가 활성화(시스템 피커)되지 않게 합니다. */
          labelEl.addEventListener('click', function (e) {
            if (e.target && e.target.closest && e.target.closest('select, input, button, a')) return;
            e.preventDefault();
          });
        }
      }
      var labelId = labelEl && labelEl.id ? labelEl.id : '';

      /* 래퍼 구성: 숨긴 select + 칩 UI */
      var wrapper = document.createElement('div');
      wrapper.className = 'chip-select';
      if (sel.id) wrapper.setAttribute('data-for', sel.id);
      if (host) {
        host.appendChild(wrapper);
        wrapper.appendChild(sel);
      } else {
        sel.parentNode.insertBefore(wrapper, sel);
        wrapper.appendChild(sel);
      }
      sel.classList.add('chip-native');
      sel.setAttribute('tabindex', '-1');
      sel.setAttribute('aria-hidden', 'true');

      var mode = 'chips';
      var buttons = [];
      var labels = [];
      var trigger = null;
      var triggerLabel = null;
      var panelEl = null;
      var uiNodes = [];

      function closePanel() {
        if (!panelEl) return;
        wrapper.classList.remove('is-open');
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
        panelEl.hidden = true;
      }

      function closeOthers() {
        Array.prototype.forEach.call(document.querySelectorAll('.chip-select.is-open'), function (w) {
          if (w === wrapper) return;
          w.classList.remove('is-open');
          var t = w.querySelector('.chip-trigger');
          if (t) t.setAttribute('aria-expanded', 'false');
          var p = w.querySelector('.chip-panel');
          if (p) p.hidden = true;
        });
      }

      function sync() {
        var idx = sel.selectedIndex;
        var dis = !!sel.disabled;
        wrapper.classList.toggle('is-disabled', dis);
        if (mode === 'panel') {
          if (trigger) trigger.disabled = dis;
          if (triggerLabel) triggerLabel.textContent = idx >= 0 ? (labels[idx] || '') : '';
          if (dis) closePanel();
        }
        buttons.forEach(function (b, i) {
          b.setAttribute('aria-checked', String(i === idx));
          if (mode === 'chips') b.disabled = dis;
        });
      }

      function flowToNextField() {
        if (!isMobile()) return;
        if (wrapper.closest('.pref-block')) return;
        var field = wrapper.closest('.field');
        if (!field) return;
        window.requestAnimationFrame(function () {
          var next = field.nextElementSibling;
          while (next && ((!next.matches || !next.matches('.field, .field-row')) || next.hidden)) {
            next = next.nextElementSibling;
          }
          if (!next) return;
          var r = next.getBoundingClientRect();
          var limit = window.innerHeight - (document.body.classList.contains('has-mbar') ? 84 : 12);
          if (r.bottom > limit || r.top < 60) {
            try { next.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
            catch (e) { next.scrollIntoView(); }
          }
        });
      }

      function pick(i, fromPanel, keyClick) {
        if (sel.disabled) return;
        var changed = sel.selectedIndex !== i;
        sel.selectedIndex = i;
        sync();
        if (changed) {
          try { sel.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
        }
        if (mode === 'panel') {
          closePanel();
          if (keyClick && trigger) trigger.focus();
        }
        flowToNextField();
      }

      function wireKeys(container) {
        container.addEventListener('keydown', function (e) {
          var k = e.key;
          if (k !== 'ArrowRight' && k !== 'ArrowDown' && k !== 'ArrowLeft' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return;
          var list = buttons.filter(function (b) { return !b.disabled; });
          if (!list.length) return;
          var cur = list.indexOf(document.activeElement);
          var next = cur;
          if (k === 'Home') next = 0;
          else if (k === 'End') next = list.length - 1;
          else if (k === 'ArrowRight' || k === 'ArrowDown') next = (cur + 1) % list.length;
          else next = (cur - 1 + list.length) % list.length;
          e.preventDefault();
          var target = list[next];
          target.focus();
          target.click();
        });
      }

      function openPanel(keyOpen) {
        if (sel.disabled) return;
        closeOthers();
        wrapper.classList.add('is-open');
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
        panelEl.hidden = false;
        if (keyOpen) {
          var active = buttons[sel.selectedIndex] || buttons.filter(function (b) { return !b.disabled; })[0];
          if (active) active.focus();
        }
        window.requestAnimationFrame(function () {
          var r = panelEl.getBoundingClientRect();
          var limit = window.innerHeight - (document.body.classList.contains('has-mbar') ? 84 : 16);
          if (r.bottom > limit) {
            try { panelEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
            catch (e) {}
          }
        });
      }

      function makeOption(text, i, fromPanel) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip-opt';
        b.setAttribute('role', 'radio');
        b.setAttribute('data-index', String(i));
        b.textContent = text;
        b.addEventListener('click', function (ev) {
          pick(i, fromPanel, ev.detail === 0);
        });
        return b;
      }

      function build() {
        labels = optionTexts(sel);
        var n = labels.length;
        var maxLen = 0;
        labels.forEach(function (t) { if (t.length > maxLen) maxLen = t.length; });
        var inPref = !!(wrapper.closest && wrapper.closest('.pref-row'));
        mode = (n > 0 && (inPref || (n >= 7 && maxLen > 9))) ? 'panel' : 'chips';
        wrapper.classList.toggle('is-panel', mode === 'panel');
        wrapper.classList.remove('is-open');

        uiNodes.forEach(function (node) { if (node.parentNode) node.parentNode.removeChild(node); });
        uiNodes = [];
        buttons = [];
        trigger = null;
        triggerLabel = null;
        panelEl = null;

        if (mode === 'chips') {
          var group = document.createElement('div');
          group.className = 'chip-group' + (maxLen > 14 ? ' is-stack' : '');
          group.setAttribute('role', 'radiogroup');
          if (labelId) group.setAttribute('aria-labelledby', labelId);
          labels.forEach(function (t, i) {
            var b = makeOption(t, i, false);
            group.appendChild(b);
            buttons.push(b);
          });
          wireKeys(group);
          wrapper.appendChild(group);
          uiNodes.push(group);
        } else {
          trigger = document.createElement('button');
          trigger.type = 'button';
          trigger.className = 'chip-trigger';
          trigger.setAttribute('aria-haspopup', 'true');
          trigger.setAttribute('aria-expanded', 'false');
          if (labelId) trigger.setAttribute('aria-labelledby', labelId + ' ' + trigger.id);
          triggerLabel = document.createElement('span');
          triggerLabel.className = 'chip-trigger-label';
          var caret = document.createElement('span');
          caret.className = 'chip-caret';
          caret.setAttribute('aria-hidden', 'true');
          caret.textContent = '▾';
          trigger.appendChild(triggerLabel);
          trigger.appendChild(caret);

          panelEl = document.createElement('div');
          panelEl.className = 'chip-panel';
          panelEl.id = nextId('chip-panel');
          panelEl.hidden = true;
          panelEl.setAttribute('role', 'radiogroup');
          if (labelId) panelEl.setAttribute('aria-labelledby', labelId);
          trigger.setAttribute('aria-controls', panelEl.id);
          trigger.addEventListener('click', function (ev) {
            if (wrapper.classList.contains('is-open')) closePanel();
            else openPanel(ev.detail === 0);
          });

          labels.forEach(function (t, i) {
            var b = makeOption(t, i, true);
            panelEl.appendChild(b);
            buttons.push(b);
          });
          wireKeys(panelEl);
          wrapper.appendChild(trigger);
          wrapper.appendChild(panelEl);
          uiNodes.push(trigger, panelEl);
        }
        sync();
      }

      /* 기존 코드가 select.value = ... 로 값을 바꿔도 칩 선택 표시를 맞춥니다. */
      try {
        var valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
        if (valueDesc && valueDesc.get && valueDesc.set) {
          Object.defineProperty(sel, 'value', {
            configurable: true,
            get: function () { return valueDesc.get.call(sel); },
            set: function (v) { valueDesc.set.call(sel, v); sync(); }
          });
        }
      } catch (e) { /* value 래핑이 안 되면 change 이벤트 동기화로 동작합니다. */ }

      sel.addEventListener('change', sync);
      if (window.MutationObserver) {
        new MutationObserver(function () { sync(); }).observe(sel, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
        new MutationObserver(function () { build(); }).observe(sel, { childList: true });
      }

      build();
    });

    /* 바깥을 누르거나 Esc를 누르면 열린 선택 패널을 닫습니다. */
    document.addEventListener('click', function (e) {
      Array.prototype.forEach.call(document.querySelectorAll('.chip-select.is-open'), function (w) {
        if (w.contains(e.target)) return;
        w.classList.remove('is-open');
        var t = w.querySelector('.chip-trigger');
        if (t) t.setAttribute('aria-expanded', 'false');
        var p = w.querySelector('.chip-panel');
        if (p) p.hidden = true;
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      Array.prototype.forEach.call(document.querySelectorAll('.chip-select.is-open'), function (w) {
        var t = w.querySelector('.chip-trigger');
        w.classList.remove('is-open');
        if (t) {
          t.setAttribute('aria-expanded', 'false');
          t.focus();
        }
        var p = w.querySelector('.chip-panel');
        if (p) p.hidden = true;
      });
    });
  })();

  /* ---------- 히어로 소개 접기 ----------
   * 모바일(<=760px)에서는 1~2줄 요약만 보이고 원문은 '자세히 보기'로 접힙니다.
   * 데스크톱에서는 원문 소개를 그대로 펼쳐 보여줍니다. */
  (function setupLedeMore() {
    var list = Array.prototype.slice.call(document.querySelectorAll('.lede-more'));
    if (!list.length) return;
    var mq = window.matchMedia ? window.matchMedia('(max-width: 760px)') : null;
    var apply = function () {
      var mobile = mq ? mq.matches : window.innerWidth <= 760;
      list.forEach(function (d) { d.open = !mobile; });
    };
    apply();
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', apply);
      else if (mq.addListener) mq.addListener(apply);
    } else {
      window.addEventListener('resize', apply);
    }
  })();

  /* ---------- 긴 표 모바일 가로 스크롤 힌트 ---------- */
  function markTableScrollHints() {
    Array.prototype.forEach.call(document.querySelectorAll('.table-wrap'), function (wrap) {
      var hint = wrap.previousElementSibling;
      if (!hint || !hint.classList || !hint.classList.contains('table-scroll-hint')) {
        hint = document.createElement('p');
        hint.className = 'table-scroll-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.textContent = '← 좌우로 밀어서 전체 항목 보기 →';
        wrap.parentNode.insertBefore(hint, wrap);
      }
      hint.hidden = !(wrap.scrollWidth > wrap.clientWidth + 4);
    });
  }
  markTableScrollHints();
  window.addEventListener('load', markTableScrollHints);
  window.setTimeout(markTableScrollHints, 500);
  window.setTimeout(markTableScrollHints, 1500);
  var hintTimer = null;
  var queueHints = function () {
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(markTableScrollHints, 250);
  };
  window.addEventListener('resize', queueHints);
  document.addEventListener('change', queueHints, true);
  document.addEventListener('input', queueHints, true);
})();
