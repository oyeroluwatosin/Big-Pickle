(() => {
  'use strict';

  const SALES_KEY = 'bigpickle.sales.v1';
  const SETTINGS_KEY = 'bigpickle.settings.v1';
  const RANGE_KEYS = ['7d', '30d', 'month', 'all'];
  const CURRENCIES = ['USD', 'EUR', 'GBP'];
  const DEFAULT_SETTINGS = { businessName: 'Big Pickle', currency: 'USD', range: '30d' };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const QTY_FMT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const DATE_FMT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const SHORT_FMT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const MONTH_FMT = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const TAPE_FMT = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  const state = {
    sales: [],
    settings: { ...DEFAULT_SETTINGS },
    pendingImport: []
  };

  const moneyFormatters = new Map();
  const symbolFormatters = new Map();

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function todayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function isoToUTC(iso) {
    const parts = iso.split('-').map(Number);
    return Date.UTC(parts[0], parts[1] - 1, parts[2]);
  }

  function isoAdd(iso, days) {
    const t = new Date(isoToUTC(iso) + days * 86400000);
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }

  function isoDiff(a, b) {
    return Math.round((isoToUTC(b) - isoToUTC(a)) / 86400000);
  }

  function makeISO(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  function formatDate(iso) {
    return DATE_FMT.format(new Date(isoToUTC(iso)));
  }

  function shortDate(iso) {
    return SHORT_FMT.format(new Date(isoToUTC(iso)));
  }

  function monthShort(iso) {
    return MONTH_FMT.format(new Date(isoToUTC(iso)));
  }

  function fmtQty(n) {
    return QTY_FMT.format(n);
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));
  }

  function getMoneyFormatter() {
    const code = state.settings.currency;
    if (!moneyFormatters.has(code)) {
      moneyFormatters.set(code, new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: code,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }));
    }
    return moneyFormatters.get(code);
  }

  function money(cents) {
    return getMoneyFormatter().format(Math.round(cents || 0) / 100);
  }

  function currencySymbol() {
    const code = state.settings.currency;
    if (!symbolFormatters.has(code)) {
      try {
        const parts = new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: code,
          currencyDisplay: 'narrowSymbol'
        }).formatToParts(0);
        const part = parts.find((item) => item.type === 'currency');
        symbolFormatters.set(code, part ? part.value : '$');
      } catch (err) {
        symbolFormatters.set(code, '$');
      }
    }
    return symbolFormatters.get(code);
  }

  function shortMoney(cents) {
    const value = Math.round(cents || 0) / 100;
    const sym = currencySymbol();
    if (value >= 1000000) return `${sym}${(value / 1000000).toFixed(1).replace(/\.0$/, '')}m`;
    if (value >= 1000) return `${sym}${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return `${sym}${Math.round(value)}`;
  }

  function parseMoney(raw) {
    if (raw === null || raw === undefined) return null;
    let value = String(raw).trim().replace(/[^\d.,-]/g, '');
    if (!value) return null;
    if (value.includes(',') && value.includes('.')) {
      value = value.lastIndexOf(',') > value.lastIndexOf('.')
        ? value.replace(/\./g, '').replace(',', '.')
        : value.replace(/,/g, '');
    } else if (value.includes(',')) {
      const parts = value.split(',');
      value = parts.length === 2 && parts[1].length <= 2 ? value.replace(',', '.') : value.replace(/,/g, '');
    }
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return null;
    return Math.round(number * 100);
  }

  function parseDateInput(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (match) return makeISO(Number(match[1]), Number(match[2]), Number(match[3]));
    match = text.match(/^(\d{1,2})([./])(\d{1,2})\2(\d{2,4})$/);
    if (match) {
      const first = Number(match[1]);
      const second = Number(match[3]);
      let year = Number(match[4]);
      if (year < 100) year += 2000;
      if (match[2] === '.') return makeISO(year, second, first);
      if (first > 12) return makeISO(year, second, first);
      return makeISO(year, first, second);
    }
    const parsed = Date.parse(text);
    if (!Number.isNaN(parsed)) {
      const date = new Date(parsed);
      return makeISO(date.getFullYear(), date.getMonth() + 1, date.getDate());
    }
    return null;
  }

  function loadSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      if (!stored || typeof stored !== 'object') return { ...DEFAULT_SETTINGS };
      return {
        businessName: typeof stored.businessName === 'string' && stored.businessName.trim()
          ? stored.businessName.trim().slice(0, 40)
          : DEFAULT_SETTINGS.businessName,
        currency: CURRENCIES.includes(stored.currency) ? stored.currency : DEFAULT_SETTINGS.currency,
        range: RANGE_KEYS.includes(stored.range) ? stored.range : DEFAULT_SETTINGS.range
      };
    } catch (err) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function loadSales() {
    try {
      const raw = localStorage.getItem(SALES_KEY);
      if (raw === null) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeSale).filter(Boolean);
    } catch (err) {
      return null;
    }
  }

  function normalizeSale(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const date = String(raw.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const product = String(raw.product || '').trim().slice(0, 120);
    const qty = Number(raw.qty);
    const priceCents = Math.round(Number(raw.priceCents));
    if (!product || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(priceCents) || priceCents <= 0) return null;
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      date,
      product,
      qty,
      priceCents,
      source: ['manual', 'csv', 'demo'].includes(raw.source) ? raw.source : 'manual',
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : 0
    };
  }

  function persistSales() {
    try {
      localStorage.setItem(SALES_KEY, JSON.stringify(state.sales));
    } catch (err) {
      toast('Could not save locally. Your browser may be blocking storage.', 'error');
    }
  }

  function persistSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (err) {
      toast('Could not save settings locally.', 'error');
    }
  }

  function mulberry32(seed) {
    let a = seed;
    return function random() {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createSampleSales() {
    const random = mulberry32(0x51A7C0DE);
    const products = [
      { name: 'Dill spear jar, 16 oz', price: 1200, weight: 5 },
      { name: 'Spicy garlic jar, 16 oz', price: 1400, weight: 4 },
      { name: 'Half-sour pouch', price: 800, weight: 5 },
      { name: 'Pickle brine, 1 qt', price: 1000, weight: 2 },
      { name: 'Gift crate', price: 4800, weight: 1 },
      { name: 'Pickle chips', price: 600, weight: 3 }
    ];
    const totalWeight = products.reduce((sum, product) => sum + product.weight, 0);
    const sales = [];
    const today = todayISO();

    for (let back = 59; back >= 0; back -= 1) {
      const date = isoAdd(today, -back);
      const weekday = new Date(isoToUTC(date)).getUTCDay();
      const weekend = weekday === 0 || weekday === 6;
      const count = 2 + Math.floor(random() * 4) + (weekend ? 2 : 0);

      for (let i = 0; i < count; i += 1) {
        let ticket = random() * totalWeight;
        let chosen = products[0];
        for (const product of products) {
          ticket -= product.weight;
          if (ticket <= 0) {
            chosen = product;
            break;
          }
        }
        let qty = 1 + Math.floor(random() * 3);
        if (chosen.price >= 3000) qty = 1;
        sales.push({
          id: uid(),
          date,
          product: chosen.name,
          qty,
          priceCents: chosen.price,
          source: 'demo',
          createdAt: isoToUTC(date) + (9 * 60 + i * 23) * 60000
        });
      }
    }
    return sales;
  }

  function hasDemo() {
    return state.sales.some((sale) => sale.source === 'demo');
  }

  function clearDemoSales() {
    state.sales = state.sales.filter((sale) => sale.source !== 'demo');
  }

  function currentRange() {
    const key = state.settings.range;
    const today = todayISO();

    if (key === '7d') {
      return {
        key,
        start: isoAdd(today, -6),
        end: today,
        label: 'Last 7 days',
        prevStart: isoAdd(today, -13),
        prevEnd: isoAdd(today, -7),
        compareLabel: 'vs prior 7 days'
      };
    }

    if (key === 'month') {
      const start = `${today.slice(0, 7)}-01`;
      const span = isoDiff(start, today) + 1;
      const prevEnd = isoAdd(start, -1);
      return {
        key,
        start,
        end: today,
        label: 'This month',
        prevStart: isoAdd(prevEnd, -(span - 1)),
        prevEnd,
        compareLabel: 'vs prior period'
      };
    }

    if (key === 'all') {
      let start = today;
      for (const sale of state.sales) {
        if (sale.date < start) start = sale.date;
      }
      return {
        key,
        start,
        end: today,
        label: 'All time',
        prevStart: null,
        prevEnd: null,
        compareLabel: ''
      };
    }

    return {
      key: '30d',
      start: isoAdd(today, -29),
      end: today,
      label: 'Last 30 days',
      prevStart: isoAdd(today, -59),
      prevEnd: isoAdd(today, -30),
      compareLabel: 'vs prior 30 days'
    };
  }

  function salesInRange(range) {
    return state.sales.filter((sale) => sale.date >= range.start && sale.date <= range.end);
  }

  function totalOf(list) {
    return list.reduce((sum, sale) => sum + Math.round(sale.priceCents * sale.qty), 0);
  }

  function unitsOf(list) {
    return list.reduce((sum, sale) => sum + sale.qty, 0);
  }

  function groupByDate(list) {
    const map = new Map();
    for (const sale of list) {
      const current = map.get(sale.date) || { revenue: 0, count: 0, units: 0 };
      current.revenue += Math.round(sale.priceCents * sale.qty);
      current.count += 1;
      current.units += sale.qty;
      map.set(sale.date, current);
    }
    return map;
  }

  function plural(count, singular) {
    return count === 1 ? singular : `${singular}s`;
  }

  function renderHeader() {
    const name = state.settings.businessName || DEFAULT_SETTINGS.businessName;
    $('#businessName').textContent = name;
    document.title = `${name} — Sales desk`;
    $$('.segmented [data-range]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.range === state.settings.range));
    });
  }

  function renderDemoBanner() {
    $('#demoBanner').hidden = !hasDemo();
  }

  function renderHero(list, range) {
    const revenue = totalOf(list);
    const count = list.length;
    const units = unitsOf(list);
    $('#heroRangeLabel').textContent = range.label;
    $('#heroRevenue').textContent = money(revenue);
    $('#heroMeta').textContent = count
      ? `${count} ${plural(count, 'sale')} · ${fmtQty(units)} ${plural(units, 'item')} · ${money(Math.round(revenue / count))} average`
      : 'No sales in this range yet.';
    renderTrend(range, revenue);
    renderSparkline(list, range);
  }

  function renderTrend(range, revenue) {
    const trend = $('#heroTrend');
    trend.className = 'trend';
    trend.hidden = false;

    if (range.key === 'all') {
      const days = isoDiff(range.start, range.end) + 1;
      trend.classList.add('is-neutral');
      trend.textContent = `${days} ${plural(days, 'day')} tracked`;
      return;
    }

    const previous = salesInRange({ start: range.prevStart, end: range.prevEnd });
    const previousRevenue = totalOf(previous);

    if (previousRevenue === 0) {
      trend.classList.add('is-neutral');
      trend.textContent = revenue > 0 ? 'No prior sales' : 'No prior data';
      return;
    }

    const change = ((revenue - previousRevenue) / previousRevenue) * 100;
    if (change > 0.05) {
      trend.classList.add('is-up');
      trend.textContent = `▲ ${Math.abs(change).toFixed(1)}% ${range.compareLabel}`;
    } else if (change < -0.05) {
      trend.classList.add('is-down');
      trend.textContent = `▼ ${Math.abs(change).toFixed(1)}% ${range.compareLabel}`;
    } else {
      trend.classList.add('is-neutral');
      trend.textContent = `Flat ${range.compareLabel}`;
    }
  }

  function renderSparkline(list, range) {
    const line = $('#sparkLine');
    const area = $('#sparkArea');
    const dot = $('#sparkDot');
    const svg = $('#sparkline');
    if (!line || !area || !dot) return;

    const map = groupByDate(list);
    const days = isoDiff(range.start, range.end) + 1;
    const stride = Math.max(1, Math.ceil(days / 120));
    const points = [];

    for (let i = 0; i < days; i += stride) {
      const date = isoAdd(range.start, i);
      points.push({ date, value: map.get(date) ? map.get(date).revenue : 0 });
    }
    const lastDate = range.end;
    if (points.length === 0 || points[points.length - 1].date !== lastDate) {
      points.push({ date: lastDate, value: map.get(lastDate) ? map.get(lastDate).revenue : 0 });
    }

    const width = 640;
    const height = 120;
    const top = 10;
    const bottom = 8;
    const max = Math.max(...points.map((point) => point.value), 1);
    const stepX = points.length > 1 ? (width - 8) / (points.length - 1) : 0;

    const coords = points.map((point, index) => ({
      x: points.length === 1 ? width / 2 : 4 + index * stepX,
      y: top + (height - top - bottom) * (1 - point.value / max)
    }));

    const path = coords.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
    const first = coords[0];
    const last = coords[coords.length - 1];

    line.setAttribute('d', path);
    area.setAttribute('d', `${path} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`);
    dot.setAttribute('cx', last.x.toFixed(2));
    dot.setAttribute('cy', last.y.toFixed(2));

    const empty = list.length === 0 || totalOf(list) === 0;
    svg.classList.toggle('is-empty', empty);
  }

  function renderTape() {
    const today = todayISO();
    const todays = state.sales
      .filter((sale) => sale.date === today)
      .sort((a, b) => b.createdAt - a.createdAt);
    const revenue = totalOf(todays);
    const units = unitsOf(todays);

    $('#tapeDate').textContent = TAPE_FMT.format(new Date(isoToUTC(today))).toUpperCase();
    $('#tapeTake').textContent = money(revenue);
    $('#tapeMeta').textContent = `${todays.length} ${plural(todays.length, 'sale')} · ${fmtQty(units)} ${plural(units, 'item')}`;

    const lines = $('#tapeLines');
    if (!todays.length) {
      lines.innerHTML = '<li class="tape-empty">The till is quiet today.</li>';
      return;
    }

    lines.innerHTML = todays.slice(0, 3).map((sale) => {
      const total = Math.round(sale.priceCents * sale.qty);
      return `<li><span class="tape-item">${esc(sale.product)} <em>×${fmtQty(sale.qty)}</em></span><span class="tape-price">${money(total)}</span></li>`;
    }).join('');
  }

  function renderStats(list) {
    const revenue = totalOf(list);
    const count = list.length;
    const units = unitsOf(list);

    $('#statTransactions').textContent = count.toLocaleString();
    $('#statAvg').textContent = money(count ? Math.round(revenue / count) : 0);
    $('#statItems').textContent = fmtQty(units);

    const map = groupByDate(list);
    let best = null;
    for (const [date, day] of map) {
      if (!best || day.revenue > best.revenue) best = { date, revenue: day.revenue };
    }
    $('#statBest').textContent = best ? money(best.revenue) : '—';
    $('#statBestSub').textContent = best ? shortDate(best.date) : 'No sales yet';
  }

  function buildBuckets(list, range) {
    const days = isoDiff(range.start, range.end) + 1;
    const buckets = [];

    if (days <= 31) {
      for (let i = 0; i < days; i += 1) {
        const date = isoAdd(range.start, i);
        buckets.push({ start: date, end: date, label: shortDate(date), revenue: 0, count: 0 });
      }
      const index = new Map(buckets.map((bucket, position) => [bucket.start, position]));
      for (const sale of list) {
        const position = index.get(sale.date);
        if (position === undefined) continue;
        buckets[position].revenue += Math.round(sale.priceCents * sale.qty);
        buckets[position].count += 1;
      }
      return buckets;
    }

    if (days <= 120) {
      let start = range.start;
      while (isoDiff(start, range.end) >= 0) {
        let end = isoAdd(start, 6);
        if (isoDiff(end, range.end) < 0) end = range.end;
        buckets.push({ start, end, label: shortDate(start), revenue: 0, count: 0 });
        start = isoAdd(start, 7);
      }
      for (const bucket of buckets) {
        for (const sale of list) {
          if (sale.date >= bucket.start && sale.date <= bucket.end) {
            bucket.revenue += Math.round(sale.priceCents * sale.qty);
            bucket.count += 1;
          }
        }
      }
      return buckets;
    }

    let year = Number(range.start.slice(0, 4));
    let month = Number(range.start.slice(5, 7));
    while (true) {
      const monthStart = `${year}-${pad(month)}-01`;
      if (isoDiff(monthStart, range.end) < 0) break;
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const monthEnd = `${year}-${pad(month)}-${pad(daysInMonth)}`;
      const start = monthStart < range.start ? range.start : monthStart;
      const end = monthEnd > range.end ? range.end : monthEnd;
      if (isoDiff(start, end) >= 0) {
        buckets.push({ start, end, label: monthShort(monthStart), revenue: 0, count: 0 });
      }
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
      if (`${year}-${pad(month)}-01` > range.end) break;
    }
    for (const bucket of buckets) {
      for (const sale of list) {
        if (sale.date >= bucket.start && sale.date <= bucket.end) {
          bucket.revenue += Math.round(sale.priceCents * sale.qty);
          bucket.count += 1;
        }
      }
    }
    return buckets;
  }

  function niceCeil(value) {
    if (value <= 0) return 1;
    const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
    const fraction = value / magnitude;
    const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
    return nice * magnitude;
  }

  function hideChartTip() {
    const tip = $('#chartTip');
    if (tip) tip.hidden = true;
    $$('.chart-bar.is-hot').forEach((bar) => bar.classList.remove('is-hot'));
  }

  function renderChart(list, range) {
    const host = $('#chart');
    if (!host) return;
    hideChartTip();

    const sub = $('#chartSub');
    const count = list.length;
    if (sub) sub.textContent = `${range.label} · ${count} ${plural(count, 'sale')}`;

    if (!list.length || totalOf(list) === 0) {
      host.innerHTML = '<div class="chart-empty">No sales in this range yet.<span>Log a sale or import a CSV to see the trend.</span></div>';
      return;
    }

    const buckets = buildBuckets(list, range);
    const width = Math.max(240, Math.round(host.clientWidth || 640));
    const height = 278;
    const pad = { top: 16, right: 10, bottom: 30, left: 54 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const maxRevenue = Math.max(...buckets.map((bucket) => bucket.revenue), 1);
    const scaleMax = niceCeil(maxRevenue);
    const countBuckets = buckets.length;
    const slot = plotW / Math.max(countBuckets, 1);
    const barWidth = Math.max(3, Math.min(28, slot * 0.58));

    const bars = buckets.map((bucket, index) => {
      const heightRatio = bucket.revenue / scaleMax;
      const barHeight = bucket.revenue > 0 ? Math.max(3, heightRatio * plotH) : 0;
      const x = pad.left + slot * index + (slot - barWidth) / 2;
      const y = pad.top + plotH - barHeight;
      return { x, y, w: barWidth, h: barHeight, bucket };
    });

    let svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Revenue chart, ${esc(range.label)}">`;

    for (let tick = 0; tick <= 4; tick += 1) {
      const value = (scaleMax * tick) / 4;
      const y = pad.top + plotH - (value / scaleMax) * plotH;
      svg += `<line class="chart-grid" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"/>`;
      svg += `<text class="chart-axis" x="${pad.left - 10}" y="${(y + 3).toFixed(1)}" text-anchor="end">${shortMoney(value)}</text>`;
    }

    svg += `<line class="chart-base" x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${pad.top + plotH}"/>`;

    for (const bar of bars) {
      if (bar.h <= 0) continue;
      svg += `<rect class="chart-bar" x="${bar.x.toFixed(1)}" y="${bar.y.toFixed(1)}" width="${bar.w.toFixed(1)}" height="${bar.h.toFixed(1)}" rx="3"/>`;
    }

    for (let index = 0; index < countBuckets; index += 1) {
      const x = pad.left + slot * index;
      const bucket = buckets[index];
      const label = bucket.count === 1 ? 'sale' : 'sales';
      svg += `<rect class="chart-hit" data-index="${index}" x="${x.toFixed(1)}" y="${pad.top}" width="${slot.toFixed(1)}" height="${plotH}"><title>${esc(bucket.label)}: ${money(bucket.revenue)} · ${bucket.count} ${label}</title></rect>`;
    }

    const stride = Math.max(1, Math.ceil(countBuckets / Math.max(2, Math.floor(plotW / 80))));
    let lastLabelX = -Infinity;
    for (let index = 0; index < countBuckets; index += 1) {
      const isFirst = index === 0;
      const isLast = index === countBuckets - 1;
      if (!isFirst && !isLast && index % stride !== 0) continue;
      let x = pad.left + slot * index + slot / 2;
      let anchor = 'middle';
      if (isFirst) {
        x = pad.left;
        anchor = 'start';
      } else if (isLast && countBuckets > 1) {
        x = width - pad.right;
        anchor = 'end';
      }
      if (x - lastLabelX < 46 && !isLast) continue;
      svg += `<text class="chart-axis" x="${x.toFixed(1)}" y="${height - 9}" text-anchor="${anchor}">${esc(buckets[index].label)}</text>`;
      lastLabelX = x;
    }

    svg += '</svg>';
    host.innerHTML = svg;

    const tip = $('#chartTip');
    $$('.chart-hit', host).forEach((hit) => {
      hit.addEventListener('pointerenter', () => {
        const index = Number(hit.dataset.index);
        const bucket = buckets[index];
        if (!bucket || !tip) return;
        const bar = bars[index];
        const barNode = $$('.chart-bar', host)[bars.slice(0, index).filter((item) => item.h > 0).length];
        if (bar && bar.h > 0 && barNode) barNode.classList.add('is-hot');

        tip.innerHTML = `<span class="tip-date">${esc(bucket.label)}</span><strong>${money(bucket.revenue)}</strong><span>${bucket.count} ${bucket.count === 1 ? 'sale' : 'sales'}</span>`;
        tip.hidden = false;

        const wrap = host.closest('.chart-wrap');
        const hitRect = hit.getBoundingClientRect();
        const wrapRect = wrap.getBoundingClientRect();
        const tipWidth = tip.offsetWidth || 130;
        let left = hitRect.left - wrapRect.left + hitRect.width / 2;
        left = Math.max(tipWidth / 2 + 6, Math.min(left, wrapRect.width - tipWidth / 2 - 6));
        tip.style.left = `${left}px`;
        tip.style.top = `${hitRect.top - wrapRect.top - 6}px`;
      });
      hit.addEventListener('pointerleave', hideChartTip);
    });
  }

  function renderTop(list, range) {
    const sub = $('#topSub');
    if (sub) sub.textContent = `${range.label} · by revenue`;

    const map = new Map();
    for (const sale of list) {
      const revenue = Math.round(sale.priceCents * sale.qty);
      const current = map.get(sale.product) || { name: sale.product, revenue: 0, units: 0 };
      current.revenue += revenue;
      current.units += sale.qty;
      map.set(sale.product, current);
    }

    const items = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    const host = $('#topItems');

    if (!items.length) {
      host.innerHTML = '<li class="top-empty">No sales to rank yet.</li>';
      return;
    }

    const topRevenue = Math.max(...items.map((item) => item.revenue), 1);
    const total = totalOf(list);

    host.innerHTML = items.map((item, index) => {
      const share = total ? Math.round((item.revenue / total) * 100) : 0;
      const bar = Math.max(4, Math.round((item.revenue / topRevenue) * 100));
      return `<li>
        <div class="top-row">
          <span class="top-name"><span class="top-rank">${pad(index + 1)}</span><span>${esc(item.name)}</span></span>
          <span class="top-rev">${money(item.revenue)}</span>
        </div>
        <p class="top-meta">${fmtQty(item.units)} ${plural(item.units, 'unit')} · ${share}% of revenue</p>
        <div class="top-bar"><span style="width:${bar}%"></span></div>
      </li>`;
    }).join('');
  }

  function rowMarkup(sale) {
    const total = Math.round(sale.priceCents * sale.qty);
    const source = sale.source === 'demo' ? 'sample' : sale.source;
    return `<tr>
      <td class="cell-date">${formatDate(sale.date)}</td>
      <td><span class="item-name" title="${esc(sale.product)}">${esc(sale.product)}</span></td>
      <td class="num col-qty">${fmtQty(sale.qty)}</td>
      <td class="num col-unit">${money(sale.priceCents)}</td>
      <td class="num total">${money(total)}</td>
      <td class="col-source"><span class="chip chip-${sale.source}">${source}</span></td>
      <td class="col-action"><button class="icon-btn delete-btn" type="button" data-id="${esc(sale.id)}" aria-label="Delete ${esc(sale.product)}">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M7 7l1 12a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-12M10 11v6M14 11v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button></td>
    </tr>`;
  }

  function renderTable(range) {
    const activeRange = range || currentRange();
    const query = ($('#searchInput').value || '').trim().toLowerCase();
    let list = salesInRange(activeRange);
    if (query) list = list.filter((sale) => sale.product.toLowerCase().includes(query));
    list = list.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

    const count = list.length;
    $('#tableCount').textContent = `${count} ${plural(count, 'sale')}`;

    const body = $('#salesBody');
    if (!count) {
      let title = 'Nothing sold in this range.';
      let text = 'Try a wider date range or log a new sale.';
      let actions = '<button class="btn btn-primary" type="button" data-action="new-sale">Log a sale</button>';

      if (!state.sales.length) {
        title = 'Your ledger is empty.';
        text = 'Log your first sale or import a CSV to start counting.';
        actions = '<button class="btn btn-primary" type="button" data-action="new-sale">Log first sale</button><button class="btn" type="button" data-action="import-sales">Import CSV</button>';
      } else if (query) {
        title = 'No matches.';
        text = `Nothing matches “${esc(query)}” in this range.`;
        actions = '<button class="btn" type="button" data-action="clear-search">Clear search</button>';
      }

      body.innerHTML = `<tr class="table-empty"><td colspan="7">
        <div class="empty-title">${title}</div>
        <div class="empty-text">${text}</div>
        <div class="empty-actions">${actions}</div>
      </td></tr>`;
      return;
    }

    body.innerHTML = list.map(rowMarkup).join('');
  }

  function renderAll() {
    const range = currentRange();
    const list = salesInRange(range);
    renderHeader();
    renderDemoBanner();
    renderHero(list, range);
    renderTape();
    renderStats(list);
    renderChart(list, range);
    renderTop(list, range);
    renderTable(range);
    updateSaleTotal();
  }

  function updateSaleTotal() {
    const qtyField = $('#saleQty');
    const priceField = $('#salePrice');
    const totalField = $('#saleTotal');
    if (!qtyField || !priceField || !totalField) return;
    const qty = Number(qtyField.value);
    const cents = parseMoney(priceField.value);
    const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
    totalField.textContent = money(Math.round((cents || 0) * safeQty));
  }

  function showModal(dialog, focusSelector) {
    if (!dialog) return;
    dialog.showModal();
    document.documentElement.classList.add('dialog-open');
    if (focusSelector) {
      requestAnimationFrame(() => {
        const target = $(focusSelector);
        if (target) target.focus();
      });
    }
  }

  function closeModal(dialog) {
    if (dialog && dialog.open) dialog.close();
  }

  function openSaleDialog() {
    const form = $('#saleForm');
    form.reset();
    $('#saleDate').max = todayISO();
    $('#saleDate').value = todayISO();
    $('#saleQty').value = '1';
    $('#salePrice').value = '';
    $('#saleError').hidden = true;
    $('#saleError').textContent = '';
    updateSaleTotal();
    showModal($('#saleDialog'), '#saleProduct');
  }

  function handleSaleSubmit(event) {
    event.preventDefault();
    const product = $('#saleProduct').value.trim();
    const date = $('#saleDate').value;
    const qty = Number($('#saleQty').value);
    const priceCents = parseMoney($('#salePrice').value);
    let message = '';

    if (!product) message = 'Add an item name.';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayISO()) message = 'Pick a date from today or earlier.';
    else if (!Number.isFinite(qty) || qty <= 0) message = 'Quantity must be greater than zero.';
    else if (priceCents === null) message = 'Enter a unit price above zero.';

    if (message) {
      const error = $('#saleError');
      error.textContent = message;
      error.hidden = false;
      return;
    }

    const hadDemo = hasDemo();
    if (hadDemo) clearDemoSales();

    state.sales.push({
      id: uid(),
      date,
      product: product.slice(0, 120),
      qty,
      priceCents,
      source: 'manual',
      createdAt: Date.now()
    });

    persistSales();
    closeModal($('#saleDialog'));
    renderAll();
    toast(hadDemo ? 'Sale logged. Sample data cleared.' : `Sale logged · ${money(Math.round(priceCents * qty))}`, 'success');
  }

  function deleteSale(id) {
    const index = state.sales.findIndex((sale) => sale.id === id);
    if (index < 0) return;
    const [removed] = state.sales.splice(index, 1);
    persistSales();
    renderAll();
    toast(`Deleted “${removed.product}”.`, 'info', {
      label: 'Undo',
      onClick: () => {
        state.sales.splice(Math.min(index, state.sales.length), 0, removed);
        persistSales();
        renderAll();
        toast('Sale restored.', 'success');
      }
    });
  }

  function openImportDialog() {
    resetImport();
    showModal($('#importDialog'), '#csvFile');
  }

  function resetImport() {
    state.pendingImport = [];
    $('#csvFile').value = '';
    $('#importFile').textContent = 'No file selected';
    $('#importPreview').hidden = true;
    $('#importSummary').textContent = '';
    $('#importErrors').hidden = true;
    $('#importErrors').innerHTML = '';
    $('#importConfirm').disabled = true;
    $('#importConfirm').textContent = 'Import';
    $('#dropzone').classList.remove('is-drag');
  }

  async function handleImportFile(file) {
    if (!file) return;
    $('#importFile').textContent = file.name;
    try {
      const text = await file.text();
      const result = parseSalesCSV(text);
      state.pendingImport = result.rows;
      renderImportPreview(result);
    } catch (err) {
      state.pendingImport = [];
      $('#importPreview').hidden = false;
      $('#importSummary').textContent = 'Could not read that file.';
      const errors = $('#importErrors');
      errors.hidden = false;
      errors.innerHTML = '<ul><li>Try a plain .csv file.</li></ul>';
      $('#importConfirm').disabled = true;
    }
  }

  function renderImportPreview(result) {
    $('#importPreview').hidden = false;
    const count = result.rows.length;
    $('#importSummary').innerHTML = count
      ? `<strong>${count} ${plural(count, 'sale')}</strong> ready · ${money(totalOf(result.rows))} total`
      : 'No valid sales found in this file.';

    const errorBox = $('#importErrors');
    if (result.errors.length) {
      const shown = result.errors.slice(0, 5).map((item) => `<li>Row ${item.row}: ${esc(item.message)}</li>`).join('');
      const more = result.errors.length > 5 ? `<li>+${result.errors.length - 5} more skipped</li>` : '';
      errorBox.hidden = false;
      errorBox.innerHTML = `<span>${result.errors.length} ${plural(result.errors.length, 'row')} skipped</span><ul>${shown}${more}</ul>`;
    } else {
      errorBox.hidden = true;
      errorBox.innerHTML = '';
    }

    const confirm = $('#importConfirm');
    confirm.disabled = count === 0;
    confirm.textContent = count ? `Import ${count} ${plural(count, 'sale')}` : 'Import';
  }

  function confirmImport() {
    const rows = state.pendingImport;
    if (!rows || !rows.length) return;
    const hadDemo = hasDemo();
    if (hadDemo) clearDemoSales();
    state.sales.push(...rows);
    persistSales();
    closeModal($('#importDialog'));
    renderAll();
    toast(`${hadDemo ? 'Sample data cleared. ' : ''}Imported ${rows.length} ${plural(rows.length, 'sale')}.`, 'success');
    resetImport();
  }

  function detectDelimiter(text) {
    const line = text.split(/\r?\n/).find((item) => item.trim());
    if (!line) return ',';
    const candidates = [',', ';', '\t'];
    let best = ',';
    let bestCount = -1;
    for (const delimiter of candidates) {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
          continue;
        }
        if (!inQuotes && char === delimiter) count += 1;
      }
      if (count > bestCount) {
        best = delimiter;
        bestCount = count;
      }
    }
    return best;
  }

  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (inQuotes) {
        if (char === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += char;
        }
        continue;
      }
      if (char === '"') {
        inQuotes = true;
      } else if (char === delimiter) {
        row.push(field);
        field = '';
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && text[i + 1] === '\n') i += 1;
        row.push(field);
        if (row.some((value) => value.trim() !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }

    row.push(field);
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    return rows;
  }

  function parseSalesCSV(text) {
    const errors = [];
    const rows = parseDelimited(text, detectDelimiter(text));
    if (!rows.length) return { rows: [], errors: [{ row: 0, message: 'The file is empty.' }] };

    const headers = rows[0].map((header) => header.trim().toLowerCase());
    const aliases = {
      date: ['date', 'day', 'päivä', 'pvm', 'datum'],
      product: ['product', 'item', 'item name', 'product name', 'description', 'tuote', 'nimi'],
      qty: ['quantity', 'qty', 'units', 'unit', 'count', 'määrä', 'kpl', 'lukumäärä'],
      price: ['price', 'unit price', 'unit_price', 'hinta'],
      amount: ['total', 'amount', 'total price', 'sum', 'summa', 'yhteensä', 'total_amount']
    };
    const find = (names) => headers.findIndex((header) => names.includes(header));
    const index = {
      date: find(aliases.date),
      product: find(aliases.product),
      qty: find(aliases.qty),
      price: find(aliases.price),
      amount: find(aliases.amount)
    };
    const hasHeader = [index.date, index.product, index.qty, index.price, index.amount].some((position) => position >= 0);

    let mapping;
    let startRow;
    if (hasHeader) {
      mapping = index;
      startRow = 1;
    } else {
      const width = rows[0].length;
      mapping = {
        date: 0,
        product: 1,
        qty: width >= 4 ? 2 : -1,
        price: width >= 4 ? 3 : width >= 3 ? 2 : -1,
        amount: -1
      };
      startRow = 0;
    }

    const valid = [];
    for (let position = startRow; position < rows.length; position += 1) {
      const row = rows[position];
      const rowNumber = position + 1;
      const get = (column) => (column >= 0 && column < row.length ? String(row[column]).trim() : '');
      const dateRaw = get(mapping.date);
      const productRaw = get(mapping.product);
      const qtyRaw = get(mapping.qty);
      const priceRaw = get(mapping.price);
      const amountRaw = get(mapping.amount);

      if (!dateRaw && !productRaw && !priceRaw && !amountRaw) continue;

      const rowErrors = [];
      const date = parseDateInput(dateRaw);
      if (!date) rowErrors.push('invalid date');
      else if (date > todayISO()) rowErrors.push('date is in the future');

      const product = productRaw.trim();
      if (!product) rowErrors.push('missing item name');

      let qty = 1;
      if (qtyRaw) {
        const parsedQty = Number(qtyRaw.replace(',', '.'));
        if (Number.isFinite(parsedQty) && parsedQty > 0) qty = parsedQty;
        else rowErrors.push('invalid quantity');
      }

      let priceCents = priceRaw ? parseMoney(priceRaw) : null;
      if (priceCents === null && amountRaw) {
        const amount = parseMoney(amountRaw);
        if (amount !== null && qty > 0) priceCents = Math.round(amount / qty);
      }
      if (priceCents === null) rowErrors.push('missing or invalid price');

      if (rowErrors.length) {
        errors.push({ row: rowNumber, message: rowErrors.join(', ') });
        continue;
      }

      valid.push({
        id: uid(),
        date,
        product: product.slice(0, 120),
        qty,
        priceCents,
        source: 'csv',
        createdAt: Date.now() + position
      });
    }

    if (!valid.length && !errors.length) {
      errors.push({ row: 0, message: 'No sales found below the header row.' });
    }

    return { rows: valid, errors };
  }

  function csvCell(value) {
    const text = String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function businessSlug() {
    return (state.settings.businessName || 'sales')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sales';
  }

  function exportCSV() {
    const range = currentRange();
    const query = ($('#searchInput').value || '').trim().toLowerCase();
    let list = salesInRange(range);
    if (query) list = list.filter((sale) => sale.product.toLowerCase().includes(query));
    list = list.slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

    if (!list.length) {
      toast('Nothing to export in this view.', 'info');
      return;
    }

    const header = ['date', 'product', 'quantity', 'unit_price', 'total', 'source'].join(',');
    const lines = list.map((sale) => [
      sale.date,
      sale.product,
      String(Number(sale.qty.toFixed(3))),
      (sale.priceCents / 100).toFixed(2),
      (Math.round(sale.priceCents * sale.qty) / 100).toFixed(2),
      sale.source
    ].map(csvCell).join(','));

    const csv = `\uFEFF${[header, ...lines].join('\r\n')}`;
    downloadBlob(csv, `${businessSlug()}-sales-${todayISO()}.csv`, 'text/csv;charset=utf-8');
    toast(`Exported ${list.length} ${plural(list.length, 'sale')}.`, 'success');
  }

  function downloadTemplate() {
    const today = todayISO();
    const rows = [
      ['date', 'product', 'quantity', 'price'],
      [isoAdd(today, -2), 'Dill spear jar, 16 oz', '2', '12.00'],
      [isoAdd(today, -1), 'Gift crate', '1', '48.00'],
      [today, 'Pickle chips', '3', '6.00']
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
    downloadBlob(csv, 'big-pickle-import-template.csv', 'text/csv;charset=utf-8');
  }

  function openSettings() {
    $('#settingName').value = state.settings.businessName;
    $('#settingCurrency').value = state.settings.currency;
    $('#clearIdle').hidden = false;
    $('#clearConfirm').hidden = true;
    const count = state.sales.length;
    $('#clearConfirmText').textContent = `Delete all ${count} ${plural(count, 'sale')}? This can't be undone.`;
    showModal($('#settingsDialog'), '#settingName');
  }

  function handleSettingsSubmit(event) {
    event.preventDefault();
    const name = $('#settingName').value.trim();
    if (!name) {
      $('#settingName').focus();
      return;
    }
    const currency = $('#settingCurrency').value;
    state.settings.businessName = name.slice(0, 40);
    state.settings.currency = CURRENCIES.includes(currency) ? currency : 'USD';
    persistSettings();
    renderAll();
    closeModal($('#settingsDialog'));
    toast('Settings saved.', 'success');
  }

  function clearAllSales() {
    state.sales = [];
    persistSales();
    renderAll();
    closeModal($('#settingsDialog'));
    toast('All sales deleted.', 'success');
  }

  function clearSampleData() {
    if (!hasDemo()) return;
    clearDemoSales();
    persistSales();
    renderAll();
    toast('Sample data cleared. Your ledger is ready.', 'success');
  }

  function toast(message, type = 'info', action = null) {
    const host = $('#toastHost');
    const element = document.createElement('div');
    element.className = `toast toast-${type}`;
    const text = document.createElement('span');
    text.className = 'toast-message';
    text.textContent = message;
    element.appendChild(text);

    let timer;

    const remove = () => {
      if (!element.isConnected) return;
      element.classList.add('is-leaving');
      setTimeout(() => element.remove(), 200);
    };

    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'toast-action';
      button.textContent = action.label;
      button.addEventListener('click', () => {
        action.onClick();
        remove();
      });
      element.appendChild(button);
    }

    host.appendChild(element);
    while (host.children.length > 3) host.firstElementChild.remove();

    timer = setTimeout(remove, action ? 6500 : 4200);
    element.addEventListener('pointerenter', () => clearTimeout(timer));
    element.addEventListener('pointerleave', () => {
      timer = setTimeout(remove, 2600);
    });
  }

  function bindEvents() {
    $$('.segmented [data-range]').forEach((button) => {
      button.addEventListener('click', () => {
        if (!RANGE_KEYS.includes(button.dataset.range)) return;
        state.settings.range = button.dataset.range;
        persistSettings();
        renderAll();
      });
    });

    $('#btnImport').addEventListener('click', openImportDialog);
    $('#btnImportTable').addEventListener('click', openImportDialog);
    $('#btnExport').addEventListener('click', exportCSV);
    $('#btnExportTable').addEventListener('click', exportCSV);
    $('#btnNewSale').addEventListener('click', openSaleDialog);
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnClearSample').addEventListener('click', clearSampleData);

    $('#searchInput').addEventListener('input', () => renderTable());
    $('#searchInput').addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && event.target.value) {
        event.target.value = '';
        renderTable();
      }
    });

    $('#salesBody').addEventListener('click', (event) => {
      const deleteButton = event.target.closest('.delete-btn');
      if (deleteButton) {
        deleteSale(deleteButton.dataset.id);
        return;
      }
      const action = event.target.closest('[data-action]');
      if (!action) return;
      const name = action.dataset.action;
      if (name === 'new-sale') openSaleDialog();
      else if (name === 'import-sales') openImportDialog();
      else if (name === 'clear-search') {
        $('#searchInput').value = '';
        renderTable();
      }
    });

    $('#saleForm').addEventListener('submit', handleSaleSubmit);
    $('#saleQty').addEventListener('input', updateSaleTotal);
    $('#salePrice').addEventListener('input', updateSaleTotal);

    $('#csvFile').addEventListener('change', (event) => {
      handleImportFile(event.target.files[0]);
    });

    const dropzone = $('#dropzone');
    dropzone.addEventListener('dragover', (event) => {
      event.preventDefault();
      dropzone.classList.add('is-drag');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-drag'));
    dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropzone.classList.remove('is-drag');
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handleImportFile(file);
    });

    $('#btnTemplate').addEventListener('click', downloadTemplate);
    $('#importConfirm').addEventListener('click', confirmImport);

    $('#settingsForm').addEventListener('submit', handleSettingsSubmit);
    $('#btnClearAll').addEventListener('click', () => {
      $('#clearIdle').hidden = true;
      $('#clearConfirm').hidden = false;
      $('#btnConfirmClear').focus();
    });
    $('#btnCancelClear').addEventListener('click', () => {
      $('#clearConfirm').hidden = true;
      $('#clearIdle').hidden = false;
      $('#btnClearAll').focus();
    });
    $('#btnConfirmClear').addEventListener('click', clearAllSales);

    $$('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => closeModal(button.closest('dialog')));
    });

    $$('dialog').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
      dialog.addEventListener('close', () => {
        if (!document.querySelector('dialog[open]')) {
          document.documentElement.classList.remove('dialog-open');
        }
      });
    });

    let chartWidth = 0;
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0].contentRect.width);
        if (Math.abs(width - chartWidth) > 6) {
          chartWidth = width;
          const range = currentRange();
          renderChart(salesInRange(range), range);
        }
      });
      observer.observe($('#chart'));
    }
  }

  function init() {
    state.settings = loadSettings();
    const stored = loadSales();
    if (stored === null) {
      state.sales = createSampleSales();
      persistSales();
    } else {
      state.sales = stored;
    }
    $('#saleDate').max = todayISO();
    bindEvents();
    renderAll();
  }

  init();
})();
