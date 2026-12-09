import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { getMaxDrawdown, formatDrawdownDuration } from '../utils/drawdown';

const UTC3 = 10800;
const hourFor = stamp => new Date((Number(stamp||0)+UTC3)*1000).getUTCHours();
const dateKey = stamp => {
  const value = Number(stamp || 0);
  if (!Number.isFinite(value) || value <= 0) return '';
  const date = new Date((value + UTC3) * 1000);
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, '0'), String(date.getUTCDate()).padStart(2, '0')].join('-');
};
const cash = n => (n < 0 ? '-$' : '+$') + fmtMoney(Math.abs(n),0);

export default function MobileStatsPage({ visible }) {
  const trades = useStore(state => Array.isArray(state.tradeHistory) ? state.tradeHistory : []);
  const symbol = useStore(state => state.symbol);
  const startingBalance = useStore(state => {
    const value = Number(state.startingBalance ?? state.rules?.startingBalance);
    return Number.isFinite(value) && value > 0 ? value : 100000;
  });
  const sessionTimes = useStore(state => state.sessionTimes);
  const sessionEndTimes = useStore(state => state.sessionEndTimes);
  const [section,setSection] = useState('Overview');
  const [comparison,setComparison] = useState('Monthly');
  const stats = useMemo(() => {
    const ordered=[...trades].sort((a,b)=>Number(a.closeTime||a.openTime||0)-Number(b.closeTime||b.openTime||0));
    const wins=ordered.filter(t=>Number(t.pnl)>0), losses=ordered.filter(t=>Number(t.pnl)<0);
    const net=ordered.reduce((s,t)=>s+(Number(t.pnl)||0),0);
    const gp=wins.reduce((s,t)=>s+Number(t.pnl),0), gl=Math.abs(losses.reduce((s,t)=>s+Number(t.pnl),0));
    let eq=Number(startingBalance)||100000, best=0, worst=0, run=0;
    const drawdown=getMaxDrawdown(ordered, startingBalance);
    const curve=[eq];
    ordered.forEach(t=>{const pnl=Number(t.pnl)||0;eq+=pnl;curve.push(eq);if(pnl>0){run=run>0?run+1:1;best=Math.max(best,run);}else if(pnl<0){run=run<0?run-1:-1;worst=Math.min(worst,run);}});
    const min=Math.min(...curve),max=Math.max(...curve);
    const points=curve.map((v,i)=>({x:curve.length<2?0:i/(curve.length-1)*300,y:60-((v-min)/(max-min||1))*52}));
    const validR=ordered.filter(t=>Number(t.riskAmount)>0);
    const expectancy=validR.length===ordered.length&&ordered.length?ordered.reduce((s,t)=>s+Number(t.pnl)/Number(t.riskAmount),0)/ordered.length:null;
    const avgWin=wins.length?gp/wins.length:0, avgLoss=losses.length?gl/losses.length:0;
    const side=(type)=>{const arr=ordered.filter(t=>t.type===type);return {count:arr.length,rate:arr.length?arr.filter(t=>Number(t.pnl)>0).length/arr.length*100:0,pnl:arr.reduce((s,t)=>s+(Number(t.pnl)||0),0)};};
    const grouped={Session:{Asia:{pnl:0,trades:0},London:{pnl:0,trades:0},'New York':{pnl:0,trades:0}},Daily:{},Monthly:{}};
    ordered.forEach(t=>{
      // Attribute session performance to the entry time, not the close time.
      const closeStamp=Number(t.closeTime||t.openTime||0);
      const entryStamp=Number(t.openTime||t.closeTime||0);
      const h=hourFor(entryStamp),d=new Date((closeStamp+UTC3)*1000);
      const inside=(start,end)=>start===end?false:(end>start?h>=start&&h<end:h>=start||h<end);
      const session=inside(Number(sessionTimes?.asian??3),Number(sessionEndTimes?.asian??8))?'Asia':inside(Number(sessionTimes?.london??11),Number(sessionEndTimes?.london??13))?'London':inside(Number(sessionTimes?.newyork??16),Number(sessionEndTimes?.newyork??18))?'New York':'Other';
      const month=d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
      const day=dateKey(closeStamp);
      for(const [kind,key] of [['Session',session],['Daily',day || 'Unknown date'],['Monthly',month]]){
        const v=grouped[kind][key]||{pnl:0,trades:0};v.pnl+=Number(t.pnl)||0;v.trades++;grouped[kind][key]=v;
      }
    });
    return {count:ordered.length,wins:wins.length,losses:losses.length,net,winRate:ordered.length?wins.length/ordered.length*100:0,pf:gl?gp/gl:gp?Infinity:0,dd:drawdown.percentage,drawdownDuration:drawdown.durationMs,drawdownOngoing:drawdown.ongoing,best,worst,avgWin,avgLoss,expectancy,points,long:side('buy'),short:side('sell'),grouped};
  },[trades,startingBalance,sessionTimes,sessionEndTimes]);
  const rows=comparison==='Session'
    ? ['Asia','London','New York',...(stats.grouped.Session.Other?['Other']:[])].map(label=>[label,stats.grouped.Session[label]||{pnl:0,trades:0}])
    : Object.entries(stats.grouped[comparison]).sort((a,b)=>a[0].localeCompare(b[0])).slice(-12);
  const maxAbs=Math.max(1,...rows.map(([,v])=>Math.abs(v.pnl)));
  const tabs=['Overview','Metrics','Risk'];
  return <section className={'tp-mobile-stats-page '+(visible?'is-visible':'')} aria-label="Performance statistics">
    <header className="tp-mobile-screen-heading"><div><h2>Performance</h2><p>{symbol} · {stats.count} trades</p></div></header>
    <div className="tp-mobile-stats-tabs">{tabs.map(t=><button key={t} className={section===t?'active':''} onClick={()=>setSection(t)}>{t}</button>)}</div>
    {section==='Overview' && <>
      <article className="tp-mobile-stats-equity"><div className="tp-mobile-card-title"><strong>Equity curve</strong><span>All time</span></div><svg viewBox="0 0 300 68" preserveAspectRatio="none" aria-label="Realized equity curve"><polyline points={stats.points.map(p=>p.x+','+p.y).join(' ')||'0,60 300,8'} fill="none" stroke="#5145e5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg></article>
      <div className="tp-mobile-stat-grid"><article><span>Net profit</span><strong className={stats.net>=0?'positive':'negative'}>{cash(stats.net)}</strong></article><article><span>Win rate</span><strong>{stats.winRate.toFixed(0)}%</strong></article><article><span>Profit factor</span><strong>{Number.isFinite(stats.pf)?stats.pf.toFixed(2):'∞'}</strong></article><article><span>Max drawdown</span><strong className="negative">-{stats.dd.toFixed(1)}%</strong><small>{stats.drawdownDuration == null ? 'Duration unavailable' : (stats.drawdownOngoing ? 'Ongoing · ' : 'Duration · ') + formatDrawdownDuration(stats.drawdownDuration)}</small></article></div>
      <article className="tp-mobile-stats-card"><div className="tp-mobile-card-title"><strong>Long vs Short win rate</strong><span>{stats.count} trades</span></div>{[['Long',stats.long],['Short',stats.short]].map(([label,s])=><div className="tp-mobile-side-stat" key={label}><div><span>{label} · {s.count} trades</span><b>{s.rate.toFixed(0)}%</b></div><i><span style={{width:s.rate+'%'}}/></i></div>)}<div className="tp-mobile-side-net"><span>Long net <b className={stats.long.pnl>=0?'positive':'negative'}>{cash(stats.long.pnl)}</b></span><span>Short net <b className={stats.short.pnl>=0?'positive':'negative'}>{cash(stats.short.pnl)}</b></span></div></article>
    </>}
    {section==='Metrics' && <div className="tp-mobile-stat-grid"><article><span>Trades</span><strong>{stats.count}</strong></article><article><span>Winning trades</span><strong>{stats.wins}</strong></article><article><span>Losing trades</span><strong>{stats.losses}</strong></article><article><span>Average win</span><strong className="positive">{cash(stats.avgWin)}</strong></article><article><span>Average loss</span><strong className="negative">{cash(-stats.avgLoss)}</strong></article><article><span>Expectancy</span><strong>{stats.expectancy==null?'—':stats.expectancy.toFixed(2)+'R'}</strong></article><article><span>Best streak</span><strong>{stats.best} wins</strong></article><article><span>Worst streak</span><strong className="negative">{Math.abs(stats.worst)} losses</strong></article></div>}
    {section==='Risk' && <div className="tp-mobile-stat-grid"><article><span>Max drawdown</span><strong className="negative">-{stats.dd.toFixed(2)}%</strong><small>{stats.drawdownDuration == null ? 'Duration unavailable' : (stats.drawdownOngoing ? 'Ongoing · ' : 'Duration · ') + formatDrawdownDuration(stats.drawdownDuration)}</small></article><article><span>Average win / loss</span><strong>{stats.avgLoss? (stats.avgWin/stats.avgLoss).toFixed(2)+' : 1':'—'}</strong></article><article><span>Risk data coverage</span><strong>{stats.expectancy==null?'Incomplete':'Complete'}</strong></article><article><span>Risk expectancy</span><strong>{stats.expectancy==null?'—':stats.expectancy.toFixed(2)+'R'}</strong></article><p className="tp-mobile-risk-note">Metrics are calculated from closed trades only. R-based expectancy is shown only when every trade has a recorded initial risk amount.</p></div>}
    <div className="tp-mobile-comparison"><div className="tp-mobile-card-title"><strong>P&amp;L comparison</strong><span>{symbol}</span></div><div className="tp-mobile-comparison-tabs">{['Session','Daily','Monthly'].map(t=><button key={t} className={comparison===t?'active':''} onClick={()=>setComparison(t)}>{t}</button>)}</div><div className="tp-mobile-comparison-list">{rows.length?rows.map(([label,v])=><div key={label}><span>{comparison==='Monthly'?label.slice(5)+'/'+label.slice(0,4):label}{comparison==='Session'&&<small className="tp-mobile-comparison-count">{v.trades} trades</small>}</span><i><b style={{width:(Math.abs(v.pnl)/maxAbs*100)+'%'}} className={v.pnl>=0?'profit':'loss'}/></i><strong className={v.pnl>=0?'positive':'negative'}>{cash(v.pnl)}</strong></div>):<p>No closed trades in this period yet.</p>}</div></div>
  </section>;
}
