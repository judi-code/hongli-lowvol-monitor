(() => {
  'use strict';

  // ======================================================================
  // 常量、状态、存储
  // ======================================================================

  const SH_TZ = 'Asia/Shanghai';
  const KEYS = {
    code: 'hlm.v1.code',
    alerts: 'hlm.v1.alerts',
    refresh: 'hlm.v1.refresh',
    mode: 'hlm.v1.chartMode',
    range: 'hlm.v1.chartRange',
  };
  const REFRESH_CHOICES = [5, 15, 30, 60];
  const DEFAULT_DROP_ALERT_PCT = 1;
  const MIN_DROP_ALERT_PCT = 0.1;
  const MAX_DROP_ALERT_PCT = 20;
  const RANGE_CONFIG = {
    '1m': { label: '近1月', bars: 22 },
    '3m': { label: '近3月', bars: 66 },
    '6m': { label: '近6月', bars: 125 },
    '1y': { label: '近1年', bars: 250 },
  };
  const RANGE_KEYS = Object.keys(RANGE_CONFIG);
  const DEFAULT_FUNDS = [
    {
      code: '515450',
      name: '南方标普红利低波50ETF',
      shortName: '红利低波50ETF',
      exchange: '上交所 · ETF',
      style: '大盘 · 红利低波',
      desc: '跟踪标普中国A股大盘红利低波50指数，兼顾高股息与低波动。',
    },
    {
      code: '515480',
      name: '南方中证红利低波100ETF',
      shortName: '红利低波100ETF',
      exchange: '上交所 · ETF',
      style: '中证 · 红利低波',
      desc: '跟踪中证红利低波动100指数，覆盖100只高股息、低波动股票。',
    },
  ];

  const C = {
    up: '#d64838',
    down: '#147a5b',
    flat: '#6d7973',
    avg: '#c3923f',
    ma5: '#c3923f',
    ma20: '#3d80b2',
    grid: 'rgba(32, 62, 52, 0.075)',
    baseline: '#96a19b',
    axis: '#7f8982',
    paper: '#fffdf8',
  };

  function readStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : raw;
    } catch (_) {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch (_) {
      // 隐私模式或存储空间不足时静默降级：不影响行情监测本身
    }
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  const savedRefresh = Number(readStore(KEYS.refresh, '5'));
  const savedMode = readStore(KEYS.mode, 'intraday') === 'daily' ? 'daily' : 'intraday';
  const savedRangeRaw = readStore(KEYS.range, '3m');
  const savedAlerts = readJSON(KEYS.alerts, {});

  const state = {
    funds: [],
    code: readStore(KEYS.code, '515450'),
    snapshot: null,
    kline: null,
    klineAt: 0,
    klineError: null,
    chartMode: savedMode,
    range: RANGE_KEYS.includes(savedRangeRaw) ? savedRangeRaw : '3m',
    alerts: savedAlerts && typeof savedAlerts === 'object' && !Array.isArray(savedAlerts) ? savedAlerts : {},
    refreshSec: REFRESH_CHOICES.includes(savedRefresh) ? savedRefresh : 5,
    fetchSeq: 0,
    fetching: false,
    timer: null,
    lastSuccess: 0,
    lastAttempt: 0,
    error: null,
    isLive: false,
    hoverIndex: null,
    chartGeo: null,
  };

  const dom = {
    fundTabs: document.getElementById('fundTabs'),
    statusPill: document.getElementById('statusPill'),
    marketStatus: document.getElementById('marketStatus'),
    updatedAt: document.getElementById('updatedAt'),
    refreshBtn: document.getElementById('refreshBtn'),
    errorBanner: document.getElementById('errorBanner'),
    errorText: document.getElementById('errorText'),
    retryBtn: document.getElementById('retryBtn'),
    quoteCard: document.getElementById('quoteCard'),
    fundBadge: document.getElementById('fundBadge'),
    fundCode: document.getElementById('fundCode'),
    fundStyle: document.getElementById('fundStyle'),
    fundName: document.getElementById('fundName'),
    fundDesc: document.getElementById('fundDesc'),
    quoteTime: document.getElementById('quoteTime'),
    lastPrice: document.getElementById('lastPrice'),
    changeValue: document.getElementById('changeValue'),
    changePct: document.getElementById('changePct'),
    priceNote: document.getElementById('priceNote'),
    statGrid: document.getElementById('statGrid'),
    dayLow: document.getElementById('dayLow'),
    dayHigh: document.getElementById('dayHigh'),
    rangeFill: document.getElementById('rangeFill'),
    rangeDot: document.getElementById('rangeDot'),
    tabIntraday: document.getElementById('tabIntraday'),
    tabDaily: document.getElementById('tabDaily'),
    chartLegend: document.getElementById('chartLegend'),
    rangeSwitch: document.getElementById('rangeSwitch'),
    chartWrap: document.getElementById('chartWrap'),
    chartCanvas: document.getElementById('chartCanvas'),
    chartState: document.getElementById('chartState'),
    chartTooltip: document.getElementById('chartTooltip'),
    chartCaption: document.getElementById('chartCaption'),
    refreshSelect: document.getElementById('refreshSelect'),
    notifyBtn: document.getElementById('notifyBtn'),
    upperInput: document.getElementById('upperInput'),
    lowerInput: document.getElementById('lowerInput'),
    saveAlerts: document.getElementById('saveAlerts'),
    clearAlerts: document.getElementById('clearAlerts'),
    alertHint: document.getElementById('alertHint'),
    alertState: document.getElementById('alertState'),
    dropAlert: document.getElementById('dropAlert'),
    dropAlertEnabled: document.getElementById('dropAlertEnabled'),
    dropAlertThreshold: document.getElementById('dropAlertThreshold'),
    dropAlertStatus: document.getElementById('dropAlertStatus'),
    perfGrid: document.getElementById('perfGrid'),
    yearPosText: document.getElementById('yearPosText'),
    yearLow: document.getElementById('yearLow'),
    yearHigh: document.getElementById('yearHigh'),
    yearDot: document.getElementById('yearDot'),
    toastStack: document.getElementById('toastStack'),
  };

  // ======================================================================
  // 格式化与时间
  // ======================================================================

  const pad2 = (n) => String(n).padStart(2, '0');

  function isNum(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function fmtPrice(value) {
    return isNum(value) ? value.toFixed(3) : '—';
  }

  function fmtPrice4(value) {
    return isNum(value) ? value.toFixed(4) : '—';
  }

  function signed(value, digits) {
    if (!isNum(value)) return '—';
    const eps = 0.5 * Math.pow(10, -digits);
    if (Math.abs(value) < eps) return (0).toFixed(digits);
    return (value > 0 ? '+' : '') + value.toFixed(digits);
  }

  function signedPct(value, digits = 2) {
    if (!isNum(value)) return '—';
    const eps = 0.5 * Math.pow(10, -digits);
    if (Math.abs(value) < eps) return (0).toFixed(digits) + '%';
    return (value > 0 ? '+' : '') + value.toFixed(digits) + '%';
  }

  function fmtRate(value) {
    return isNum(value) ? value.toFixed(2) + '%' : '—';
  }

  function fmtVolumeLots(value) {
    if (!isNum(value)) return '—';
    if (Math.abs(value) >= 1e8) return (value / 1e8).toFixed(2) + '亿手';
    if (Math.abs(value) >= 1e4) return (value / 1e4).toFixed(2) + '万手';
    return Math.round(value).toLocaleString('zh-CN') + '手';
  }

  function fmtAmount(value) {
    if (!isNum(value)) return '—';
    if (Math.abs(value) >= 1e8) return (value / 1e8).toFixed(2) + '亿元';
    if (Math.abs(value) >= 1e4) return (value / 1e4).toFixed(2) + '万元';
    return Math.round(value).toLocaleString('zh-CN') + '元';
  }

  function trendOf(change) {
    if (!isNum(change) || Math.abs(change) < 1e-9) return 'flat';
    return change > 0 ? 'up' : 'down';
  }

  function applyTrendClass(el, trend) {
    el.classList.remove('trend-up', 'trend-down', 'trend-flat');
    el.classList.add('trend-' + trend);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  const shPartsFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: SH_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });

  function shanghaiNow(date = new Date()) {
    const parts = {};
    for (const part of shPartsFormatter.formatToParts(date)) {
      if (part.type !== 'literal') parts[part.type] = part.value;
    }
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour),
      minute: Number(parts.minute),
      second: Number(parts.second),
      weekday: parts.weekday,
    };
  }

  function shDateString(date = new Date()) {
    const now = shanghaiNow(date);
    return `${now.year}-${pad2(now.month)}-${pad2(now.day)}`;
  }

  function formatClock(date = new Date()) {
    const now = shanghaiNow(date);
    return `${pad2(now.hour)}:${pad2(now.minute)}:${pad2(now.second)}`;
  }

  function formatQuoteTime(q) {
    if (!q || !q.quoteDate) return '—';
    const [, month, day] = q.quoteDate.split('-');
    const clock = q.quoteClock || '—';
    return `${Number(month)}月${Number(day)}日 ${clock}`;
  }

  function formatDateCN(ymd) {
    if (!ymd) return '';
    const parts = ymd.split('-');
    if (parts.length !== 3) return ymd;
    return `${Number(parts[1])}月${Number(parts[2])}日`;
  }

  function formatMMDD(ymd) {
    if (!ymd) return '';
    const parts = ymd.split('-');
    if (parts.length !== 3) return ymd;
    return `${parts[1]}-${parts[2]}`;
  }

  function getMarketPhase(date = new Date(), quoteDate = null) {
    const now = shanghaiNow(date);
    const minutes = now.hour * 60 + now.minute;
    if (now.weekday === 'Sat' || now.weekday === 'Sun') {
      return { live: false, label: '周末休市', tone: 'closed' };
    }
    const today = `${now.year}-${pad2(now.month)}-${pad2(now.day)}`;
    if (minutes < 9 * 60 + 15) return { live: false, label: '未开盘', tone: 'closed' };
    if (minutes < 9 * 60 + 25) return { live: false, label: '集合竞价', tone: 'pre' };
    if (minutes < 9 * 60 + 30) return { live: false, label: '等待开盘', tone: 'pre' };

    const inMorning = minutes >= 9 * 60 + 30 && minutes < 11 * 60 + 30;
    const inAfternoon = minutes >= 13 * 60 && minutes < 15 * 60;
    if (inMorning || inAfternoon) {
      // 工作日但行情日期还停留在更早日期：多半是节假日，9:45 之后按休市展示
      if (quoteDate && quoteDate !== today && minutes >= 9 * 60 + 45) {
        return { live: false, label: '休市', tone: 'closed' };
      }
      return { live: true, label: '交易中', tone: 'live' };
    }
    if (minutes >= 11 * 60 + 30 && minutes < 13 * 60) return { live: false, label: '午间休市', tone: 'closed' };
    return { live: false, label: '已收盘', tone: 'closed' };
  }

  function currentFund() {
    return state.funds.find((f) => f.code === state.code) || state.funds[0] || DEFAULT_FUNDS[0];
  }

  // ======================================================================
  // 状态显示、错误条、基金切换
  // ======================================================================

  function updateMarketStatus() {
    const phase = getMarketPhase(new Date(), state.snapshot && state.snapshot.quote ? state.snapshot.quote.quoteDate : null);
    const wasLive = state.isLive;
    state.isLive = phase.live;
    if (state.error) {
      dom.statusPill.dataset.tone = 'error';
      dom.marketStatus.textContent = '连接异常';
      dom.statusPill.title = '行情刷新失败，稍后自动重试';
    } else {
      dom.statusPill.dataset.tone = phase.tone;
      dom.marketStatus.textContent = phase.label;
      dom.statusPill.title = '交易状态按北京时间判断';
    }
    if (wasLive === false && phase.live && !state.error) {
      // 刚进入交易时段：不必等满整个闲时轮询间隔
      setTimeout(() => {
        if (!state.fetching && !state.error) refreshAll();
      }, 0);
    }
  }

  function showError(message) {
    state.error = message;
    dom.errorText.textContent = message;
    dom.errorBanner.hidden = false;
    updateMarketStatus();
  }

  function clearError() {
    const hadError = Boolean(state.error);
    state.error = null;
    dom.errorBanner.hidden = true;
    if (hadError) updateMarketStatus();
  }

  function buildFundTabs() {
    dom.fundTabs.replaceChildren();
    for (const fund of state.funds) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fund-tab';
      btn.dataset.code = fund.code;
      btn.setAttribute('role', 'tab');
      btn.title = `${fund.name}（${fund.code}）`;
      const code = document.createElement('span');
      code.className = 'tab-code';
      code.textContent = fund.code;
      const name = document.createElement('span');
      name.className = 'tab-name';
      name.textContent = fund.shortName || fund.name;
      btn.append(code, name);
      btn.addEventListener('click', () => selectFund(fund.code));
      dom.fundTabs.append(btn);
    }
    updateFundTabs();
  }

  function updateFundTabs() {
    for (const btn of dom.fundTabs.querySelectorAll('.fund-tab')) {
      const active = btn.dataset.code === state.code;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
  }

  function renderFundHeader() {
    const fund = currentFund();
    if (!fund) return;
    dom.fundBadge.textContent = fund.exchange || '上交所 · ETF';
    dom.fundCode.textContent = fund.code;
    dom.fundStyle.textContent = fund.style || '';
    dom.fundName.textContent = fund.name;
    dom.fundDesc.textContent = fund.desc || '';
  }

  function makeStat(label, value) {
    const item = document.createElement('div');
    item.className = 'stat';
    const labelEl = document.createElement('span');
    labelEl.className = 'stat-label';
    labelEl.textContent = label;
    const valueEl = document.createElement('span');
    valueEl.className = 'stat-value';
    valueEl.textContent = value;
    item.append(labelEl, valueEl);
    return item;
  }

  function renderSnapshot(prevPrice = null) {
    renderFundHeader();
    const snapshot = state.snapshot;
    const q = snapshot && snapshot.quote;
    const trend = q ? trendOf(q.changePct) : 'flat';
    applyTrendClass(dom.quoteCard, trend);

    if (!q) {
      dom.lastPrice.textContent = '—';
      dom.changeValue.textContent = '—';
      dom.changePct.textContent = '—';
      dom.priceNote.textContent = state.error ? '暂时无法取得行情，请稍后重试' : '正在获取最新行情…';
      dom.quoteTime.textContent = '—';
      dom.updatedAt.textContent = state.lastSuccess ? '刷新于 ' + formatClock(new Date(state.lastSuccess)) : '等待刷新';
      dom.statGrid.replaceChildren(...[
        ['今开', '—'], ['昨收', '—'], ['最高', '—'], ['最低', '—'],
        ['成交量', '—'], ['成交额', '—'], ['换手率', '—'], ['振幅', '—'],
      ].map(([label, value]) => makeStat(label, value)));
      dom.dayLow.textContent = '—';
      dom.dayHigh.textContent = '—';
      dom.rangeFill.style.width = '0%';
      dom.rangeDot.style.opacity = '0';
      return;
    }

    dom.lastPrice.textContent = fmtPrice(q.price);
    dom.changeValue.textContent = signed(q.change, 3);
    dom.changePct.textContent = signedPct(q.changePct, 2);
    dom.priceNote.textContent = `较前一交易日收盘价 ${fmtPrice(q.prevClose)}`;
    dom.quoteTime.textContent = formatQuoteTime(q);
    dom.updatedAt.textContent = '刷新于 ' + formatClock(new Date(state.lastSuccess || Date.now()));

    const stats = [
      ['今开', fmtPrice(q.open)],
      ['昨收', fmtPrice(q.prevClose)],
      ['最高', fmtPrice(q.high)],
      ['最低', fmtPrice(q.low)],
      ['成交量', fmtVolumeLots(q.volumeLots)],
      ['成交额', fmtAmount(q.amount)],
      ['换手率', fmtRate(q.turnoverRate)],
      ['振幅', fmtRate(q.amplitude)],
    ];
    dom.statGrid.replaceChildren(...stats.map(([label, value]) => makeStat(label, value)));

    const hasRange = isNum(q.low) && isNum(q.high) && isNum(q.price) && q.high >= q.low;
    if (hasRange) {
      const position = q.high === q.low ? 50 : Math.min(100, Math.max(0, ((q.price - q.low) / (q.high - q.low)) * 100));
      dom.rangeFill.style.width = position.toFixed(2) + '%';
      dom.rangeDot.style.left = position.toFixed(2) + '%';
      dom.rangeDot.style.opacity = '1';
      dom.dayLow.textContent = fmtPrice(q.low);
      dom.dayHigh.textContent = fmtPrice(q.high);
    } else {
      dom.rangeFill.style.width = '0%';
      dom.rangeDot.style.opacity = '0';
      dom.dayLow.textContent = '—';
      dom.dayHigh.textContent = '—';
    }

    if (isNum(prevPrice) && isNum(q.price) && Math.abs(q.price - prevPrice) > 1e-9) {
      dom.lastPrice.classList.remove('is-flash');
      // 强制重启动画
      void dom.lastPrice.offsetWidth;
      dom.lastPrice.classList.add('is-flash');
    }
  }

  function updateDocumentTitle() {
    const q = state.snapshot && state.snapshot.quote;
    const fund = currentFund();
    if (q && isNum(q.price)) {
      document.title = `${fmtPrice(q.price)} ${signedPct(q.changePct, 2)} · ${fund.shortName || fund.name}监测`;
    } else {
      document.title = '红利低波 · 行情监测';
    }
  }

  function selectFund(code) {
    if (code === state.code || !state.funds.some((f) => f.code === code)) return;
    state.code = code;
    writeStore(KEYS.code, code);
    state.snapshot = null;
    state.kline = null;
    state.klineAt = 0;
    state.klineError = null;
    state.hoverIndex = null;
    state.lastSuccess = 0;
    state.lastAttempt = 0;
    state.error = null;
    dom.errorBanner.hidden = true;
    dom.chartTooltip.hidden = true;
    updateFundTabs();
    syncAlertInputs();
    setAlertHint('');
    renderAlertState();
    renderSnapshot(null);
    renderPerformance();
    updateMarketStatus();
    updateDocumentTitle();
    refreshAll();
  }

  // ======================================================================
  // 价格提醒与通知
  // ======================================================================

  let audioCtx = null;
  const BELL_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6a4.3 4.3 0 0 0-4.3 4.3v2.35L2.4 11.1c-.2.36.06.8.48.8h10.24c.42 0 .68-.44.48-.8l-1.3-2.85V5.9A4.3 4.3 0 0 0 8 1.6Zm0 12.9a1.8 1.8 0 0 1-1.7-1.25h3.4A1.8 1.8 0 0 1 8 14.5Z" fill="currentColor"/></svg>';

  function cleanTarget(value) {
    const number = typeof value === 'number' ? value : parseFloat(value);
    if (!Number.isFinite(number) || number <= 0) return null;
    return Math.round(number * 1000) / 1000;
  }

  function cleanDropThreshold(value) {
    const number = typeof value === 'number' ? value : parseFloat(value);
    if (!Number.isFinite(number) || number < MIN_DROP_ALERT_PCT || number > MAX_DROP_ALERT_PCT) return null;
    return Math.round(number * 100) / 100;
  }

  function getAlert(code) {
    let cfg = state.alerts[code];
    if (!cfg || typeof cfg !== 'object') cfg = {};
    if (!cfg.triggered || typeof cfg.triggered !== 'object') cfg.triggered = {};
    if (!cfg.triggeredAt || typeof cfg.triggeredAt !== 'object') cfg.triggeredAt = {};
    if (!cfg.triggeredPrice || typeof cfg.triggeredPrice !== 'object') cfg.triggeredPrice = {};
    cfg.upper = cleanTarget(cfg.upper);
    cfg.lower = cleanTarget(cfg.lower);
    for (const side of ['upper', 'lower']) {
      cfg.triggered[side] = Boolean(cfg.triggered[side]) && isNum(cfg[side]);
      if (!cfg.triggered[side]) {
        cfg.triggeredAt[side] = null;
        cfg.triggeredPrice[side] = null;
      }
    }
    // 日跌幅提醒为新增规则：旧版本本地配置没有这些字段时，默认开启 1% 并每天最多提醒一次。
    if (typeof cfg.pctEnabled !== 'boolean') cfg.pctEnabled = true;
    cfg.pctThreshold = cleanDropThreshold(cfg.pctThreshold) ?? DEFAULT_DROP_ALERT_PCT;
    if (typeof cfg.pctTriggeredDate !== 'string') cfg.pctTriggeredDate = null;
    if (typeof cfg.pctTriggeredAt !== 'string') cfg.pctTriggeredAt = null;
    if (!isNum(cfg.pctTriggeredChangePct)) cfg.pctTriggeredChangePct = null;
    state.alerts[code] = cfg;
    return cfg;
  }

  function persistAlerts() {
    try {
      localStorage.setItem(KEYS.alerts, JSON.stringify(state.alerts));
    } catch (_) {
      // 存不进本地存储时，本次窗口打开期间仍然有效
    }
  }

  function setAlertHint(message, tone = 'neutral') {
    dom.alertHint.textContent = message;
    dom.alertHint.className = 'alert-hint' + (tone === 'error' ? ' is-error' : tone === 'ok' ? ' is-ok' : '');
  }

  function syncAlertInputs() {
    const cfg = getAlert(state.code);
    dom.upperInput.value = cfg.upper == null ? '' : String(cfg.upper);
    dom.lowerInput.value = cfg.lower == null ? '' : String(cfg.lower);
    dom.dropAlertEnabled.checked = cfg.pctEnabled;
    dom.dropAlertThreshold.value = String(cfg.pctThreshold);
  }

  function shortTriggerTime(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const t = shanghaiNow(date);
    return `${pad2(t.hour)}:${pad2(t.minute)}`;
  }

  function renderAlertState() {
    const cfg = getAlert(state.code);
    const hasAlert = cfg.upper != null || cfg.lower != null;
    dom.alertState.replaceChildren();
    dom.alertState.hidden = !hasAlert;
    dom.upperInput.closest('.alert-row').classList.toggle('is-triggered', Boolean(cfg.triggered.upper));
    dom.lowerInput.closest('.alert-row').classList.toggle('is-triggered', Boolean(cfg.triggered.lower));
    renderDropAlertState(cfg);
    if (!hasAlert) return;

    const head = document.createElement('div');
    head.className = 'alert-state-head';
    const title = document.createElement('span');
    title.textContent = '已设置提醒';
    head.append(title);
    if (cfg.triggered.upper || cfg.triggered.lower) {
      const rearm = document.createElement('button');
      rearm.type = 'button';
      rearm.className = 'rearm-btn';
      rearm.textContent = '重新启用全部';
      rearm.title = '清除已触发状态，重新等待价格触及目标价';
      rearm.addEventListener('click', rearmAlerts);
      head.append(rearm);
    }
    dom.alertState.append(head);

    for (const side of ['upper', 'lower']) {
      const target = cfg[side];
      if (target == null) continue;
      const triggered = Boolean(cfg.triggered[side]);
      const chip = document.createElement('div');
      chip.className = `alert-chip ${side === 'upper' ? 'is-up' : 'is-down'}${triggered ? ' is-triggered' : ''}`;
      const left = document.createElement('span');
      left.className = 'alert-chip-left';
      const dot = document.createElement('span');
      dot.className = 'alert-chip-dot';
      const label = document.createElement('span');
      label.textContent = `${side === 'upper' ? '涨到' : '跌到'} ${side === 'upper' ? '≥' : '≤'} ¥${fmtPrice(target)}`;
      left.append(dot, label);
      const status = document.createElement('span');
      status.className = 'alert-chip-status';
      if (triggered) {
        const at = shortTriggerTime(cfg.triggeredAt[side]);
        status.textContent = at ? `已触发 ${at}` : '已触发';
      } else {
        status.textContent = '等待触发';
      }
      chip.append(left, status);
      dom.alertState.append(chip);
    }
  }

  function renderDropAlertState(cfg = getAlert(state.code)) {
    const quote = state.snapshot && state.snapshot.quote;
    const triggeredToday = cfg.pctEnabled && Boolean(quote && quote.quoteDate && cfg.pctTriggeredDate === quote.quoteDate);
    dom.dropAlertEnabled.checked = cfg.pctEnabled;
    dom.dropAlert.classList.toggle('is-off', !cfg.pctEnabled);
    dom.dropAlert.classList.toggle('is-triggered', triggeredToday);
    if (!cfg.pctEnabled) {
      dom.dropAlertStatus.textContent = '已关闭';
    } else if (triggeredToday) {
      const at = shortTriggerTime(cfg.pctTriggeredAt);
      dom.dropAlertStatus.textContent = at ? `已提醒 ${at}` : '本日已提醒';
    } else {
      dom.dropAlertStatus.textContent = '监测中';
    }
  }

  function parseTargetInput(input) {
    const raw = input.value.trim();
    if (raw === '') return { ok: true, value: null };
    const number = Number(raw);
    if (!Number.isFinite(number) || number <= 0 || number > 100000) return { ok: false, value: null };
    const rounded = Math.round(number * 1000) / 1000;
    if (rounded <= 0) return { ok: false, value: null };
    return { ok: true, value: rounded };
  }

  function saveAlertSettings() {
    const upperResult = parseTargetInput(dom.upperInput);
    const lowerResult = parseTargetInput(dom.lowerInput);
    if (!upperResult.ok || !lowerResult.ok) {
      setAlertHint('请输入有效的目标价（大于 0 的数字）。', 'error');
      return;
    }
    if (upperResult.value == null && lowerResult.value == null) {
      setAlertHint('请至少填写一个提醒价，例如“涨到 1.550”。', 'error');
      return;
    }
    if (upperResult.value != null && lowerResult.value != null && upperResult.value <= lowerResult.value) {
      setAlertHint('“涨到”价格应高于“跌到”价格。', 'error');
      return;
    }
    const cfg = getAlert(state.code);
    cfg.upper = upperResult.value;
    cfg.lower = lowerResult.value;
    cfg.triggered = { upper: false, lower: false };
    cfg.triggeredAt = { upper: null, lower: null };
    cfg.triggeredPrice = { upper: null, lower: null };
    persistAlerts();
    syncAlertInputs();
    renderAlertState();
    ensureAudioContext();
    setAlertHint('提醒已保存，等待价格触及。', 'ok');
    const hits = evaluateAlerts(state.snapshot && state.snapshot.quote);
    if (hits.length) setAlertHint('提醒已保存。当前价格已经满足条件，提醒已触发。', 'ok');
  }

  function clearAlertSettings() {
    const cfg = getAlert(state.code);
    cfg.upper = null;
    cfg.lower = null;
    cfg.triggered = { upper: false, lower: false };
    cfg.triggeredAt = { upper: null, lower: null };
    cfg.triggeredPrice = { upper: null, lower: null };
    persistAlerts();
    syncAlertInputs();
    renderAlertState();
    setAlertHint('提醒已清除。', 'neutral');
  }

  function rearmAlerts() {
    const cfg = getAlert(state.code);
    cfg.triggered = { upper: false, lower: false };
    cfg.triggeredAt = { upper: null, lower: null };
    cfg.triggeredPrice = { upper: null, lower: null };
    persistAlerts();
    renderAlertState();
    setAlertHint('已重新启用，等待价格再次触及目标价。', 'ok');
    const hits = evaluateAlerts(state.snapshot && state.snapshot.quote);
    if (hits.length) setAlertHint('当前价格仍在目标价之外，提醒已再次触发。', 'ok');
  }

  function changeDropAlertEnabled() {
    const cfg = getAlert(state.code);
    cfg.pctEnabled = dom.dropAlertEnabled.checked;
    persistAlerts();
    renderDropAlertState(cfg);
    if (cfg.pctEnabled) evaluateAlerts(state.snapshot && state.snapshot.quote);
  }

  function commitDropThreshold() {
    const cfg = getAlert(state.code);
    const next = cleanDropThreshold(dom.dropAlertThreshold.value);
    if (next == null) {
      dom.dropAlertThreshold.value = String(cfg.pctThreshold);
      showToast('跌幅阈值无效', `请输入 ${MIN_DROP_ALERT_PCT}%～${MAX_DROP_ALERT_PCT}% 之间的数字，例如 1。`, 'info', 5000);
      return;
    }
    dom.dropAlertThreshold.value = String(next);
    if (next === cfg.pctThreshold) return;
    cfg.pctThreshold = next;
    cfg.pctTriggeredDate = null;
    cfg.pctTriggeredAt = null;
    cfg.pctTriggeredChangePct = null;
    persistAlerts();
    renderAlertState();
    if (cfg.pctEnabled) evaluateAlerts(state.snapshot && state.snapshot.quote);
  }

  function evaluateAlerts(q) {
    const hits = [];
    let pctTriggered = false;
    if (!q || !isNum(q.price)) return hits;
    const cfg = getAlert(state.code);
    for (const side of ['upper', 'lower']) {
      const target = cfg[side];
      if (!isNum(target) || cfg.triggered[side]) continue;
      const hit = side === 'upper' ? q.price >= target : q.price <= target;
      if (!hit) continue;
      cfg.triggered[side] = true;
      cfg.triggeredAt[side] = new Date().toISOString();
      cfg.triggeredPrice[side] = q.price;
      hits.push(side);
    }
    const dropThreshold = cfg.pctThreshold;
    const tradeDate = q.quoteDate || shDateString();
    if (cfg.pctEnabled && isNum(q.changePct)
      && q.changePct <= -dropThreshold + 1e-9
      && cfg.pctTriggeredDate !== tradeDate) {
      cfg.pctTriggeredDate = tradeDate;
      cfg.pctTriggeredAt = new Date().toISOString();
      cfg.pctTriggeredChangePct = q.changePct;
      pctTriggered = true;
    }
    if (hits.length || pctTriggered) {
      persistAlerts();
      renderAlertState();
      if (pctTriggered) triggerDropAlert(q, dropThreshold);
      for (const side of hits) triggerAlert(side, q, cfg[side]);
    }
    return hits;
  }

  function triggerAlert(side, q, target) {
    const fund = currentFund();
    const tone = side === 'upper' ? 'up' : 'down';
    const title = `${fund.shortName || fund.name}${side === 'upper' ? '涨到' : '跌到'}提醒价`;
    const body = `现价 ¥${fmtPrice(q.price)}（${signedPct(q.changePct, 2)}），已${side === 'upper' ? '涨到' : '跌到'}提醒价 ¥${fmtPrice(target)}。`;
    showToast(title, body, tone, 12000);
    playAlertSound();
    sendSystemNotification(title, body, side);
    document.title = `🔔 提醒已触发 · ${fmtPrice(q.price)} ${signedPct(q.changePct, 2)}`;
  }

  function triggerDropAlert(q, threshold) {
    const fund = currentFund();
    const title = `${fund.shortName}日跌幅达到 ${threshold}%`;
    const body = `现价 ¥${fmtPrice(q.price)}（${signedPct(q.changePct, 2)}），已触发当日跌幅提醒；本交易日不会重复提醒。`;
    showToast(title, body, 'down', 12000);
    playAlertSound();
    sendSystemNotification(title, body, 'drop');
    document.title = `🔔 跌幅提醒 · ${fmtPrice(q.price)} ${signedPct(q.changePct, 2)}`;
  }

  function needsIOSInstallForNotify() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!isIOS) return false;
    const standalone = window.navigator.standalone === true
      || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return !standalone;
  }

  async function sendSystemNotification(title, body, tagSuffix) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options = {
      body,
      tag: `hlm-${state.code}-${tagSuffix}`,
      icon: new URL('icon-192.png', location.href).href,
    };
    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(title, options);
          return;
        }
      }
    } catch (_) {
      // 继续尝试页面通知构造器
    }
    try {
      const notification = new Notification(title, options);
      notification.onclick = () => {
        try {
          window.focus();
          notification.close();
        } catch (_) {
          // 忽略浏览器差异
        }
      };
    } catch (_) {
      // 系统通知失败时，页面内提醒仍然生效
    }
  }

  function renderNotifyButton() {
    const supported = 'Notification' in window;
    dom.notifyBtn.classList.remove('is-granted', 'is-denied');
    dom.notifyBtn.disabled = false;
    dom.notifyBtn.removeAttribute('title');
    if (needsIOSInstallForNotify()) {
      dom.notifyBtn.textContent = '安装后开启通知';
      dom.notifyBtn.title = '请先添加到主屏幕，再从主屏幕打开并开启系统通知';
      return;
    }
    if (!supported) {
      dom.notifyBtn.textContent = '浏览器不支持通知';
      dom.notifyBtn.disabled = true;
      dom.notifyBtn.title = '当前浏览器不支持系统通知，仍会使用页面内提醒';
      return;
    }
    if (Notification.permission === 'granted') {
      dom.notifyBtn.textContent = '系统通知已开启';
      dom.notifyBtn.classList.add('is-granted');
      dom.notifyBtn.disabled = true;
      dom.notifyBtn.title = '提醒条件触发时会发送系统通知';
    } else if (Notification.permission === 'denied') {
      dom.notifyBtn.textContent = '通知权限被拒绝';
      dom.notifyBtn.classList.add('is-denied');
      dom.notifyBtn.disabled = true;
      dom.notifyBtn.title = '可在浏览器地址栏的网站设置中重新允许通知';
    } else {
      dom.notifyBtn.textContent = '开启系统通知';
      dom.notifyBtn.title = '点击后浏览器会询问是否允许通知';
    }
  }

  async function requestNotify() {
    if (needsIOSInstallForNotify()) {
      showToast('请先安装到主屏幕', '在 Safari 中点“分享”→“添加到主屏幕”，再从主屏幕打开本应用并开启系统通知。页面内提醒不受影响。', 'info', 8500);
      return;
    }
    if (!('Notification' in window)) return;
    try {
      const permission = await Notification.requestPermission();
      renderNotifyButton();
      if (permission === 'granted') {
        showToast('系统通知已开启', '提醒条件触发时，即使窗口在后台也会发送系统通知。', 'info', 5000);
      } else if (permission === 'denied') {
        showToast('未开启系统通知', '可以在浏览器地址栏的网站设置中重新允许通知；页面内提醒仍会生效。', 'info', 6500);
      }
    } catch (_) {
      showToast('无法开启系统通知', '请检查浏览器权限，页面内提醒仍会生效。', 'info', 5000);
    }
  }

  function showToast(title, text, tone = 'info', duration = 8000) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (tone === 'up' || tone === 'down' ? ' is-' + tone : '');
    toast.setAttribute('role', 'status');
    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = BELL_ICON;
    const content = document.createElement('div');
    content.className = 'toast-content';
    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    const bodyEl = document.createElement('div');
    bodyEl.className = 'toast-body';
    bodyEl.textContent = text;
    content.append(titleEl, bodyEl);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', '关闭提示');
    close.textContent = '×';
    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 230);
    };
    close.addEventListener('click', dismiss);
    toast.append(icon, content, close);
    dom.toastStack.append(toast);
    while (dom.toastStack.children.length > 4) dom.toastStack.firstElementChild.remove();
    setTimeout(dismiss, duration);
  }

  function getAudioContext() {
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return null;
        audioCtx = new AudioCtor();
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function ensureAudioContext() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function playAlertSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const start = ctx.currentTime + 0.03;
      for (const [frequency, offset] of [[880, 0], [1174.66, 0.15], [880, 0.3]]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start + offset);
        gain.gain.exponentialRampToValueAtTime(0.085, start + offset + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start + offset);
        osc.stop(start + offset + 0.24);
      }
    } catch (_) {
      // 提醒音失败不影响视觉提醒
    }
  }

  // ======================================================================
  // 走势数据整理
  // ======================================================================

  function hexToRgba(hex, alpha) {
    const value = hex.replace('#', '');
    const number = parseInt(value, 16);
    const r = (number >> 16) & 255;
    const g = (number >> 8) & 255;
    const b = number & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function timeToSlot(time) {
    if (typeof time !== 'string') return null;
    const match = /^(\d{1,2}):(\d{2})/.exec(time);
    if (!match) return null;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes >= 9 * 60 + 30 && minutes <= 11 * 60 + 30) return minutes - 570;
    if (minutes >= 13 * 60 + 1 && minutes <= 15 * 60) return minutes - 570 - 90;
    if (minutes === 13 * 60) return 120;
    return null;
  }

  function buildIntradayView() {
    const snapshot = state.snapshot;
    const trends = (snapshot && snapshot.trends) || {};
    const quote = snapshot && snapshot.quote;
    const raw = Array.isArray(trends.points) ? trends.points : [];
    const points = [];
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!item || !isNum(item.price)) continue;
      const slot = timeToSlot(item.time);
      if (slot == null) continue;
      points.push({ ...item, slot, rawIndex: i });
    }
    points.sort((a, b) => a.slot - b.slot);
    const dedup = [];
    for (const point of points) {
      if (dedup.length && dedup[dedup.length - 1].slot === point.slot) {
        dedup[dedup.length - 1] = point;
      } else {
        dedup.push(point);
      }
    }
    const preClose = isNum(trends.preClose)
      ? trends.preClose
      : quote && isNum(quote.prevClose) ? quote.prevClose : null;
    const last = dedup.length ? dedup[dedup.length - 1] : null;
    let lastAvg = null;
    for (let i = dedup.length - 1; i >= 0; i -= 1) {
      if (isNum(dedup[i].avg)) {
        lastAvg = dedup[i].avg;
        break;
      }
    }
    const lastPrice = quote && isNum(quote.price) ? quote.price : last ? last.price : null;
    return {
      mode: 'intraday',
      points: dedup,
      preClose,
      lastPrice,
      lastAvg,
      tradeDate: trends.date || (quote && quote.quoteDate) || null,
    };
  }

  function buildDailyView() {
    const items = state.kline && Array.isArray(state.kline.items) ? state.kline.items : [];
    const n = items.length;
    const ma5 = new Array(n).fill(null);
    const ma20 = new Array(n).fill(null);
    let sum5 = 0;
    let sum20 = 0;
    for (let i = 0; i < n; i += 1) {
      const close = items[i].close;
      sum5 += close;
      sum20 += close;
      if (i >= 5) sum5 -= items[i - 5].close;
      if (i >= 20) sum20 -= items[i - 20].close;
      if (i >= 4) ma5[i] = sum5 / 5;
      if (i >= 19) ma20[i] = sum20 / 20;
    }
    const enriched = items.map((item, i) => ({ ...item, ma5: ma5[i], ma20: ma20[i] }));
    const bars = RANGE_CONFIG[state.range].bars;
    return { mode: 'daily', points: enriched.slice(-bars), allCount: n };
  }

  function isKlineDue() {
    const now = Date.now();
    if (!state.kline) return now - state.klineAt >= 15000;
    return now - state.klineAt >= 300000;
  }

  function intradayTrendColor(view) {
    const base = isNum(view.preClose)
      ? view.preClose
      : view.points.length ? view.points[0].price : null;
    const last = isNum(view.lastPrice)
      ? view.lastPrice
      : view.points.length ? view.points[view.points.length - 1].price : null;
    if (!isNum(base) || !isNum(last)) return C.flat;
    if (last > base + 1e-9) return C.up;
    if (last < base - 1e-9) return C.down;
    return C.flat;
  }

  function candleColor(point) {
    if (point.close > point.open + 1e-9) return C.up;
    if (point.close < point.open - 1e-9) return C.down;
    return C.flat;
  }

  // ======================================================================
  // 图表绘制（Canvas）
  // ======================================================================

  let chartResizeRaf = 0;

  function makeChartFrame(width, height) {
    const compact = width < 520;
    const left = compact ? 4 : 10;
    const right = width - (compact ? 46 : 58);
    const top = 14;
    const bottom = height - 28;
    const available = Math.max(80, bottom - top);
    const volumeHeight = Math.max(28, Math.min(54, available * 0.18));
    const gap = compact ? 12 : 16;
    const volBottom = bottom;
    const volTop = volBottom - volumeHeight;
    const priceBottom = volTop - gap;
    return { left, right, top, bottom, volumeHeight, gap, volTop, volBottom, priceBottom, compact };
  }

  function priceToY(geo, value) {
    const frame = geo.frame;
    return frame.top + ((geo.priceHi - value) / (geo.priceHi - geo.priceLo)) * (frame.priceBottom - frame.top);
  }

  function buildIntradayGeometry(view, ctx, width, height) {
    const frame = makeChartFrame(width, height);
    const points = view.points;
    const values = [];
    for (const point of points) {
      if (isNum(point.price)) values.push(point.price);
      if (isNum(point.avg)) values.push(point.avg);
    }
    if (isNum(view.preClose)) values.push(view.preClose);
    let low = values.length ? Math.min(...values) : 0;
    let high = values.length ? Math.max(...values) : 1;
    let span = high - low;
    if (span <= 1e-9) {
      span = Math.max(Math.abs(low) * 0.008, 0.008);
      low -= span;
      high += span;
    } else {
      const pad = span * 0.15;
      low -= pad;
      high += pad;
    }
    span = high - low;
    const priceDigits = span / 4 < 0.0009 ? 4 : 3;
    const geo = {
      mode: 'intraday',
      ctx,
      width,
      height,
      frame,
      priceLo: low,
      priceHi: high,
      priceDigits,
      preClose: view.preClose,
      lastPrice: view.lastPrice,
      lineColor: intradayTrendColor(view),
      points: [],
      ticks: [],
      volMax: Math.max(1, ...points.map((p) => (isNum(p.volumeLots) ? p.volumeLots : 0))),
      barWidth: Math.max(1.1, Math.min(2.8, ((frame.right - frame.left) / 240) * 0.68)),
    };
    geo.points = points.map((point, index) => {
      const x = frame.left + (point.slot / 240) * (frame.right - frame.left);
      return {
        ...point,
        index,
        x,
        y: priceToY(geo, point.price),
        avgY: isNum(point.avg) ? priceToY(geo, point.avg) : null,
      };
    });
    if (frame.compact) {
      geo.ticks = [
        { slot: 0, label: '09:30', align: 'left' },
        { slot: 120, label: '11:30/13:00', align: 'center' },
        { slot: 240, label: '15:00', align: 'right' },
      ];
    } else {
      geo.ticks = [
        { slot: 0, label: '09:30', align: 'left' },
        { slot: 60, label: '10:30', align: 'center' },
        { slot: 120, label: '11:30/13:00', align: 'center' },
        { slot: 180, label: '14:00', align: 'center' },
        { slot: 240, label: '15:00', align: 'right' },
      ];
    }
    geo.ticks = geo.ticks.map((tick) => ({
      ...tick,
      x: frame.left + (tick.slot / 240) * (frame.right - frame.left),
    }));
    return geo;
  }

  function buildDailyGeometry(view, ctx, width, height) {
    const frame = makeChartFrame(width, height);
    const points = view.points;
    let low = Infinity;
    let high = -Infinity;
    for (const point of points) {
      low = Math.min(low, point.low);
      high = Math.max(high, point.high);
      if (isNum(point.ma5)) {
        low = Math.min(low, point.ma5);
        high = Math.max(high, point.ma5);
      }
      if (isNum(point.ma20)) {
        low = Math.min(low, point.ma20);
        high = Math.max(high, point.ma20);
      }
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
    let span = high - low;
    if (span <= 1e-9) {
      span = Math.max(Math.abs(low) * 0.008, 0.008);
      low -= span / 2;
      high += span / 2;
    } else {
      const pad = span * 0.1;
      low -= pad;
      high += pad;
    }
    span = high - low;
    const priceDigits = span / 4 < 0.0009 ? 4 : 3;
    const step = (frame.right - frame.left) / Math.max(1, points.length);
    const barWidth = Math.max(1.2, Math.min(12, step * 0.62));
    const geo = {
      mode: 'daily',
      ctx,
      width,
      height,
      frame,
      priceLo: low,
      priceHi: high,
      priceDigits,
      points: [],
      ticks: [],
      volMax: Math.max(1, ...points.map((p) => (isNum(p.volumeLots) ? p.volumeLots : 0))),
      barWidth,
      step,
    };
    geo.points = points.map((point, index) => {
      const x = frame.left + (index + 0.5) * step;
      return {
        ...point,
        index,
        x,
        y: priceToY(geo, point.close),
        openY: priceToY(geo, point.open),
        closeY: priceToY(geo, point.close),
        highY: priceToY(geo, point.high),
        lowY: priceToY(geo, point.low),
        ma5Y: isNum(point.ma5) ? priceToY(geo, point.ma5) : null,
        ma20Y: isNum(point.ma20) ? priceToY(geo, point.ma20) : null,
      };
    });
    const count = Math.min(4, points.length);
    const used = new Set();
    for (let k = 0; k < count; k += 1) {
      const index = count === 1 ? 0 : Math.round((k * (points.length - 1)) / (count - 1));
      if (used.has(index)) continue;
      used.add(index);
      geo.ticks.push({
        x: geo.points[index].x,
        label: formatMMDD(points[index].date),
        align: k === 0 ? 'left' : k === count - 1 ? 'right' : 'center',
        index,
      });
    }
    return geo;
  }

  function drawChartAxes(geo) {
    const { ctx, frame } = geo;
    const axisFont = '500 10.5px "Bahnschrift", "Segoe UI", "Microsoft YaHei UI", sans-serif';
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.grid;
    for (let i = 0; i <= 4; i += 1) {
      const y = frame.top + ((frame.priceBottom - frame.top) * i) / 4;
      const lineY = Math.round(y) + 0.5;
      ctx.beginPath();
      ctx.moveTo(frame.left, lineY);
      ctx.lineTo(frame.right, lineY);
      ctx.stroke();
      const value = geo.priceHi - ((geo.priceHi - geo.priceLo) * i) / 4;
      ctx.font = axisFont;
      ctx.fillStyle = C.axis;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(value.toFixed(geo.priceDigits), frame.right + 8, y);
    }
    for (const tick of geo.ticks) {
      const lineX = Math.round(tick.x) + 0.5;
      ctx.beginPath();
      ctx.moveTo(lineX, frame.top);
      ctx.lineTo(lineX, frame.volBottom);
      ctx.stroke();
    }
    ctx.font = '500 10px "Microsoft YaHei UI", "PingFang SC", sans-serif';
    ctx.fillStyle = C.axis;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('成交量（手）', frame.left + 4, frame.volTop - 9);
    ctx.font = axisFont;
    for (const tick of geo.ticks) {
      ctx.fillStyle = C.axis;
      ctx.textAlign = tick.align;
      ctx.textBaseline = 'middle';
      const textX = tick.align === 'left' ? frame.left : tick.align === 'right' ? frame.right : tick.x;
      ctx.fillText(tick.label, textX, geo.height - 9);
    }
    ctx.restore();
  }

  function strokeGeoSeries(ctx, points, key, color, lineWidth) {
    let started = false;
    ctx.beginPath();
    for (const point of points) {
      const y = point[key];
      if (!isNum(y)) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(point.x, y);
        started = true;
      } else {
        ctx.lineTo(point.x, y);
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  function drawIntradayBase(geo) {
    drawChartAxes(geo);
    const { ctx, frame, points } = geo;
    if (points.length >= 2) {
      const gradient = ctx.createLinearGradient(0, frame.top, 0, frame.priceBottom);
      gradient.addColorStop(0, hexToRgba(geo.lineColor, 0.2));
      gradient.addColorStop(1, hexToRgba(geo.lineColor, 0));
      ctx.beginPath();
      ctx.moveTo(points[0].x, frame.priceBottom);
      for (const point of points) ctx.lineTo(point.x, point.y);
      ctx.lineTo(points[points.length - 1].x, frame.priceBottom);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
    }
    if (isNum(geo.preClose)) {
      const y = Math.round(priceToY(geo, geo.preClose)) + 0.5;
      ctx.save();
      ctx.strokeStyle = C.baseline;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(frame.left, y);
      ctx.lineTo(frame.right, y);
      ctx.stroke();
      ctx.restore();
    }
    strokeGeoSeries(ctx, points, 'avgY', C.avg, 1.35);
    if (points.length) {
      ctx.beginPath();
      for (let i = 0; i < points.length; i += 1) {
        if (i === 0) ctx.moveTo(points[i].x, points[i].y);
        else ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.strokeStyle = geo.lineColor;
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      const last = points[points.length - 1];
      ctx.fillStyle = C.paper;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = geo.lineColor;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      if (!isNum(point.volumeLots) || point.volumeLots <= 0) continue;
      const previous = i > 0 ? points[i - 1].price : geo.preClose;
      let color = C.flat;
      if (isNum(previous)) {
        if (point.price > previous + 1e-9) color = C.up;
        else if (point.price < previous - 1e-9) color = C.down;
      }
      const height = Math.min(1, point.volumeLots / geo.volMax) * (frame.volBottom - frame.volTop);
      if (height <= 0) continue;
      ctx.fillStyle = hexToRgba(color, 0.72);
      ctx.fillRect(point.x - geo.barWidth / 2, frame.volBottom - height, geo.barWidth, height);
    }
  }

  function drawDailyBase(geo) {
    drawChartAxes(geo);
    const { ctx, frame, points } = geo;
    for (const point of points) {
      const color = candleColor(point);
      if (isNum(point.volumeLots) && point.volumeLots > 0) {
        const height = Math.min(1, point.volumeLots / geo.volMax) * (frame.volBottom - frame.volTop);
        ctx.fillStyle = hexToRgba(color, 0.55);
        ctx.fillRect(point.x - geo.barWidth / 2, frame.volBottom - height, geo.barWidth, height);
      }
    }
    for (const point of points) {
      const color = candleColor(point);
      ctx.strokeStyle = color;
      ctx.lineWidth = points.length > 140 ? 1 : 1.2;
      ctx.beginPath();
      ctx.moveTo(point.x, point.highY);
      ctx.lineTo(point.x, point.lowY);
      ctx.stroke();
      const top = Math.min(point.openY, point.closeY);
      const height = Math.max(1, Math.abs(point.closeY - point.openY));
      ctx.fillStyle = color;
      ctx.fillRect(point.x - geo.barWidth / 2, top, geo.barWidth, height);
    }
    strokeGeoSeries(ctx, points, 'ma5Y', C.ma5, 1.35);
    strokeGeoSeries(ctx, points, 'ma20Y', C.ma20, 1.35);
  }

  function drawChartBase(geo) {
    const ctx = geo.ctx;
    ctx.save();
    if (geo.mode === 'daily') drawDailyBase(geo);
    else drawIntradayBase(geo);
    ctx.restore();
  }

  function drawChartHover(geo, index) {
    const point = geo.points[index];
    if (!point) return;
    const ctx = geo.ctx;
    const frame = geo.frame;
    ctx.save();
    ctx.strokeStyle = 'rgba(26, 57, 48, 0.38)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    const x = Math.round(point.x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, frame.top);
    ctx.lineTo(x, frame.volBottom);
    ctx.stroke();
    if (geo.mode === 'daily') {
      const y = Math.round(point.closeY) + 0.5;
      ctx.beginPath();
      ctx.moveTo(frame.left, y);
      ctx.lineTo(frame.right, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const dotY = geo.mode === 'daily' ? point.closeY : point.y;
    const color = geo.mode === 'daily' ? candleColor(point) : geo.lineColor;
    ctx.fillStyle = C.paper;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(point.x, dotY, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function redrawChartCanvas() {
    const geo = state.chartGeo;
    if (!geo) return;
    const ctx = geo.ctx;
    ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
    ctx.clearRect(0, 0, geo.width, geo.height);
    drawChartBase(geo);
    if (Number.isInteger(state.hoverIndex) && geo.points[state.hoverIndex]) {
      drawChartHover(geo, state.hoverIndex);
    }
  }

  function legendMarkup(swatchClass, color, label, value) {
    return `<span class="legend-item"><span class="legend-swatch${swatchClass ? ' ' + swatchClass : ''}" style="color:${color}"></span>${label} <span class="legend-value">${value}</span></span>`;
  }

  function renderChartLegend(view) {
    if (state.chartMode === 'intraday') {
      dom.chartLegend.innerHTML = [
        legendMarkup('is-dot', intradayTrendColor(view), '分时', fmtPrice(view.lastPrice)),
        legendMarkup('', C.avg, '均价', fmtPrice(view.lastAvg)),
        legendMarkup('is-dashed', C.baseline, '昨收', fmtPrice(view.preClose)),
      ].join('');
    } else {
      let ma5 = null;
      let ma20 = null;
      for (let i = view.points.length - 1; i >= 0; i -= 1) {
        if (ma5 == null && isNum(view.points[i].ma5)) ma5 = view.points[i].ma5;
        if (ma20 == null && isNum(view.points[i].ma20)) ma20 = view.points[i].ma20;
        if (ma5 != null && ma20 != null) break;
      }
      dom.chartLegend.innerHTML = [
        legendMarkup('', C.ma5, 'MA5', fmtPrice(ma5)),
        legendMarkup('', C.ma20, 'MA20', fmtPrice(ma20)),
      ].join('');
    }
  }

  function updateChartControls() {
    const isDaily = state.chartMode === 'daily';
    for (const [button, mode] of [[dom.tabIntraday, 'intraday'], [dom.tabDaily, 'daily']]) {
      const active = state.chartMode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
    dom.rangeSwitch.hidden = !isDaily;
    for (const button of dom.rangeSwitch.querySelectorAll('button[data-range]')) {
      const active = button.dataset.range === state.range;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function renderChart() {
    const width = dom.chartWrap.clientWidth;
    const height = dom.chartWrap.clientHeight;
    if (width <= 0 || height <= 0) return;
    state._chartW = width;
    state._chartH = height;
    const ctx = dom.chartCanvas.getContext('2d');
    if (!ctx) {
      dom.chartState.hidden = false;
      dom.chartState.textContent = '当前浏览器无法绘制走势图。';
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (dom.chartCanvas.width !== pixelWidth || dom.chartCanvas.height !== pixelHeight) {
      dom.chartCanvas.width = pixelWidth;
      dom.chartCanvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    state.hoverIndex = null;
    state.chartGeo = null;
    dom.chartTooltip.hidden = true;
    updateChartControls();
    const view = state.chartMode === 'daily' ? buildDailyView() : buildIntradayView();
    renderChartLegend(view);

    let emptyText = null;
    if (state.chartMode === 'intraday') {
      if (!state.snapshot) emptyText = state.error ? '分时行情暂时不可用，请稍后重试' : '正在载入分时走势…';
      else if (!view.points.length) emptyText = state.snapshot.trendsError ? '分时数据暂时不可用，稍后自动重试' : '暂无分时数据';
      const intradaySource = state.snapshot && state.snapshot.trends && state.snapshot.trends.source === 'tencent'
        ? '腾讯'
        : '东方财富';
      dom.chartCaption.textContent = `分时走势 · 数据来自${intradaySource}公开行情`;
      dom.chartCanvas.setAttribute('aria-label', `${currentFund().name}分时走势图`);
    } else {
      if (!state.kline) emptyText = state.klineError ? '历史行情暂时不可用，稍后自动重试' : '正在载入历史行情…';
      else if (!view.points.length) emptyText = '历史行情暂无数据';
      const sourceLabel = state.kline && state.kline.source === 'tencent' ? '腾讯' : '东方财富';
      dom.chartCaption.textContent = `日K · ${RANGE_CONFIG[state.range].label} · 前复权 · 数据来自${sourceLabel}公开行情`;
      dom.chartCanvas.setAttribute('aria-label', `${currentFund().name}日K线图，${RANGE_CONFIG[state.range].label}`);
    }
    if (emptyText) {
      dom.chartState.textContent = emptyText;
      dom.chartState.hidden = false;
      dom.chartCanvas.style.cursor = 'default';
      return;
    }
    dom.chartState.hidden = true;
    dom.chartCanvas.style.cursor = 'crosshair';
    const geo = state.chartMode === 'daily'
      ? buildDailyGeometry(view, ctx, width, height)
      : buildIntradayGeometry(view, ctx, width, height);
    if (!geo) {
      dom.chartState.hidden = false;
      dom.chartState.textContent = '暂无走势数据';
      return;
    }
    geo.dpr = dpr;
    state.chartGeo = geo;
    drawChartBase(geo);
  }

  function renderPerformance() {
    const items = state.kline && Array.isArray(state.kline.items) ? state.kline.items : [];
    const periods = [['近1周', 5], ['近1月', 20], ['近3月', 60], ['近1年', 250]];
    const cells = periods.map(([label, bars]) => {
      const cell = document.createElement('div');
      cell.className = 'perf-cell';
      const labelEl = document.createElement('span');
      labelEl.textContent = label;
      const valueEl = document.createElement('b');
      valueEl.textContent = '—';
      if (items.length > bars) {
        const start = items[items.length - 1 - bars];
        const end = items[items.length - 1];
        if (start && end && isNum(start.close) && isNum(end.close) && start.close > 0) {
          const pct = ((end.close - start.close) / start.close) * 100;
          valueEl.textContent = signedPct(pct, 2);
          const trend = trendOf(pct);
          if (trend !== 'flat') valueEl.className = trend;
        }
      }
      cell.append(labelEl, valueEl);
      return cell;
    });
    dom.perfGrid.replaceChildren(...cells);

    const recent = items.slice(-250);
    let low = Infinity;
    let high = -Infinity;
    for (const item of recent) {
      if (isNum(item.low)) low = Math.min(low, item.low);
      if (isNum(item.high)) high = Math.max(high, item.high);
    }
    const latest = items.length ? items[items.length - 1] : null;
    if (!recent.length || !Number.isFinite(low) || !Number.isFinite(high) || !latest || !isNum(latest.close)) {
      dom.yearPosText.textContent = '—';
      dom.yearLow.textContent = '—';
      dom.yearHigh.textContent = '—';
      dom.yearDot.style.left = '50%';
      dom.yearDot.style.opacity = '0.25';
      return;
    }
    const position = high > low
      ? Math.max(0, Math.min(100, ((latest.close - low) / (high - low)) * 100))
      : 50;
    dom.yearPosText.textContent = `位于区间 ${Math.round(position)}%`;
    dom.yearLow.textContent = fmtPrice(low);
    dom.yearHigh.textContent = fmtPrice(high);
    dom.yearDot.style.left = position.toFixed(1) + '%';
    dom.yearDot.style.opacity = '1';
  }

  function intradayTooltipHtml(point) {
    const trends = (state.snapshot && state.snapshot.trends) || {};
    const status = state.snapshot && state.snapshot.quote && state.snapshot.quote.quoteDate;
    const date = trends.date || status;
    const preClose = state.chartGeo ? state.chartGeo.preClose : null;
    let diff = null;
    let pct = null;
    if (isNum(preClose) && preClose > 0) {
      diff = point.price - preClose;
      pct = (diff / preClose) * 100;
    }
    const trend = trendOf(diff);
    return [
      `<div class="tt-head"><span>${escapeHtml(point.time)}</span><span>${escapeHtml(formatDateCN(date))}</span></div>`,
      `<div class="tt-row"><span>分时价</span><b class="${trend}">${fmtPrice(point.price)}</b></div>`,
      `<div class="tt-row"><span>均价</span><b>${fmtPrice(point.avg)}</b></div>`,
      `<div class="tt-row"><span>较昨收</span><b class="${trend}">${isNum(diff) ? `${signed(diff, 3)} ${signedPct(pct, 2)}` : '—'}</b></div>`,
      `<div class="tt-row"><span>成交量</span><b>${fmtVolumeLots(point.volumeLots)}</b></div>`,
      `<div class="tt-row"><span>成交额</span><b>${fmtAmount(point.amount)}</b></div>`,
    ].join('');
  }

  function dailyTooltipHtml(point) {
    const trend = trendOf(point.changePct);
    return [
      `<div class="tt-head"><span>${escapeHtml(point.date)}</span><span>前复权</span></div>`,
      '<div class="tt-grid">',
      `<div class="tt-row"><span>开</span><b>${fmtPrice(point.open)}</b></div>`,
      `<div class="tt-row"><span>高</span><b>${fmtPrice(point.high)}</b></div>`,
      `<div class="tt-row"><span>低</span><b>${fmtPrice(point.low)}</b></div>`,
      `<div class="tt-row"><span>收</span><b class="${trend}">${fmtPrice(point.close)}</b></div>`,
      '</div>',
      `<div class="tt-row"><span>涨跌幅</span><b class="${trend}">${signedPct(point.changePct, 2)}</b></div>`,
      `<div class="tt-row"><span>成交量</span><b>${fmtVolumeLots(point.volumeLots)}</b></div>`,
      `<div class="tt-row"><span>成交额</span><b>${fmtAmount(point.amount)}</b></div>`,
    ].join('');
  }

  function showChartTooltip(index, pointerX, pointerY) {
    const geo = state.chartGeo;
    if (!geo) return;
    const point = geo.points[index];
    if (!point) return;
    dom.chartTooltip.innerHTML = geo.mode === 'daily' ? dailyTooltipHtml(point) : intradayTooltipHtml(point);
    dom.chartTooltip.hidden = false;
    const tipWidth = dom.chartTooltip.offsetWidth;
    const tipHeight = dom.chartTooltip.offsetHeight;
    let left = point.x + 16;
    if (left + tipWidth > geo.width - 8) left = point.x - tipWidth - 16;
    left = Math.max(8, Math.min(geo.width - tipWidth - 8, left));
    let top = pointerY - tipHeight - 18;
    if (top < 8) top = pointerY + 18;
    top = Math.max(8, Math.min(geo.height - tipHeight - 8, top));
    dom.chartTooltip.style.left = `${Math.round(left)}px`;
    dom.chartTooltip.style.top = `${Math.round(top)}px`;
  }

  function hideChartHover() {
    if (state.hoverIndex === null && dom.chartTooltip.hidden) return;
    state.hoverIndex = null;
    dom.chartTooltip.hidden = true;
    redrawChartCanvas();
  }

  function updateChartHover(event) {
    const geo = state.chartGeo;
    if (!geo || !geo.points.length) {
      hideChartHover();
      return;
    }
    const rect = dom.chartCanvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const frame = geo.frame;
    if (px < frame.left - 4 || px > frame.right + 4 || py < frame.top - 4 || py > frame.volBottom + 4) {
      hideChartHover();
      return;
    }
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < geo.points.length; i += 1) {
      const dist = Math.abs(geo.points[i].x - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    if (state.hoverIndex !== best) {
      state.hoverIndex = best;
      redrawChartCanvas();
    }
    showChartTooltip(best, px, py);
  }

  function requestChartResize() {
    if (chartResizeRaf) return;
    chartResizeRaf = requestAnimationFrame(() => {
      chartResizeRaf = 0;
      if (dom.chartWrap.clientWidth !== state._chartW || dom.chartWrap.clientHeight !== state._chartH) {
        renderChart();
      }
    });
  }

  // ======================================================================
  // 数据获取、刷新调度与初始化
  // ======================================================================

  async function fetchJSON(url, timeoutMs = 10000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetch(url, { cache: 'no-store', signal: controller.signal });
      } catch (error) {
        if (error && error.name === 'AbortError') throw new Error('请求超时');
        throw new Error('无法连接本地行情服务');
      }
      let data = null;
      try {
        data = await response.json();
      } catch (_) {
        data = null;
      }
      if (!response.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || `行情服务返回错误（${response.status}）`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  // 本机 Python 后端使用同源 /api；部署到静态 HTTPS 主机（或局域网地址）后，
  // 自动切换到 client-data.js 的腾讯公开接口直连，无需依赖电脑常开。
  const CLIENT_DATA_MODE = (() => {
    const forceClient = new URLSearchParams(location.search).get('data') === 'client';
    if (forceClient) return true;
    if (!window.HLMClientData) return false;
    return !['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
  })();

  function requestSnapshot(code) {
    if (CLIENT_DATA_MODE) return window.HLMClientData.fetchSnapshot(code);
    return fetchJSON(`/api/snapshot?code=${encodeURIComponent(code)}`);
  }

  function requestKline(code) {
    if (CLIENT_DATA_MODE) return window.HLMClientData.fetchKline(code, 320);
    return fetchJSON(`/api/kline?code=${encodeURIComponent(code)}&limit=320`);
  }

  function prepareKline(data) {
    const items = Array.isArray(data.items)
      ? data.items
          .filter((item) => item && typeof item.date === 'string'
            && isNum(item.open) && isNum(item.close) && isNum(item.high) && isNum(item.low))
          .map((item) => ({
            ...item,
            volumeLots: isNum(item.volumeLots) ? item.volumeLots : 0,
            amount: isNum(item.amount) ? item.amount : null,
            changePct: isNum(item.changePct) ? item.changePct : null,
          }))
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];
    return { ...data, items };
  }

  async function refreshAll() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    const seq = ++state.fetchSeq;
    const code = state.code;
    state.fetching = true;
    state.lastAttempt = Date.now();
    dom.refreshBtn.classList.add('is-loading');
    dom.refreshBtn.setAttribute('aria-busy', 'true');
    const prevSnapshot = state.snapshot;
    const prevPrice = prevSnapshot && prevSnapshot.quote ? prevSnapshot.quote.price : null;
    const needKline = isKlineDue();
    const snapshotPromise = requestSnapshot(code);
    const klinePromise = needKline
      ? requestKline(code).then(
          (data) => ({ ok: true, data }),
          (error) => ({ ok: false, error })
        )
      : null;
    try {
      try {
        const snapshot = await snapshotPromise;
        if (seq !== state.fetchSeq) return;
        if (!snapshot.quote) throw new Error('行情数据不完整');
        state.snapshot = snapshot;
        state.lastSuccess = Date.now();
        clearError();
        renderSnapshot(prevPrice);
        evaluateAlerts(snapshot.quote);
        renderDropAlertState();
        updateDocumentTitle();
        updateMarketStatus();
        renderChart();
      } catch (error) {
        if (seq !== state.fetchSeq) return;
        const message = error && error.message ? error.message : '网络异常';
        showError(`行情刷新失败：${message}。${state.snapshot ? '当前保留上次数据，稍后自动重试。' : '稍后自动重试。'}`);
        if (!state.snapshot) {
          renderSnapshot(prevPrice);
          renderChart();
          updateDocumentTitle();
        }
      }
      if (klinePromise) {
        const result = await klinePromise;
        if (seq !== state.fetchSeq) return;
        state.klineAt = Date.now();
        if (result.ok) {
          const clean = prepareKline(result.data);
          if (clean.items.length) {
            state.kline = clean;
            state.klineError = null;
          } else {
            state.klineError = '历史行情暂无数据';
          }
        } else {
          state.klineError = result.error && result.error.message ? result.error.message : '历史行情暂时不可用';
        }
        renderPerformance();
        renderChart();
      }
    } catch (error) {
      if (seq === state.fetchSeq) {
        const message = error && error.message ? error.message : '未知错误';
        showError(`刷新行情时发生错误：${message}。稍后自动重试。`);
        renderChart();
        updateDocumentTitle();
      }
    } finally {
      if (seq === state.fetchSeq) {
        state.fetching = false;
        dom.refreshBtn.classList.remove('is-loading');
        dom.refreshBtn.removeAttribute('aria-busy');
        updateMarketStatus();
        scheduleNext();
      }
    }
  }

  function scheduleNext() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    if (state.fetching) return;
    let delay;
    if (state.error) delay = 10000;
    else if (state.klineError && !state.kline) delay = 15000;
    else if (state.isLive) delay = state.refreshSec * 1000;
    else delay = 60000;
    state.timer = setTimeout(() => {
      state.timer = null;
      refreshAll();
    }, delay);
  }

  async function loadFunds() {
    if (CLIENT_DATA_MODE) {
      state.funds = DEFAULT_FUNDS.map((fund) => ({ ...fund }));
      if (!state.funds.some((fund) => fund.code === state.code)) {
        state.code = state.funds[0].code;
        writeStore(KEYS.code, state.code);
      }
      return;
    }
    let funds = null;
    try {
      const data = await fetchJSON('/api/funds', 5000);
      if (Array.isArray(data.funds)) {
        funds = data.funds.filter((fund) => fund && typeof fund.code === 'string').map((fund) => ({ ...fund }));
      }
    } catch (_) {
      funds = null;
    }
    if (!funds || !funds.length) funds = DEFAULT_FUNDS.map((fund) => ({ ...fund }));
    state.funds = funds;
    if (!funds.some((fund) => fund.code === state.code)) {
      state.code = funds[0].code;
      writeStore(KEYS.code, state.code);
    }
  }

  function setChartMode(mode) {
    if ((mode !== 'intraday' && mode !== 'daily') || state.chartMode === mode) return;
    state.chartMode = mode;
    writeStore(KEYS.mode, mode);
    state.hoverIndex = null;
    dom.chartTooltip.hidden = true;
    updateChartControls();
    renderChart();
    if (mode === 'daily' && isKlineDue() && !state.fetching) refreshAll();
  }

  function setRange(range) {
    if (!RANGE_KEYS.includes(range) || state.range === range) return;
    state.range = range;
    writeStore(KEYS.range, range);
    state.hoverIndex = null;
    dom.chartTooltip.hidden = true;
    updateChartControls();
    renderChart();
  }

  function bindEvents() {
    dom.refreshBtn.addEventListener('click', () => {
      if (!state.fetching) refreshAll();
    });
    dom.retryBtn.addEventListener('click', () => {
      if (!state.fetching) refreshAll();
    });
    dom.refreshSelect.addEventListener('change', () => {
      const seconds = Number(dom.refreshSelect.value);
      if (!REFRESH_CHOICES.includes(seconds)) return;
      state.refreshSec = seconds;
      writeStore(KEYS.refresh, String(seconds));
      scheduleNext();
    });
    dom.tabIntraday.addEventListener('click', () => setChartMode('intraday'));
    dom.tabDaily.addEventListener('click', () => setChartMode('daily'));
    dom.rangeSwitch.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-range]');
      if (button) setRange(button.dataset.range);
    });
    dom.saveAlerts.addEventListener('click', saveAlertSettings);
    dom.clearAlerts.addEventListener('click', clearAlertSettings);
    dom.notifyBtn.addEventListener('click', requestNotify);
    dom.dropAlertEnabled.addEventListener('change', changeDropAlertEnabled);
    dom.dropAlertThreshold.addEventListener('change', commitDropThreshold);
    dom.dropAlertThreshold.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        dom.dropAlertThreshold.blur();
      }
    });
    for (const input of [dom.upperInput, dom.lowerInput]) {
      input.addEventListener('input', () => {
        if (dom.alertHint.classList.contains('is-error')) setAlertHint('');
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          saveAlertSettings();
        }
      });
    }
    dom.fundTabs.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const tabs = [...dom.fundTabs.querySelectorAll('.fund-tab')];
      const at = tabs.indexOf(document.activeElement);
      if (at < 0) return;
      event.preventDefault();
      const next = (at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      const button = tabs[next];
      selectFund(button.dataset.code);
      button.focus();
    });
    dom.chartCanvas.addEventListener('pointermove', updateChartHover);
    dom.chartCanvas.addEventListener('pointerleave', hideChartHover);
    dom.chartCanvas.addEventListener('pointercancel', hideChartHover);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !state.fetching && Date.now() - state.lastAttempt > 1500) refreshAll();
    });
    window.addEventListener('online', () => {
      if (!state.fetching) refreshAll();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideChartHover();
    });
    if ('ResizeObserver' in window) {
      new ResizeObserver(requestChartResize).observe(dom.chartWrap);
    } else {
      window.addEventListener('resize', requestChartResize);
    }
  }

  async function init() {
    bindEvents();
    const options = REFRESH_CHOICES.map((seconds) => {
      const option = document.createElement('option');
      option.value = String(seconds);
      option.textContent = `每 ${seconds} 秒`;
      return option;
    });
    dom.refreshSelect.replaceChildren(...options);
    dom.refreshSelect.value = String(state.refreshSec);
    state.funds = DEFAULT_FUNDS.map((fund) => ({ ...fund }));
    await loadFunds();
    buildFundTabs();
    renderFundHeader();
    syncAlertInputs();
    renderAlertState();
    renderNotifyButton();
    updateChartControls();
    renderPerformance();
    updateMarketStatus();
    updateDocumentTitle();
    renderChart();
    refreshAll();
  }

  init().catch((error) => {
    const message = error && error.message ? error.message : '未知错误';
    dom.errorText.textContent = `页面初始化失败：${message}。请刷新页面重试。`;
    dom.errorBanner.hidden = false;
    dom.chartState.hidden = false;
    dom.chartState.textContent = '页面初始化失败，请刷新后重试。';
  });
})();
