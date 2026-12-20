(() => {
  'use strict';

  // ======================================================================
  // 纯静态部署模式的数据层
  // 直接读取腾讯公开行情接口，并把返回内容整理成与 server.py 相同的结构。
  // 仅在非本机后端地址（或 ?data=client）下由 app.js 使用。
  // ======================================================================

  const FUNDS = {
    '515450': {
      code: '515450',
      market: 1,
      name: '南方标普红利低波50ETF',
      shortName: '红利低波50ETF',
      exchange: '上交所 · ETF',
      style: '大盘 · 红利低波',
      desc: '跟踪标普中国A股大盘红利低波50指数，兼顾高股息与低波动。',
    },
    '515480': {
      code: '515480',
      market: 1,
      name: '南方中证红利低波100ETF',
      shortName: '红利低波100ETF',
      exchange: '上交所 · ETF',
      style: '中证 · 红利低波',
      desc: '跟踪中证红利低波动100指数，覆盖100只高股息、低波动股票。',
    },
  };

  function isNum(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function round(value, digits) {
    return isNum(value) ? Number(value.toFixed(digits)) : null;
  }

  function symbolOf(code) {
    const meta = FUNDS[code];
    if (!meta) throw new Error('不支持的基金代码');
    return (meta.market === 1 ? 'sh' : 'sz') + code;
  }

  async function fetchChecked(url, options = {}) {
    const { timeoutMs = 8000, kind = 'json' } = options;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetch(url, {
          cache: 'no-store',
          credentials: 'omit',
          signal: controller.signal,
        });
      } catch (error) {
        if (error && error.name === 'AbortError') {
          throw new Error('请求超时，请检查网络后重试');
        }
        throw new Error('无法连接行情服务，请检查网络后重试');
      }
      if (!response.ok) {
        throw new Error(`行情服务返回错误（${response.status}）`);
      }
      try {
        if (kind === 'arrayBuffer') return await response.arrayBuffer();
        return await response.json();
      } catch (_) {
        throw new Error('行情服务返回了无法解析的数据');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  function parseQuoteTime(stamp) {
    const text = String(stamp || '').trim();
    if (!/^\d{14}/.test(text)) {
      return { quoteTime: null, quoteDate: null, quoteClock: null };
    }
    const year = text.slice(0, 4);
    const month = text.slice(4, 6);
    const day = text.slice(6, 8);
    const hour = text.slice(8, 10);
    const minute = text.slice(10, 12);
    const second = text.slice(12, 14);
    return {
      quoteTime: `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`,
      quoteDate: `${year}-${month}-${day}`,
      quoteClock: `${hour}:${minute}`,
    };
  }

  async function fetchQuote(code) {
    const meta = FUNDS[code];
    const symbol = symbolOf(code);
    const raw = await fetchChecked(`https://qt.gtimg.cn/q=${symbol}`, {
      timeoutMs: 6500,
      kind: 'arrayBuffer',
    });
    let text;
    try {
      text = new TextDecoder('gbk').decode(raw);
    } catch (_) {
      text = new TextDecoder('utf-8').decode(raw);
    }
    const marker = `v_${symbol}="`;
    const start = text.indexOf(marker);
    if (start < 0) throw new Error('腾讯报价未返回该基金的数据');
    const valueStart = start + marker.length;
    const valueEnd = text.indexOf('"', valueStart);
    if (valueEnd < 0) throw new Error('腾讯报价返回内容不完整');
    const fields = text.slice(valueStart, valueEnd).split('~');
    if (fields.length < 58) throw new Error('腾讯报价字段不完整');

    const field = (index) => num(fields[index]);
    const price = field(3);
    const prevClose = field(4);
    if (!isNum(price) || !isNum(prevClose)) {
      throw new Error('腾讯报价缺少最新价或昨收价');
    }

    let amountWan = field(57);
    if (!isNum(amountWan) || amountWan <= 0) amountWan = field(37);
    const amount = isNum(amountWan) ? round(amountWan * 10000, 2) : null;
    let volume = field(36);
    if (!isNum(volume)) volume = field(6);
    const times = parseQuoteTime(fields[30]);

    return {
      code,
      name: meta.name,
      exchangeName: meta.shortName,
      price: round(price, 5),
      open: round(field(5), 5),
      high: round(field(33), 5),
      low: round(field(34), 5),
      prevClose: round(prevClose, 5),
      change: round(field(31), 5),
      changePct: round(field(32), 4),
      amplitude: round(field(43), 4),
      turnoverRate: round(field(38), 4),
      volumeRatio: round(field(49), 4),
      volumeLots: isNum(volume) ? Math.trunc(volume) : null,
      amount,
      marketCap: null,
      ...times,
      source: 'tencent',
    };
  }

  async function fetchTrends(code) {
    const symbol = symbolOf(code);
    const url = `https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${symbol}`;
    const payload = await fetchChecked(url, { timeoutMs: 7500 });
    if (!payload || (payload.code !== 0 && payload.code !== '0')) {
      throw new Error('腾讯分时接口返回异常');
    }
    const block = (payload.data || {})[symbol];
    const inner = block && block.data;
    if (!block || !inner || !Array.isArray(inner.data)) {
      throw new Error('腾讯分时数据为空');
    }

    const dateText = String(inner.date || '').trim();
    const tradeDate = /^\d{8}$/.test(dateText)
      ? `${dateText.slice(0, 4)}-${dateText.slice(4, 6)}-${dateText.slice(6, 8)}`
      : (dateText || null);

    let prevClose = num(block.qt && block.qt[symbol] && block.qt[symbol][4]);
    const points = [];
    let prevVolume = null;
    let prevAmount = null;

    for (const row of inner.data) {
      const parts = String(row).split(/\s+/);
      if (parts.length < 4) continue;
      const stamp = parts[0].trim();
      if (!/^\d{4}$/.test(stamp)) continue;
      const minutes = Number(stamp.slice(0, 2)) * 60 + Number(stamp.slice(2, 4));
      // A 股连续竞价时段；剔除 15:06–15:30 的盘后固定价格交易
      if (!((minutes >= 570 && minutes <= 690) || (minutes >= 780 && minutes <= 900))) continue;
      const price = num(parts[1]);
      const cumVolume = num(parts[2]);
      const cumAmount = num(parts[3]);
      if (!isNum(price) || !isNum(cumVolume) || !isNum(cumAmount)) continue;
      const minuteVolume = Math.max(0, prevVolume === null ? cumVolume : cumVolume - prevVolume);
      const minuteAmount = Math.max(0, prevAmount === null ? cumAmount : cumAmount - prevAmount);
      prevVolume = cumVolume;
      prevAmount = cumAmount;
      // 腾讯多一个 13:00 无量占位点，跳过以与东财及图表时段对齐
      if (stamp === '1300' && minuteVolume <= 0) continue;
      const avg = cumVolume > 0 ? cumAmount / (cumVolume * 100) : price;
      points.push({
        time: `${stamp.slice(0, 2)}:${stamp.slice(2, 4)}`,
        price: round(price, 5),
        avg: round(avg, 5),
        volumeLots: Math.round(minuteVolume),
        amount: round(minuteAmount, 2),
      });
    }
    if (!points.length) throw new Error('腾讯分时没有有效的交易时段数据');
    return {
      code,
      date: tradeDate,
      preClose: round(prevClose, 5),
      total: points.length,
      points,
      source: 'tencent',
    };
  }

  async function fetchKline(code, limit = 320) {
    const symbol = symbolOf(code);
    const safeLimit = Math.max(20, Math.min(Number(limit) || 320, 500));
    const url = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?'
      + `param=${symbol},day,,,${safeLimit},qfq`;
    const payload = await fetchChecked(url, { timeoutMs: 9000 });
    if (!payload || (payload.code !== 0 && payload.code !== '0')) {
      throw new Error('腾讯历史行情接口返回异常');
    }
    const block = (payload.data || {})[symbol];
    if (!block) throw new Error('腾讯历史行情未返回该基金的数据');
    // 有除权记录的基金返回 qfqday；没有复权事件时腾讯只返回 day
    const rows = Array.isArray(block.qfqday) ? block.qfqday : block.day;
    if (!Array.isArray(rows)) throw new Error('腾讯历史行情数据为空');

    const items = [];
    let prevClose = null;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const dateText = String(row[0]).trim();
      const openPx = round(num(row[1]), 5);
      const closePx = round(num(row[2]), 5);
      const highPx = round(num(row[3]), 5);
      const lowPx = round(num(row[4]), 5);
      const volumeLots = num(row[5]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)
        || !isNum(openPx) || !isNum(closePx) || !isNum(highPx) || !isNum(lowPx) || !isNum(volumeLots)) {
        continue;
      }
      let change = null;
      let changePct = null;
      let amplitude = null;
      if (isNum(prevClose) && prevClose > 0) {
        change = round(closePx - prevClose, 5);
        changePct = round((change / prevClose) * 100, 4);
        amplitude = round(((highPx - lowPx) / prevClose) * 100, 4);
      }
      items.push({
        date: dateText,
        open: openPx,
        close: closePx,
        high: highPx,
        low: lowPx,
        volumeLots,
        amount: null,
        amplitude,
        changePct,
        change,
        turnoverRate: null,
      });
      prevClose = closePx;
    }
    if (!items.length) throw new Error('腾讯历史行情没有有效的日线数据');
    items.sort((a, b) => a.date.localeCompare(b.date));
    return {
      ok: true,
      code,
      adjust: 'qfq',
      source: 'tencent',
      total: items.length,
      items: items.slice(-safeLimit),
      stale: false,
      serverTime: new Date().toISOString(),
    };
  }

  async function fetchSnapshot(code) {
    const meta = FUNDS[code];
    if (!meta) throw new Error('不支持的基金代码');
    const [quoteResult, trendsResult] = await Promise.allSettled([
      fetchQuote(code),
      fetchTrends(code),
    ]);
    if (quoteResult.status !== 'fulfilled') {
      const reason = quoteResult.reason;
      throw new Error(reason && reason.message ? reason.message : '实时行情暂时不可用，请稍后重试');
    }
    const quote = quoteResult.value;
    let trends;
    let trendsError = null;
    if (trendsResult.status === 'fulfilled') {
      trends = trendsResult.value;
      if (!isNum(trends.preClose)) trends.preClose = round(quote.prevClose, 5);
    } else {
      const reason = trendsResult.reason;
      trendsError = reason && reason.message ? reason.message : '分时行情暂时不可用';
      trends = {
        code,
        date: null,
        preClose: quote.prevClose,
        total: 0,
        points: [],
      };
    }
    return {
      ok: true,
      fund: meta,
      quote,
      trends,
      stale: false,
      trendsError,
      serverTime: new Date().toISOString(),
    };
  }

  window.HLMClientData = Object.freeze({ fetchSnapshot, fetchKline });
})();
