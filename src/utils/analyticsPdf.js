const escapeHtml = value => String(value ?? '—').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const money = value => {
  const amount = Number(value) || 0;
  return (amount < 0 ? '-$' : '$') + Math.abs(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const marketDate = unix => {
  const value = Number(unix);
  const seconds = Math.abs(value) > 1e12 ? value / 1000 : value;
  return new Date((seconds + 3 * 3600) * 1000);
};
const dateKey = unix => {
  const d = marketDate(unix);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};
const dateLabel = key => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};
const timeLabel = unix => unix ? marketDate(unix).toLocaleString(undefined, { timeZone: 'UTC', month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const duration = trade => {
  const seconds = Math.max(0, Number(trade.closeTime) - Number(trade.openTime));
  if (!Number.isFinite(seconds)) return '—';
  const days = Math.floor(seconds / 86400), hours = Math.floor(seconds % 86400 / 3600), minutes = Math.floor(seconds % 3600 / 60), secs = Math.floor(seconds % 60);
  return days ? `${days}d ${hours}h ${minutes}m` : hours ? `${hours}h ${minutes}m ${secs}s` : minutes ? `${minutes}m ${secs}s` : `${secs}s`;
};
const percent = value => `${(Number(value) || 0).toFixed(2)}%`;


function buildCurveSvg(curve) {
  const width=1100,height=330,left=76,right=24,top=48,bottom=52;
  const values=curve.map(point=>Number(point.pnl)||0);
  if(!values.length)return '<div class="empty">No closed trades yet — the equity curve will appear after trades are closed.</div>';
  const equityValues=curve.map(point=>Number(point.pnl)||0);
  const min=Math.min(0,...values),max=Math.max(0,...values),span=Math.max(max-min,1);
  const x=i=>left+(curve.length===1?(width-left-right)/2:i/(curve.length-1)*(width-left-right));
  const y=v=>top+(max-v)/span*(height-top-bottom);
  const makePath=coords=>{
    if(!coords.length)return '';
    let path='M '+coords[0].x.toFixed(1)+' '+coords[0].y.toFixed(1);
    for(let i=0;i<coords.length-1;i++){
      const p0=coords[Math.max(0,i-1)],p1=coords[i],p2=coords[i+1],p3=coords[Math.min(coords.length-1,i+2)];
      const c1x=p1.x+(p2.x-p0.x)/6,c1y=p1.y+(p2.y-p0.y)/6,c2x=p2.x-(p3.x-p1.x)/6,c2y=p2.y-(p3.y-p1.y)/6;
      path+=' C '+c1x.toFixed(1)+' '+c1y.toFixed(1)+', '+c2x.toFixed(1)+' '+c2y.toFixed(1)+', '+p2.x.toFixed(1)+' '+p2.y.toFixed(1);
    }
    return path;
  };
  const coords=curve.map((point,i)=>({x:x(i),y:y(Number(point.pnl)||0)}));
  const linePath=makePath(coords);
  const areaBottom=height-bottom;
  const areaPath=linePath+' L '+coords[coords.length-1].x.toFixed(1)+' '+areaBottom+' L '+coords[0].x.toFixed(1)+' '+areaBottom+' Z';

  let peak=equityValues[0],peakIndex=0,worst=null;
  equityValues.forEach((value,index)=>{if(value>peak){peak=value;peakIndex=index;}const depth=peak-value;if(!worst||depth>worst.depth)worst={depth,peakIndex,troughIndex:index,peak};});
  let recoveryIndex=worst?.troughIndex??0;
  while(recoveryIndex<equityValues.length-1&&equityValues[recoveryIndex]<(worst?.peak??0))recoveryIndex++;
  const ddStart=worst?.peakIndex??0,ddEnd=recoveryIndex,ddPoints=coords.slice(ddStart,ddEnd+1);
  const ddRect=worst?.depth>0&&ddEnd>ddStart ? { x: coords[ddStart].x, width: Math.max(0, coords[ddEnd].x-coords[ddStart].x) } : null;
  const startTime=Number(curve[ddStart]?.timestamp||0),endTime=Number(curve[ddEnd]?.timestamp||curve[curve.length-1]?.timestamp||0),elapsedSeconds=Math.max(0,endTime-startTime);
  const elapsed=elapsedSeconds>=86400?Math.floor(elapsedSeconds/86400)+'d '+Math.floor(elapsedSeconds%86400/3600)+'h':elapsedSeconds>=3600?Math.floor(elapsedSeconds/3600)+'h '+Math.floor(elapsedSeconds%3600/60)+'m':Math.floor(elapsedSeconds/60)+'m';
  const ticks=Array.from({length:5},(_,i)=>min+(max-min)*i/4);
  const grid=ticks.map(value=>{const yy=y(value);return '<line x1="'+left+'" y1="'+yy+'" x2="'+(width-right)+'" y2="'+yy+'" stroke="#dbe4f0" stroke-dasharray="4 5"/><text x="'+(left-10)+'" y="'+(yy+4)+'" text-anchor="end" fill="#64748b" font-size="12">'+money(value)+'</text>';}).join('');
  const labels=curve.map((point,index)=>({point,index})).filter(({index})=>curve.length<=12||index%Math.ceil(curve.length/10)===0||index===curve.length-1);
  const xLabels=labels.map(({point,index})=>'<text x="'+x(index)+'" y="'+(height-18)+'" text-anchor="middle" fill="#929db0" font-size="10">'+escapeHtml(point.label||point.date?.slice(5)||'')+'</text>').join('');
  // The drawdown badge is rendered as normal HTML above the SVG, never
  // inside the plotting coordinate system where it could cover the curve.
  const ddAnnotation=ddRect?'<rect x="'+ddRect.x+'" y="'+top+'" width="'+ddRect.width+'" height="'+(height-top-bottom)+'" fill="url(#drawdownFill)" stroke="none"/>':'';
  const legend='<g transform="translate('+(left+10)+',14)"><line x1="0" y1="0" x2="22" y2="0" stroke="#2563eb" stroke-width="3"/><text x="28" y="4" fill="#334155" font-size="10">Strategy equity</text></g>';
  return '<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Trade-by-trade strategy equity curve"><defs><linearGradient id="equityBlueFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2563eb" stop-opacity=".34"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".08"/></linearGradient><linearGradient id="drawdownFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#B86B73" stop-opacity=".20"/><stop offset="100%" stop-color="#B86B73" stop-opacity=".18"/></linearGradient></defs>'+legend+grid+ddAnnotation+'<path d="'+areaPath+'" fill="url(#equityBlueFill)" stroke="none"/><path d="'+linePath+'" fill="none" stroke="#2563eb" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'+coords.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="2.5" fill="#2563eb"/>').join('')+xLabels+'</svg>';
}

function buildCurveDrawdownLabel(curve) {
  if (!curve?.length) return '';
  const values=curve.map(point=>Number(point.pnl)||0);
  let peak=values[0],peakIndex=0,worst=null;
  values.forEach((value,index)=>{
    if(value>peak){peak=value;peakIndex=index;}
    const depth=peak-value;
    if(!worst||depth>worst.depth)worst={depth,peakIndex,troughIndex:index,peak};
  });
  if(!worst||worst.depth<=0)return '';
  let recoveryIndex=worst.troughIndex;
  while(recoveryIndex<values.length-1&&values[recoveryIndex]<worst.peak)recoveryIndex++;
  const startTime=Number(curve[worst.peakIndex]?.timestamp||0);
  const endTime=Number(curve[recoveryIndex]?.timestamp||curve[curve.length-1]?.timestamp||0);
  const seconds=Math.max(0,endTime-startTime);
  const elapsed=seconds>=86400?Math.floor(seconds/86400)+'d '+Math.floor(seconds%86400/3600)+'h':seconds>=3600?Math.floor(seconds/3600)+'h '+Math.floor(seconds%3600/60)+'m':Math.floor(seconds/60)+'m';
  return '<span class="curve-dd-badge">Max DD '+money(worst.depth)+' · '+elapsed+'</span>';
}

function buildCalendar(dailyEntries, cellWidthMm = 23, cellHeightMm = 13) {
  if (!dailyEntries.length) return '<div class="empty">No trading days to display.</div>';
  const daily = Object.fromEntries(dailyEntries.map(([key, value]) => [key, value]));
  const first = new Date(dailyEntries[0][0] + 'T12:00:00Z');
  const last = new Date(dailyEntries[dailyEntries.length - 1][0] + 'T12:00:00Z');
  const months = [];
  const cursor = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
  const end = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), 1));
  while (cursor <= end) {
    const year = cursor.getUTCFullYear(), month = cursor.getUTCMonth();
    const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const monthKey = year + '-' + String(month + 1).padStart(2, '0') + '-';
    const monthEntries = dailyEntries.filter(([key]) => key.startsWith(monthKey));
    const monthPnl = monthEntries.reduce((sum, [, value]) => sum + (Number(value.pnl) || 0), 0);
    const monthTrades = monthEntries.reduce((sum, [, value]) => sum + (Number(value.trades) || 0), 0);
    const activeDays = monthEntries.filter(([, value]) => Number(value.trades) > 0).length;
    const cells = [];
    const weekSummaries = [];

    // Match the Analytics page's fixed six-row calendar grid.
    for (let week = 0; week < 6; week++) {
      const weekItems = [];
      for (let weekday = 0; weekday < 7; weekday++) {
        const day = week * 7 + weekday - firstWeekday + 1;
        if (day < 1 || day > days) {
          cells.push('<div class="calendar-day blank"></div>');
          continue;
        }
        const key = monthKey + String(day).padStart(2, '0');
        const item = daily[key];
        const pnl = Number(item?.pnl) || 0;
        const trades = Number(item?.trades) || 0;
        const cls = trades > 0 ? (pnl > 0 ? 'positive' : pnl < 0 ? 'negative' : 'flat') : 'inactive';
        cells.push('<div class="calendar-day ' + cls + '"><span class="day-number">' + day + '</span>' +
          (trades > 0 ? '<b class="day-pnl ' + (pnl > 0 ? 'gain' : pnl < 0 ? 'loss' : '') + '">' +
            (pnl > 0 ? '+' : pnl < 0 ? '-' : '') + money(Math.abs(pnl)) +
            '</b><small>' + trades + ' trades</small>' : '') + '</div>');
        if (item && trades > 0) weekItems.push(item);
      }
      const weekPnl = weekItems.reduce((sum, item) => sum + (Number(item.pnl) || 0), 0);
      const weekTrades = weekItems.reduce((sum, item) => sum + (Number(item.trades) || 0), 0);
      const weekDays = weekItems.length;
      weekSummaries.push('<div class="week-item"><small>Week ' + (week + 1) + '</small><b class="' +
        (weekPnl > 0 ? 'gain' : weekPnl < 0 ? 'loss' : '') + '">' +
        (weekPnl > 0 ? '+' : weekPnl < 0 ? '-' : '') + money(Math.abs(weekPnl)) +
        '</b><span>' + weekTrades + ' trades · ' + weekDays + ' days</span></div>');
    }

    const weekdayHeader = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
      .map(day => '<div class="calendar-weekday">' + day + '</div>').join('');
    months.push('<section class="month-card">' +
      '<div class="month-heading"><h3>' + cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) +
      '</h3><span class="month-stats-label">Monthly stats:</span><b class="' + (monthPnl >= 0 ? 'gain' : 'loss') + '">' +
      (monthPnl > 0 ? '+' : monthPnl < 0 ? '-' : '') + money(Math.abs(monthPnl)) +
      '</b><span class="active-days">' + activeDays + ' days</span></div>' +
      '<div class="month-content" style="--calendar-cell-width:' + cellWidthMm + 'mm;--calendar-cell-height:' + cellHeightMm + 'mm"><div class="calendar-main"><div class="calendar-weekdays">' + weekdayHeader +
      '</div><div class="calendar-grid">' + cells.join('') + '</div></div>' +
      '<aside class="week-summary">' + weekSummaries.join('') + '</aside></div>' +
      '<div class="month-footer"><span>' + monthTrades + ' trades in ' +
      cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) +
      '</span><span>' + activeDays + ' active trading days</span></div></section>');
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months.join('');
}

export function buildAnalyticsPrintHtml({ traderName, symbol, startBalance, balance, timezone, backtestRange, trades, metrics, dailyEntries, curve, screenshots, calendarCellWidthMm = 23, calendarCellHeightMm = 13 }) {
  const safeCellWidthMm = Math.max(10, Math.min(40, Number(calendarCellWidthMm) || 23));
  const safeCellHeightMm = Math.max(6, Math.min(30, Number(calendarCellHeightMm) || 13));
  const traderLabel = String(traderName || '').trim() || 'Trader';
  const reportTitle = `${traderLabel} - Performance Reports`;
  const generated = new Date().toLocaleString();
  const summaryCards = [
    ['Net P&L', money(metrics.netPnl), metrics.netPnl >= 0 ? 'gain' : 'loss'],
    ['Win rate', percent(metrics.winRate), metrics.winRate >= 50 ? 'gain' : 'loss'],
    ['Profit factor', metrics.profitFactor === Infinity ? '∞' : Number(metrics.profitFactor || 0).toFixed(2), metrics.profitFactor >= 1 ? 'gain' : 'loss'],
    ['Max drawdown', percent(metrics.maxClosedDrawdown), 'loss', 'Duration: ' + (metrics.maxDrawdownDurationLabel || '0m')],
  ];
  const winningTrades = trades.filter(trade => Number(trade.pnl) > 0);
  const losingTrades = trades.filter(trade => Number(trade.pnl) < 0);
  const breakevenTrades = trades.filter(trade => Number(trade.pnl) === 0);
  const avgDuration = list => list.length ? list.reduce((sum, trade) => sum + Math.max(0, Number(trade.closeTime || 0) - Number(trade.openTime || 0)), 0) / list.length : 0;
  const durationText = seconds => {
    const mins = Math.round(seconds / 60), hours = Math.floor(mins / 60), days = Math.floor(hours / 24);
    return days ? days + 'd ' + (hours % 24) + 'h' : hours ? hours + 'h ' + (mins % 60) + 'm' : mins + 'm';
  };
  const weekdayStats = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day, index) => {
    const entries = dailyEntries.filter(([key]) => new Date(key + 'T12:00:00Z').getUTCDay() === index);
    return { day, pnl: entries.reduce((sum, [, value]) => sum + (Number(value.pnl) || 0), 0), trades: entries.reduce((sum, [, value]) => sum + (Number(value.trades) || 0), 0), wins: entries.reduce((sum, [, value]) => sum + (Number(value.wins) || 0), 0) };
  });
  const maxDayAbs = Math.max(1, ...weekdayStats.map(item => Math.abs(item.pnl)));
  const dayBars = weekdayStats.map(item => {
    const width = Math.abs(item.pnl) / maxDayAbs * 48;
    const left = item.pnl < 0 ? 50 - width : 50;
    return '<div class="day-row"><span>' + item.day + '</span><div class="day-track"><i class="day-zero"></i><i class="day-bar ' + (item.pnl >= 0 ? 'gain-bar' : 'loss-bar') + '" style="left:' + left + '%;width:' + width + '%"></i></div><b>' + money(item.pnl) + '</b><small>' + (item.trades ? Math.round(item.wins / item.trades * 100) : 0) + '%</small></div>';
  }).join('');
  const monthlyStats = new Map();
  dailyEntries.forEach(([key, value]) => {
    const monthKey = key.slice(0, 7), current = monthlyStats.get(monthKey) || { pnl: 0, trades: 0 };
    current.pnl += Number(value.pnl) || 0; current.trades += Number(value.trades) || 0; monthlyStats.set(monthKey, current);
  });
  const reportYear = dailyEntries.length ? Number(dailyEntries[dailyEntries.length - 1][0].slice(0, 4)) : new Date().getFullYear();
  const yearMonthlyStats = [...monthlyStats.entries()].filter(([key]) => Number(key.slice(0, 4)) === reportYear);
  const yearPnl = yearMonthlyStats.reduce((sum, [, value]) => sum + value.pnl, 0);
  const yearTrades = yearMonthlyStats.reduce((sum, [, value]) => sum + value.trades, 0);
  const maxMonthlyAbs = Math.max(1, ...Array.from({ length: 12 }, (_, i) => Math.abs(Number(monthlyStats.get(reportYear + '-' + String(i + 1).padStart(2, '0'))?.pnl) || 0)));
  const monthlyBars = Array.from({ length: 12 }, (_, index) => {
    const monthKey = reportYear + '-' + String(index + 1).padStart(2, '0');
    const item = monthlyStats.get(monthKey);
    const pnl = Number(item?.pnl) || 0;
    const barHeight = item ? Math.max(2, Math.abs(pnl) / maxMonthlyAbs * 100) : 0;
    return '<div class="month-hist-item"><div class="month-hist-value ' + (pnl >= 0 ? 'gain' : 'loss') + '">' + (item ? money(pnl) : '—') + '</div><div class="month-hist-plot"><i class="month-hist-bar ' + (pnl >= 0 ? 'gain-bar' : 'loss-bar') + '" style="--bar-height:' + barHeight + '%"></i></div><b>' + new Date(Date.UTC(reportYear,index,1)).toLocaleDateString(undefined,{month:'short',timeZone:'UTC'}) + '</b><small>' + (item ? item.trades + ' trades' : 'No trades') + '</small></div>';
  }).join('');
  const performanceSections = `
    <section class="section"><h2>Winners and Losers</h2><div class="two-panels">
      <div class="dashboard-panel winner-panel"><h3>Winners</h3><div class="compact-stat"><span>Total winners</span><b>${winningTrades.length}</b></div><div class="compact-stat"><span>Best win</span><b class="gain">${money(metrics.largestWin)}</b></div><div class="compact-stat"><span>Average win</span><b class="gain">${money(metrics.avgWin)}</b></div><div class="compact-stat"><span>Average duration</span><b>${durationText(avgDuration(winningTrades))}</b></div><div class="compact-stat"><span>Max consecutive wins</span><b>${metrics.maxWins}</b></div></div>
      <div class="dashboard-panel loser-panel"><h3>Losers</h3><div class="compact-stat"><span>Total losers</span><b>${losingTrades.length}</b></div><div class="compact-stat"><span>Worst loss</span><b class="loss">-${money(metrics.largestLoss)}</b></div><div class="compact-stat"><span>Average loss</span><b class="loss">-${money(metrics.avgLoss)}</b></div><div class="compact-stat"><span>Average duration</span><b>${durationText(avgDuration(losingTrades))}</b></div><div class="compact-stat"><span>Max consecutive losses</span><b>${metrics.maxLosses}</b></div></div>
    </div></section>
    <section class="section"><h2>Performance by day</h2><div class="dashboard-panel day-bars">${dayBars}</div></section>
    <section class="section"><h2>Performance by month</h2><div class="dashboard-panel month-histogram">${monthlyBars}<div class="month-hist-item month-hist-ytd"><div class="month-hist-value ${yearPnl >= 0 ? 'gain' : 'loss'}">${money(yearPnl)}</div><div class="month-hist-total"><span class="${yearPnl >= 0 ? 'gain-bar' : 'loss-bar'}"></span></div><b>YTD ${reportYear}</b><small>${yearTrades} trades</small></div></div></section>
  `;
  // Number trades across the complete report, not separately within each day.
  const tradeNumbers = new Map(trades.map((trade, index) => [trade, index + 1]));
  const grouped = new Map();
  trades.forEach(trade => {
    const key = dateKey(trade.closeTime || trade.openTime);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(trade);
  });
  const tradePages = [...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date, dayTrades]) => `
    <section class="day-section">
      <div class="section-title"><div><h2 class="journal-date">${escapeHtml(dateLabel(date))}</h2><p>${dayTrades.length} closed trades</p></div><strong class="${dayTrades.reduce((sum,t)=>sum+(Number(t.pnl)||0),0)>=0?'gain':'loss'}">${money(dayTrades.reduce((sum,t)=>sum+(Number(t.pnl)||0),0))}</strong></div>
      ${dayTrades.map((trade)=>{
        const pnl=Number(trade.pnl)||0, image=screenshots[String(trade.id)];
        const tradeNumber = tradeNumbers.get(trade) ?? '—';
        return `<article class="trade-card">
          <div class="trade-head"><h3><span class="journal-value blue">Trade #${tradeNumber}</span> · ${escapeHtml(trade.symbol||symbol||'Market')} · <span class="trade-side ${String(trade.type||'').toLowerCase()==='buy'?'buy':'sell'}">${escapeHtml(String(trade.type||'').toUpperCase())}</span></h3><b class="${pnl>=0?'gain':'loss'}">${money(pnl)}</b></div>
          <div class="trade-grid">
            <div><small>Result</small><b class="journal-value ${pnl>0?'gain':pnl<0?'loss':'warn'}">${pnl>0?'WIN':pnl<0?'LOSS':'BREAKEVEN'}</b></div><div><small>Entry time</small><b class="journal-value blue">${escapeHtml(timeLabel(trade.openTime))}</b></div>
            <div><small>Close time</small><b class="journal-value blue">${escapeHtml(timeLabel(trade.closeTime))}</b></div><div><small>Duration</small><b class="journal-value blue">${escapeHtml(duration(trade))}</b></div>
            <div><small>Entry</small><b class="journal-value blue">${escapeHtml(trade.entryPrice)}</b></div><div><small>Exit</small><b class="journal-value blue">${escapeHtml(trade.exitPrice)}</b></div>
            <div><small>Stop loss</small><b class="journal-value loss">${escapeHtml(trade.sl)}</b></div><div><small>Take profit</small><b class="journal-value gain">${escapeHtml(trade.tp ?? '—')}</b></div>
            <div><small>Size</small><b class="journal-value blue">${escapeHtml(trade.size)}</b></div><div><small>Risk amount</small><b class="journal-value warn">${money(trade.riskAmount)}</b></div>
            <div><small>Close reason</small><b class="journal-value warn">${escapeHtml(trade.reason||'—')}</b></div><div><small>Trade ID</small><b class="journal-value">${escapeHtml(trade.id)}</b></div>
          </div>
          ${image ? `<img class="trade-image" src="${image}" alt="Trade ${escapeHtml(trade.id)} chart screenshot"/>` : '<div class="no-image">Screenshot unavailable on this device for this trade.</div>'}
        </article>`;
      }).join('')}
    </section>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(reportTitle)}</title><style>
    @page{size:A4 portrait;margin:12mm 12mm 13mm;background:#ffffff}
    *{box-sizing:border-box}
    html{background:#0b0e11}
    body{font:9px/1.4 Arial,sans-serif;color:#d5d9e2;margin:0;background:#0b0e11;color-scheme:dark;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    h1{font-size:22px;margin:0 0 4px;color:#f3f4f6}h2{font-size:15px;margin:0;color:#e5e7eb}h3{font-size:11px;margin:0;color:#e5e7eb}
    .muted,small{color:#8993a5}
    .report-title{font-size:14px;font-weight:700;color:#dce4f2;padding:4px 0 8px;margin:0 0 9px;border-bottom:1px solid #293142}
    .cover{border-bottom:2px solid #2563eb;padding:0 0 9px;margin-bottom:10px}
    .range-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;padding:6px 8px;background:#171c27;border:1px solid #293142;border-radius:5px;color:#aeb8ca;font-size:9px}
    .range-line b{color:#e5eaf3}.range-duration{margin-left:auto;font-weight:bold;color:#2563eb}
    .meta{display:flex;gap:14px;flex-wrap:wrap;color:#8993a5;margin-top:6px}
    .section{margin:10px 0}.section h2{margin-bottom:6px;color:#e5e7eb}
    .top-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:8px 0 10px}
    .summary-card{min-width:0;background:#131923;border:1px solid #293142;border-radius:5px;padding:7px}
    .summary-card small{display:block;font-size:7px;color:#8993a5;margin-bottom:3px}
    .summary-card b{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e5eaf3}.summary-card b.gain{color:#4F987F}.summary-card b.loss{color:#B86B73}.summary-card b.blue{color:#2563eb}.summary-card b.warn{color:#f5b84b}.summary-card b.neutral{color:#c2cad7}
    .summary-card .metric-detail{display:block;margin-top:3px;font-size:7px;color:#8993a5}
    .dashboard-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:stretch;margin:8px 0 12px}
    .dashboard-panel{min-width:0;border:1px solid #293142;border-radius:6px;background:#111722;padding:8px;break-inside:avoid}
    .dashboard-panel h2{margin-bottom:7px}
    .gain{color:#4F987F}
    .loss{color:#B86B73}
    .calendar-wrap{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
    .calendar-wrap.single-month{grid-template-columns:minmax(0,1fr)}
    .month-card{border:1px solid #2a2e39;border-radius:6px;padding:0;background:#131722;break-inside:avoid;overflow:hidden}
    .month-heading{height:30px;display:flex;align-items:center;gap:8px;padding:0 8px;border-bottom:1px solid #2a2e39}
    .month-heading h3{flex:1;font-size:10px;font-weight:700;margin:0}
    .month-stats-label{color:#9ca3af;font-size:8px}.month-heading>b{font-size:9px}
    .month-heading .active-days{border-radius:999px;background:#1e222d;color:#c4b5fd;padding:3px 8px;font-size:8px}
    .month-content{display:flex;justify-content:center;align-items:flex-start;gap:0;width:100%;padding:6px 6px 5px;min-width:0}
    .calendar-main{flex:0 0 calc(var(--calendar-cell-width,23mm)*7);width:calc(var(--calendar-cell-width,23mm)*7);min-width:0;display:flex;flex-direction:column}
    .calendar-weekdays{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));width:100%;height:20px;flex:none;margin-bottom:4px}
    .calendar-weekday{background:#1e222d;text-align:center;font-size:8px;line-height:20px;font-weight:600;color:#9ca3af}
    .calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:repeat(6,var(--calendar-cell-height,13mm));aspect-ratio:auto;min-height:0;width:100%}
    .calendar-day{box-sizing:border-box;min-width:0;min-height:0;border:1px solid #2a2e39;background:#191d26;color:#d1d5db;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:2px}
    .calendar-day .day-number{font-size:8px;line-height:1;color:#9ca3af}
    .calendar-day .day-pnl{font-size:9px;line-height:1.15;margin-top:4px;font-weight:700;white-space:nowrap}
    .calendar-day small{font-size:7px;line-height:1.1;color:#6b7280;margin-top:2px}
    .calendar-day.positive{background:#1C3029;border-color:rgba(79,152,127,.38)}
    .calendar-day.negative{background:#302126;border-color:rgba(184,107,115,.38)}
    .calendar-day.flat{background:#202530;border-color:#2a2e39}
    .calendar-day.inactive{background:#191d26;border-color:#2a2e39}
    .calendar-day.blank{background:#131722;border-color:#2a2e39}
    .week-summary{flex:0 0 74px;width:74px;display:flex;flex-direction:column;padding-top:24px;height:calc(24px + 6 * var(--calendar-cell-height,13mm));min-height:0}
    .week-item{flex:1;min-height:0;border-radius:0;background:#1e222d;border:1px solid #2a2e39;padding:4px 5px;display:flex;flex-direction:column;justify-content:center;overflow:hidden}
    .week-item small{font-size:8px;color:#6b7280}.week-item b{font-size:10px;line-height:1.2}.week-item span{font-size:7px;color:#6b7280;white-space:nowrap}
    .month-footer{height:23px;border-top:1px solid #2a2e39;padding:0 8px;display:flex;align-items:center;justify-content:space-between;font-size:8px;color:#6b7280}
    .curve{border:1px solid #293142;border-radius:7px;padding:8px;background:#111722}
    .section-heading-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
    .section-heading-row h2{margin:0}
    .curve-dd-badge{display:inline-block;padding:3px 10px;border:1px solid #B86B73;border-radius:5px;background:#1a2130;color:#B86B73;font-size:10px;font-weight:700;line-height:1.2;white-space:nowrap}
    .curve svg{display:block;width:100%;height:auto}.empty{padding:18px;text-align:center;color:#8993a5;background:#171e2b;border:1px solid #293142;border-radius:6px}
    .journal-date{color:#e5eaf3}.journal-value{color:#c2cad7}.journal-value.blue{color:#2563eb}
    .journal-value.gain{color:#4F987F}.journal-value.loss{color:#B86B73}.journal-value.warn{color:#f5b84b}
    .trade-side.buy{color:#4F987F}.trade-side.sell{color:#B86B73}
    .day-section{margin-top:10px}.section-title{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #293142;padding-bottom:6px;margin-bottom:8px}
    .section-title p{margin:2px 0 0;color:#8993a5}
    .trade-card{border:1px solid #293142;background:#111722;border-radius:6px;padding:8px;margin:0 0 9px;break-inside:avoid}
    .trade-head{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #293142;padding-bottom:6px;margin-bottom:7px}
    .trade-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:7px}
    .trade-grid>div{background:#1a2130;border:1px solid #252f40;border-radius:4px;padding:4px}
    .trade-grid small{display:block;font-size:7px;color:#8993a5;font-weight:600}
    .trade-grid b{display:block;font-size:8px;overflow-wrap:anywhere;color:#d5d9e2}
    .trade-grid b.gain{color:#4F987F}.trade-grid b.loss{color:#B86B73}.trade-grid b.warn{color:#f5b84b}
    .trade-image{display:block;width:100%;max-height:290px;object-fit:contain;background:#111722;border:1px solid #293142;border-radius:4px}
    .no-image{padding:14px;text-align:center;color:#f5b84b;background:#292116;border:1px dashed #8a5b20;border-radius:4px}
    .two-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.dashboard-panel>small{display:block;margin-bottom:5px}.dashboard-panel>h2{font-size:20px;margin:3px 0}.expectancy-track{height:7px;border-radius:9px;background:#293142;overflow:hidden;margin:9px 0}.expectancy-track i{display:block;height:100%;background:#4F987F}
    .winner-panel{border-color:#2563eb}.loser-panel{border-color:#70434A}.compact-stat{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #293142}.compact-stat span{color:#929db0}.compact-stat b{color:#d5d9e2}
    .donut-row{display:flex;align-items:center;justify-content:center;gap:22px;padding:10px}.donut{width:92px;height:92px;border-radius:50%;display:grid;place-items:center;position:relative}.donut:after{content:"";position:absolute;inset:13px;background:#111722;border-radius:50%}.donut span{position:relative;z-index:1;color:#d5d9e2;font-weight:bold}.legend-stats{display:grid;gap:8px}.legend-stats span{display:flex;align-items:center;gap:6px;color:#aeb8ca}.legend-stats b{margin-left:auto;color:#e5eaf3}.dot{width:7px;height:7px;border-radius:50%;display:inline-block}.buy-dot{background:#4F987F}.sell-dot{background:#2563eb}
    .day-bars{display:grid;gap:5px}.day-row{display:grid;grid-template-columns:28px minmax(0,1fr) 76px 28px;align-items:center;gap:8px;font-size:8px}.day-row>span,.day-row small{color:#929db0}.day-row>b{text-align:right;color:#d5d9e2}.day-track{height:12px;background:#171e2b;border-radius:3px;position:relative;overflow:hidden}.day-zero{position:absolute;left:50%;top:0;bottom:0;width:1px;background:#788397}.day-bar{position:absolute;top:2px;bottom:2px;border-radius:2px}.gain-bar{background:#4F987F}.loss-bar{background:#B86B73}
    .month-histogram{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:7px;min-height:172px;padding:12px 10px 8px}.month-hist-item{min-width:0;display:grid;grid-template-rows:18px 1fr 14px 12px;gap:4px;text-align:center;position:relative;z-index:1}.month-hist-value{font-size:8px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.month-hist-plot{height:100%;min-height:88px;display:flex;align-items:center;justify-content:center;position:relative;background:linear-gradient(to bottom,transparent 49.5%,#657084 49.5%,#657084 50.5%,transparent 50.5%)}.month-hist-bar{display:block;width:58%;height:var(--bar-height);position:absolute;bottom:50%;max-height:50%;border-radius:3px 3px 0 0}.month-hist-bar.gain-bar{background:#4F987F;box-shadow:0 0 8px #4F987F33}.month-hist-bar.loss-bar{background:#B86B73;border-radius:0 0 3px 3px;bottom:auto;top:50%}.month-hist-item b{font-size:8px;color:#aeb8ca}.month-hist-item small{font-size:6px;color:#8993a5}.month-hist-ytd{border-left:1px solid #2563eb;padding-left:6px}.month-hist-total{height:100%;min-height:88px;display:flex;align-items:center;justify-content:center;background:linear-gradient(to bottom,transparent 49.5%,#657084 49.5%,#657084 50.5%,transparent 50.5%)}.month-hist-total span{display:block;width:58%;height:5px;border-radius:3px;background:#4F987F}.month-hist-total span.loss-bar{background:#B86B73}
    .page-break{break-before:page}.footer{margin-top:12px;border-top:1px solid #293142;padding-top:6px;color:#8993a5;font-size:7px}
    @media print{html,body{background:#0b0e11!important;color:#d5d9e2!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.dashboard-grid{grid-template-columns:34% 1fr}.trade-card,.month-card{break-inside:avoid}.month-histogram{min-height:155px}.month-hist-plot,.month-hist-total{min-height:76px}}
    @media screen{body{max-width:1120px;margin:28px auto;padding:0 28px}}
    /* TradePast professional white report theme */
    html,body{background:#f4f7fb;color:#172033;color-scheme:light}
    body{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;font-size:10px;line-height:1.5}
    h1{color:#0f172a;font-size:26px;letter-spacing:-.55px}
    h2{color:#172033;font-size:16px;letter-spacing:-.2px}
    h3{color:#1e293b}
    .muted,small{color:#64748b}
    .report-title{color:#0f172a;border-color:#dbe4f0}
    .cover{border-bottom:2px solid #2563eb;padding-bottom:14px}
    .range-line{background:#eff6ff;border:1px solid #dbeafe;color:#475569;border-radius:9px;padding:10px 12px}
    .range-line b{color:#1e293b}.range-duration{color:#2563eb}
    .meta{color:#64748b}
    .section{margin:16px 0}
    .section h2{color:#0f172a}
    .top-metrics{gap:10px;margin:14px 0 18px}
    .summary-card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:13px 14px;box-shadow:0 2px 7px rgb(15 23 42 / 4%)}
    .summary-card small{color:#64748b;font-size:8px}
    .summary-card b{color:#0f172a;font-size:17px}
    .summary-card b.gain,.gain{color:#059669}.summary-card b.loss,.loss{color:#dc2626}
    .summary-card b.blue{color:#2563eb}.summary-card b.warn{color:#d97706}
    .dashboard-panel,.curve{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;box-shadow:0 2px 7px rgb(15 23 42 / 3%)}
    .curve{padding:14px 16px}
    .curve svg{display:block;width:100%;max-width:920px;height:auto;max-height:330px;margin:0 auto}
    .curve-dd-badge{border-color:#fecaca;background:#fef2f2;color:#b91c1c}
    .calendar-wrap{gap:12px}
    .month-card{background:#fff;border-color:#e2e8f0;border-radius:9px}
    .month-heading{border-color:#e2e8f0}
    .month-heading h3{color:#0f172a}
    .month-stats-label{color:#64748b}
    .month-heading .active-days{background:#eff6ff;color:#2563eb}
    .calendar-weekday{background:#f1f5f9;color:#64748b}
    .calendar-day{background:#fff;border-color:#e2e8f0;color:#334155}
    .calendar-day .day-number{color:#64748b}
    .calendar-day small{color:#64748b}
    .calendar-day.positive{background:#ecfdf5;border-color:#a7f3d0}
    .calendar-day.negative{background:#fef2f2;border-color:#fecaca}
    .calendar-day.flat{background:#f8fafc;border-color:#e2e8f0}
    .calendar-day.inactive{background:#fff;border-color:#e2e8f0}
    .calendar-day.blank{background:#f8fafc;border-color:#e2e8f0}
    .week-item{background:#f8fafc;border-color:#e2e8f0}
    .week-item small,.week-item span{color:#64748b}
    .month-footer{border-color:#e2e8f0;color:#64748b}
    .journal-date{color:#0f172a}.journal-value{color:#334155}.journal-value.blue{color:#2563eb}
    .journal-value.gain{color:#059669}.journal-value.loss{color:#dc2626}.journal-value.warn{color:#d97706}
    .section-title{border-color:#dbe4f0}
    .trade-card{background:#fff;border-color:#e2e8f0;border-radius:9px}
    .trade-head{border-color:#e2e8f0}.trade-head h3{color:#172033}
    .trade-grid>div{background:#f8fafc;border-color:#e2e8f0}
    .trade-grid small{color:#64748b}.trade-grid b{color:#334155}
    .trade-image{background:#f8fafc;border-color:#e2e8f0}
    .no-image{background:#fffbeb;border-color:#fcd34d;color:#92400e}
    .winner-panel{border-color:#93c5fd}.loser-panel{border-color:#fecaca}
    .compact-stat{border-color:#e2e8f0}.compact-stat span{color:#64748b}.compact-stat b{color:#334155}
    .donut:after{background:#fff}.donut span{color:#172033}
    .legend-stats span{color:#475569}.legend-stats b{color:#172033}
    .day-track{background:#f1f5f9}.day-zero{background:#94a3b8}
    .month-hist-plot,.month-hist-total{background:linear-gradient(to bottom,transparent 49.5%,#cbd5e1 49.5%,#cbd5e1 50.5%,transparent 50.5%)}
    .month-hist-item b{color:#475569}.month-hist-item small{color:#64748b}
    .month-hist-ytd{border-color:#2563eb}
    .footer{border-color:#e2e8f0;color:#64748b}
    .empty{background:#f8fafc;border-color:#e2e8f0;color:#64748b}
    @media print{
      html,body{background:#fff!important;color:#172033!important;color-scheme:light!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      body{max-width:none!important;margin:0!important;padding:0!important}
      .dashboard-panel,.curve,.summary-card,.trade-card{box-shadow:none}
      .dashboard-grid{grid-template-columns:34% 1fr}
      .trade-card,.month-card{break-inside:avoid}
    }</style></head><body>
    <header class="cover"><h1>${escapeHtml(reportTitle)}</h1><div class="range-line"><b>Backtest range</b><span>${escapeHtml(backtestRange?.from || "—")}</span><span>TO</span><span>${escapeHtml(backtestRange?.to || "—")}</span><span class="range-duration">${escapeHtml(backtestRange?.elapsed || "")}</span></div><div class="meta"><span>Symbol: <b>${escapeHtml(symbol||'—')}</b></span><span>Timezone: ${escapeHtml(timezone||'UTC+3')}</span><span>Generated: ${escapeHtml(generated)}</span></div></header>
    <div class="top-metrics">${summaryCards.map(([label,value,tone,detail])=>`<div class="summary-card"><small>${escapeHtml(label)}</small><b class="${tone}">${escapeHtml(value)}</b>${detail ? `<small class="metric-detail">${escapeHtml(detail)}</small>` : ''}</div>`).join('')}</div>
    <section class="section"><div class="section-heading-row"><h2>Profit and loss · Over time</h2>${buildCurveDrawdownLabel(curve)}</div><div class="curve">${buildCurveSvg(curve)}</div></section>
    <section class="dashboard-panel calendar-report-panel"><h2>Trading calendar · All active months</h2><p class="muted">Daily realized net P&amp;L and closed trade count · UTC+3</p><div class="calendar-wrap ${new Set(dailyEntries.map(([key])=>key.slice(0,7))).size===1?'single-month':''}">${buildCalendar(dailyEntries, safeCellWidthMm, safeCellHeightMm)}</div></section>
    ${performanceSections}
    <section class="page-break"><h2>Daily trade journal · All trades and chart screenshots</h2><p class="muted">${trades.length} closed trades across ${dailyEntries.length} active trading days.</p>${tradePages||'<div class="empty">No closed trades in this session.</div>'}</section>
    <div class="footer">TradePast · Report generated ${escapeHtml(generated)} · Values are based on the current trade history.</div>
    <script>window.addEventListener('load',()=>{const imgs=[...document.images];Promise.all(imgs.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve}))).then(()=>setTimeout(()=>{document.querySelector('.print-hint')?.classList.add('ready')},150));});</script>
    </body></html>`;
}

export function openAnalyticsPrintWindow(html) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return false;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}

export function writeAnalyticsPrintWindow(printWindow, html) {
  if (!printWindow || printWindow.closed) return false;
  printWindow.onload = async () => {
    const images = Array.from(printWindow.document.images);
    await Promise.all(images.map(image => image.complete ? Promise.resolve() : new Promise(resolve => {
      image.onload = resolve;
      image.onerror = resolve;
    })));
    setTimeout(() => {
      if (!printWindow.closed) {
        printWindow.focus();
        printWindow.print();
      }
    }, 300);
  };
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}
