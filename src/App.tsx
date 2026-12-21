import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fmtRs, fmtNum, fileToBase64 } from "./api";
import Assistant, { type AssistantActions } from "./Assistant";
import type { Screen } from "../shared/assistant";

const NAV:{id:Screen;label:string;icon:string}[]=[
 {id:"dashboard",label:"Dashboard",icon:"▦"},{id:"data",label:"Data / Upload",icon:"⤒"},
 {id:"training",label:"Model Training",icon:"⚙"},{id:"predict",label:"Predict Customer",icon:"◎"},
 {id:"atrisk",label:"Customers at Risk",icon:"⚠"},{id:"explain",label:"Explainability",icon:"💡"},
 {id:"retention",label:"Retention Actions",icon:"♥"},{id:"history",label:"Reports / History",icon:"🕘"}];
const pct=(n:number)=>(n*100).toFixed(1)+"%";
function Badge({seg}:{seg:string}){return <span className={`badge badge-${seg==="low"?"low2":seg}`}>{seg} risk</span>;}
function RiskBar({pct:v}:{pct:number}){const c=v>=60?"#b91c1c":v>=35?"#d97706":"#16a34a";
  return <div style={{display:"flex",gap:8,alignItems:"center"}}><div className="risk-bar"><div className="risk-fill" style={{width:v+"%",background:c}}/></div><strong>{v}%</strong></div>;}
function Bars({rows}:{rows:{label:string;value:number;display?:string}[]}){
  const max=Math.max(1,...rows.map(r=>r.value));
  return <div className="bar-list">{rows.map((r,i)=><div className="bar-row" key={i}>
    <span className="bar-label">{r.label}</span>
    <div className="bar-track"><div className="bar-fill" style={{width:(r.value/max*100)+"%"}}/></div>
    <span className="bar-value">{r.display??fmtNum(r.value)}</span></div>)}</div>;}
function Reasons({reasons}:{reasons:any[]}){
  return <div>{reasons.map((r,i)=><div className="reason" key={i}>
    <span className="impact" style={{color:r.impact>0.5?"#b91c1c":r.impact<-0.5?"#16a34a":"#6b7670"}}>
      {r.impact>0?"+":""}{r.impact.toFixed(1)} pts</span><span>{r.text}</span></div>)}</div>;}

export default function App(){
  const[screen,setScreen]=useState<Screen>("dashboard");
  const[dash,setDash]=useState<any>(null);const[error,setError]=useState("");
  const[toast,setToast]=useState("");const[profileId,setProfileId]=useState<number|null>(null);
  const refresh=useCallback(async()=>{try{setDash(await api("/api/dashboard"));setError("");}catch(e:any){setError(e.message);}},[]);
  useEffect(()=>{void refresh();},[refresh]);
  const showToast=(t:string)=>{setToast(t);setTimeout(()=>setToast(""),4500);};
  const go=(s:Screen)=>{setScreen(s);window.scrollTo(0,0);};
  const openProfile=(id:number)=>{setProfileId(id);go("atrisk");};

  const actions:AssistantActions={
    highRiskCount:async()=>{const d=await api<any>("/api/dashboard");setDash(d);
      return `There are ${d.highRisk} high-risk customers out of ${d.customers}, plus ${d.mediumRisk} medium-risk. Revenue at risk is ${fmtRs(d.revenueAtRisk)} per month.`;},
    whyCustomer:async(id)=>{const p=await api<any>(`/api/customers/${id}`);setProfileId(id);
      const top=p.prediction.reasons.slice(0,3).map((r:any)=>r.text).join(". ");
      return `${p.customer.name} (customer ${id}) has ${p.prediction.riskPct}% churn risk, ${p.prediction.segment} segment. Main reasons: ${top}. Suggested action: ${p.prediction.offer}. I opened his purchase-history timeline for you.`;},
    topRisk:async(n)=>{const d=await api<any>("/api/customers?segment=high");
      return `Top ${Math.min(n,d.customers.length)} at risk: `+d.customers.slice(0,n).map((c:any)=>`#${c.id} ${c.name} ${c.riskPct}%`).join(", ")+".";},
    train:async()=>{const r=await api<any>("/api/model/train",{method:"POST"});await refresh();
      return `Training finished. ${r.models.map((m:any)=>`${m.label}: accuracy ${pct(m.metrics.accuracy)}, F1 ${m.metrics.f1.toFixed(2)}`).join(". ")}. Active model: ${r.active.label}.`;},
    loadSample:async()=>{await api("/api/sample/load",{method:"POST"});await refresh();go("dashboard");
      return "Sample data reloaded: 600 store customers with 12 months of purchase history, model retrained, monthly snapshots rebuilt.";},
    whatIf:async(field,delta)=>{
      const top=await api<any>("/api/customers?segment=high");const c=top.customers[0];
      const map:Record<string,string>={basket:"avgBasket",spend:"avgBasket",visit:"visitsPerMonth",visits:"visitsPerMonth",recency:"recencyDays",days:"recencyDays",discount:"discountRate"};
      const key=map[field]||"avgBasket";
      const r=await api<any>("/api/whatif",{method:"POST",body:JSON.stringify({base:c.features,changes:{[key]:Math.max(0,c.features[key]+delta)}})});
      return `For the highest-risk customer ${c.name}: if ${field} changes by ${delta}, risk moves from ${r.before.riskPct}% to ${r.after.riskPct}% (${r.deltaPct>0?"+":""}${r.deltaPct} points). Try the sliders on the Explainability screen.`;},
    history:async(month)=>{const h=await api<any>("/api/history");
      if(month){const s=h.snapshots.find((x:any)=>x.month===month);
        if(!s)return `No snapshot for month ${month}. Saved months are 4 to 12.`;
        return `${s.label}: ${s.customers} customers, churn rate ${s.churn_rate}%, ${s.high_risk} high-risk, revenue at risk ${fmtRs(s.revenue_at_risk)}, ${s.lost} lost that month.`;}
      const first=h.snapshots[0],last=h.snapshots[h.snapshots.length-1];
      return `Monthly history is saved from ${first.label} to ${last.label}. High-risk customers grew from ${first.high_risk} to ${last.high_risk}, churn rate now ${last.churn_rate}%. History is never overwritten.`;},
    compareMonths:async(a,b)=>{const r=await api<any>(`/api/history/compare?a=${a}&b=${b}`);
      return `Comparing ${r.a.label} with ${r.b.label}: high-risk ${r.a.high_risk} to ${r.b.high_risk} (${r.diff.high_risk>0?"+":""}${r.diff.high_risk}), churn rate ${r.a.churn_rate}% to ${r.b.churn_rate}%, revenue at risk changed by ${fmtRs(r.diff.revenue_at_risk)}.`;},
    exportData:async(f)=>{window.location.href=`/api/export?format=${f}&segment=all`;return `Exporting the at-risk list as ${f.toUpperCase()} — check your downloads.`;},
    accuracy:async()=>{const d=await api<any>("/api/dashboard");
      return `Active model ${d.model}: accuracy ${pct(d.metrics.accuracy)}, precision ${pct(d.metrics.precision)}, recall ${pct(d.metrics.recall)}, F1 ${d.metrics.f1.toFixed(2)}, ROC-AUC ${d.metrics.rocAuc.toFixed(2)}, measured on ${d.metrics.testSize} held-out customers.`;},
    revenueAtRisk:async()=>{const d=await api<any>("/api/dashboard");
      return `Revenue at risk is ${fmtRs(d.revenueAtRisk)} per month from ${d.highRisk} high-risk customers.`;},
    retention:async()=>{const r=await api<any>("/api/retention");
      const c=Object.fromEntries(r.counts.map((x:any)=>[x.status,x.c]));
      return `Retention actions: ${c.saved||0} customers saved, ${c.contacted||0} contacted, ${c.pending||0} pending, ${c.lost||0} lost.`;},
    navigate:go,
  };

  return <div className="layout">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">R</div><div><strong>RetainIQ</strong><small>Churn Prediction &amp; Explainable AI</small></div></div>
      <nav>{NAV.map(n=><button key={n.id} className={`nav-item ${screen===n.id?"active":""}`} onClick={()=>go(n.id)}>
        <span className="nav-icon">{n.icon}</span><span>{n.label}</span></button>)}</nav>
      <div className="sidebar-foot"><small>Store customers · purchase-history tracking · monthly snapshots · manual or assistant, your choice</small></div>
    </aside>
    <main className="main">
      {error&&<div className="error-box">{error} <button className="btn small" onClick={refresh}>Retry</button></div>}
      {toast&&<div className="toast toast-ok">{toast}</div>}
      {!dash&&!error&&<div className="card pad">Loading customers, history and model…</div>}
      {dash&&screen==="dashboard"&&<Dashboard d={dash} go={go} openProfile={openProfile}/>}
      {dash&&screen==="data"&&<DataScreen refresh={refresh} toast={showToast}/>}
      {dash&&screen==="training"&&<Training refresh={refresh} toast={showToast}/>}
      {dash&&screen==="predict"&&<Predict/>}
      {dash&&screen==="atrisk"&&<AtRisk profileId={profileId} setProfileId={setProfileId} toast={showToast}/>}
      {dash&&screen==="explain"&&<Explain d={dash}/>}
      {dash&&screen==="retention"&&<Retention toast={showToast} openProfile={openProfile}/>}
      {dash&&screen==="history"&&<History/>}
    </main>
    <Assistant actions={actions}/>
  </div>;
}

function Dashboard({d,go,openProfile}:{d:any;go:(s:Screen)=>void;openProfile:(id:number)=>void}){
  return <div className="page">
    <div className="page-head"><div><h1>Dashboard</h1><p className="muted">Which store customers are slowly stopping coming — and why. History is kept month by month.</p></div>
      <div className="actions"><button className="btn" onClick={()=>go("history")}>Monthly history</button>
      <button className="btn primary" onClick={()=>go("atrisk")}>See customers at risk</button></div></div>
    <div className="kpi-grid">
      <div className="kpi"><span>Customers tracked</span><strong>{fmtNum(d.customers)}</strong><small>12 months of purchase history</small></div>
      <div className="kpi warn"><span>Churn rate</span><strong>{d.churnRate}%</strong><small>stopped coming to the store</small></div>
      <div className="kpi warn"><span>High-risk customers</span><strong>{d.highRisk}</strong><small>{d.mediumRisk} medium · {d.lowRisk} low</small></div>
      <div className="kpi warn"><span>Revenue at risk / month</span><strong>{fmtRs(d.revenueAtRisk)}</strong><small>historical monthly value of high-risk customers</small></div>
      <div className="kpi good"><span>Model accuracy</span><strong>{pct(d.metrics.accuracy)}</strong><small>{d.model} · F1 {d.metrics.f1.toFixed(2)} · held-out test</small></div>
      <div className="kpi good"><span>Customers saved</span><strong>{d.retention.saved||0}</strong><small>{d.retention.contacted||0} contacted · {d.retention.pending||0} pending</small></div>
    </div>
    <div className="grid-2">
      <section className="card pad"><h3>Monthly history — high-risk customers</h3>
        <Bars rows={d.snapshots.map((s:any)=>({label:s.label,value:s.high_risk,display:`${s.high_risk} high-risk · churn ${s.churn_rate}%`}))}/>
        <p className="muted small">Each month is a saved snapshot, never overwritten. Compare any two months in Reports / History.</p></section>
      <section className="card pad"><h3>Top customers at risk</h3>
        <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Risk</th><th>Last purchase</th><th></th></tr></thead>
        <tbody>{d.topRisk.map((c:any)=><tr key={c.id}><td><strong>#{c.id} {c.name}</strong><div className="cell-sub">{c.city}</div></td>
          <td><RiskBar pct={c.riskPct}/></td><td>{Math.round(c.features.recencyDays)} days ago</td>
          <td><button className="btn small" onClick={()=>openProfile(c.id)}>History</button></td></tr>)}</tbody></table></div></section>
    </div>
    <section className="card pad"><h3>What drives churn most?</h3>
      <Bars rows={d.importance.slice(0,6).map((i:any)=>({label:i.label,value:i.importance,display:i.importance.toFixed(1)+" pts avg impact"}))}/>
      <p className="muted small">Explainable AI: average risk change when a factor is replaced by a typical customer's value.</p></section>
  </div>;
}

function DataScreen({refresh,toast}:{refresh:()=>Promise<void>;toast:(t:string)=>void}){
  const[summary,setSummary]=useState<any>(null);const[preview,setPreview]=useState<any>(null);
  const[mapping,setMapping]=useState<Record<string,string>>({});const[busy,setBusy]=useState(false);const[err,setErr]=useState("");
  const load=useCallback(async()=>setSummary(await api("/api/data/summary")),[]);
  useEffect(()=>{void load();},[load]);
  async function onFile(f:File){setBusy(true);setErr("");
    try{const p=await api<any>("/api/upload/preview",{method:"POST",body:JSON.stringify({filename:f.name,contentBase64:await fileToBase64(f)})});
      setPreview(p);const m:Record<string,string>={};p.guesses.forEach((g:any)=>{if(g.field)m[g.column]=g.field;});setMapping(m);
    }catch(e:any){setErr(e.message);}finally{setBusy(false);}}
  async function confirm(){setBusy(true);setErr("");
    try{const r=await api<any>("/api/upload/confirm",{method:"POST",body:JSON.stringify({filename:preview.filename,rows:preview.rows,mapping})});
      toast(`Added ${r.added} uploaded customers (${r.skipped} skipped). They are now scored for churn risk.`);
      setPreview(null);await load();await refresh();
    }catch(e:any){setErr(e.message);}finally{setBusy(false);}}
  return <div className="page"><div className="page-head"><div><h1>Data / Upload</h1>
    <p className="muted">Built-in sample data is the main data — 600 store customers with 12 months of purchases. Uploading your own CSV/Excel is optional.</p></div></div>
    {err&&<div className="error-box">{err}</div>}
    <div className="grid-2">
      <section className="card pad"><h3>Built-in sample data</h3>
        {summary?<ul className="plain-list">{summary.bySource.map((s:any)=><li key={s.source}><strong>{s.source}</strong>: {s.c} customers, {s.churned||0} churned</li>)}
          <li><strong>{fmtNum(summary.purchases)}</strong> purchase records tracked month by month</li></ul>:<p>Loading…</p>}
        <button className="btn primary" disabled={busy} onClick={async()=>{if(!window.confirm("Reset to sample data? Uploaded customers and retention actions will be replaced."))return;
          setBusy(true);await api("/api/sample/load",{method:"POST"});await load();await refresh();setBusy(false);toast("Sample data reloaded and model retrained.");}}>
          Reload sample data</button></section>
      <section className="card pad"><h3>Upload your own customer file (optional)</h3>
        <p className="muted">CSV, Excel or JSON. Smart mapping guesses each column, shows its confidence, and asks you only about unsure columns. Your mapping is remembered for the same file format.</p>
        <label className="btn primary file-btn">Choose file…<input type="file" accept=".csv,.xlsx,.xls,.json" hidden
          onChange={e=>{const f=e.target.files?.[0];if(f)void onFile(f);}}/></label>
        {summary?.uploads?.length>0&&<><h4>Past uploads</h4><ul className="plain-list">{summary.uploads.map((u:any)=>
          <li key={u.id}>{u.filename} — {u.rows} customers added</li>)}</ul></>}
      </section>
    </div>
    {preview&&<section className="card pad"><h3>Smart mapping — {preview.filename} ({preview.rowCount} rows)</h3>
      <p className="muted">Check what the system understood. Fix any wrong column, then confirm. Nothing is added before you confirm.</p>
      <div className="mapping-grid">{preview.guesses.map((g:any)=><div className="map-card" key={g.column}>
        <div className="map-head"><strong>{g.column}</strong><span className={`badge ${g.confidence>=80?"badge-low2":g.confidence>=55?"badge-medium":"badge-high"}`}>{g.confidence}% sure</span></div>
        <small>{g.reason} · e.g. {g.samples.join(", ")}</small>
        <select value={mapping[g.column]||""} onChange={e=>setMapping({...mapping,[g.column]:e.target.value})}>
          <option value="">— ignore this column —</option>
          {Object.entries(preview.fieldLabels).map(([k,v]:any)=><option key={k} value={k}>{v}</option>)}
        </select></div>)}</div>
      <div className="actions"><button className="btn primary" disabled={busy} onClick={confirm}>Confirm mapping &amp; add customers</button>
      <button className="btn" onClick={()=>setPreview(null)}>Cancel</button></div></section>}
  </div>;
}

function Training({refresh,toast}:{refresh:()=>Promise<void>;toast:(t:string)=>void}){
  const[data,setData]=useState<any>(null);const[busy,setBusy]=useState(false);
  const load=useCallback(async()=>setData(await api("/api/model")),[]);
  useEffect(()=>{void load();},[load]);
  const latest=data?.models?.slice(0,2)||[];
  return <div className="page"><div className="page-head"><div><h1>Model Training</h1>
    <p className="muted">Two models trained in pure TypeScript, compared on held-out customers they never saw. Real measured numbers only.</p></div>
    <button className="btn primary" disabled={busy} onClick={async()=>{setBusy(true);
      const r=await api<any>("/api/model/train",{method:"POST"});await load();await refresh();setBusy(false);
      toast(`Retrained. Active model: ${r.active.label} (accuracy ${pct(r.active.metrics.accuracy)}).`);}}>
      {busy?"Training…":"Train / retrain models"}</button></div>
    <div className="grid-2">{latest.map((m:any)=><section className="card pad" key={m.id}>
      <h3>{m.label} {m.active?<span className="badge badge-low2">active</span>:null}</h3>
      <div className="kpi-grid">
        {[["Accuracy",pct(m.metrics.accuracy)],["Precision",pct(m.metrics.precision)],["Recall",pct(m.metrics.recall)],
          ["F1 score",m.metrics.f1.toFixed(3)],["ROC-AUC",m.metrics.rocAuc.toFixed(3)],
          ["Train / test",`${m.metrics.trainSize} / ${m.metrics.testSize}`]].map(([k,v])=>
          <div className="kpi" key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div>
      <h4>Confusion matrix (held-out test)</h4>
      <div className="table-wrap"><table><thead><tr><th></th><th>Predicted churn</th><th>Predicted stay</th></tr></thead><tbody>
        <tr><td><strong>Actually churned</strong></td><td>{m.metrics.confusion.tp} caught</td><td>{m.metrics.confusion.fn} missed</td></tr>
        <tr><td><strong>Actually stayed</strong></td><td>{m.metrics.confusion.fp} false alarm</td><td>{m.metrics.confusion.tn} correct</td></tr>
      </tbody></table></div>
      <h4>ROC curve</h4>
      <svg viewBox="0 0 100 100" className="chart" style={{width:"100%",maxWidth:320,background:"#fff",border:"1px solid var(--line)",borderRadius:12}}>
        <line x1="0" y1="100" x2="100" y2="0" stroke="#d6cdb4" strokeDasharray="3 3"/>
        <polyline fill="none" stroke="#0f766e" strokeWidth="2.5"
          points={m.metrics.roc.map((p:any)=>`${p.fpr*100},${100-p.tpr*100}`).join(" ")}/></svg>
      <p className="muted small">Trained {new Date(m.created_at).toLocaleString()}</p>
    </section>)}</div>
    {!latest.length&&<div className="card pad">No model yet — press Train.</div>}
  </div>;
}

const PREDICT_FIELDS:[string,string,number,number,number][]=[
 ["recencyDays","Days since last purchase",0,365,1],["visitsPerMonth","Visits per month (recent)",0,15,0.5],
 ["visitTrend","Visit trend (1 = same as before)",0,2,0.05],["avgBasket","Average basket (Rs)",0,15000,100],
 ["basketTrend","Basket trend (1 = same)",0,2,0.05],["tenureMonths","Customer for (months)",0,60,1],
 ["totalSpent","Total spent so far (Rs)",0,500000,1000],["categories","Categories bought",0,8,1],
 ["complaints","Complaints / returns",0,10,1],["discountRate","Discount use (0–1)",0,1,0.05],
 ["distanceKm","Distance from store (km)",0,20,0.5]];
function Predict(){
  const[form,setForm]=useState<any>({recencyDays:58,visitsPerMonth:1,visitTrend:0.35,avgBasket:1400,basketTrend:0.6,tenureMonths:14,totalSpent:85000,categories:3,complaints:2,discountRate:0.5,loyalty:0,distanceKm:4.5});
  const[result,setResult]=useState<any>(null);
  const run=useCallback(async(f:any)=>setResult(await api("/api/predict",{method:"POST",body:JSON.stringify(f)})),[]);
  useEffect(()=>{void run(form);},[]); // eslint-disable-line
  return <div className="page"><div className="page-head"><div><h1>Predict Customer</h1>
    <p className="muted">Describe one customer from his purchase history and get instant risk with plain-word reasons.</p></div></div>
    <div className="grid-2">
      <section className="card pad"><h3>Customer history</h3>
        {PREDICT_FIELDS.map(([k,label,min,max,step])=><div className="slider-row" key={k}>
          <label>{label}</label>
          <input type="range" min={min} max={max} step={step} value={form[k]}
            onChange={e=>{const f={...form,[k]:Number(e.target.value)};setForm(f);void run(f);}}/>
          <input type="number" value={form[k]} step={step} style={{width:90}}
            onChange={e=>{const f={...form,[k]:Number(e.target.value)};setForm(f);void run(f);}}/></div>)}
        <label className="speak-toggle"><input type="checkbox" checked={!!form.loyalty}
          onChange={e=>{const f={...form,loyalty:e.target.checked?1:0};setForm(f);void run(f);}}/> Loyalty member</label>
      </section>
      <section className="card pad"><h3>Prediction</h3>
        {result?<><RiskBar pct={result.riskPct}/><p><Badge seg={result.segment}/> <span className="muted">by {result.model}</span></p>
          <h4>Why? (explainable AI)</h4><Reasons reasons={result.reasons}/>
          <div className="info-box"><strong>Suggested action:</strong> {result.offer}</div></>
        :<p>Predicting…</p>}
      </section>
    </div></div>;
}

function AtRisk({profileId,setProfileId,toast}:{profileId:number|null;setProfileId:(n:number|null)=>void;toast:(t:string)=>void}){
  const[seg,setSeg]=useState("all");const[q,setQ]=useState("");const[data,setData]=useState<any>(null);
  const load=useCallback(async()=>setData(await api(`/api/customers?segment=${seg}&q=${encodeURIComponent(q)}`)),[seg,q]);
  useEffect(()=>{const t=setTimeout(()=>void load(),250);return()=>clearTimeout(t);},[load]);
  return <div className="page"><div className="page-head"><div><h1>Customers at Risk</h1>
    <p className="muted">Sorted by churn risk. Open a customer to see his full purchase-history timeline, month by month.</p></div>
    <div className="actions"><a className="btn" href="/api/export?format=csv">Export CSV</a>
    <a className="btn" href="/api/export?format=xlsx">Export Excel</a></div></div>
    {profileId!==null&&<Profile id={profileId} close={()=>setProfileId(null)} toast={toast}/>}
    <div className="toolbar filters">
      {["all","high","medium","low"].map(s=><button key={s} className={`btn small ${seg===s?"primary":""}`} onClick={()=>setSeg(s)}>{s} risk</button>)}
      <input placeholder="Search name or customer number…" value={q} onChange={e=>setQ(e.target.value)} style={{flex:1,minWidth:200}}/>
      <span className="muted">{data?`${data.total} customers`:""}</span></div>
    <section className="card table-card"><div className="table-wrap"><table>
      <thead><tr><th>Customer</th><th>Risk</th><th>Segment</th><th>Last purchase</th><th>Visits/mo</th><th>Visit trend</th><th>Avg basket</th><th>Value/mo</th><th></th></tr></thead>
      <tbody>{(data?.customers||[]).slice(0,60).map((c:any)=><tr key={c.id}>
        <td><strong>#{c.id} {c.name}</strong><div className="cell-sub">{c.city} · {c.source}</div></td>
        <td><RiskBar pct={c.riskPct}/></td><td><Badge seg={c.segment}/></td>
        <td>{Math.round(c.features.recencyDays)} days ago</td><td>{c.features.visitsPerMonth}</td>
        <td>{Math.round(c.features.visitTrend*100)}% of earlier</td><td>{fmtRs(c.features.avgBasket)}</td>
        <td>{fmtRs(c.monthlySpend)}</td>
        <td><button className="btn small" onClick={()=>setProfileId(c.id)}>History</button></td></tr>)}
      </tbody></table></div>
      {data&&data.customers.length===0&&<p className="pad muted">No customers match. Try another segment or search.</p>}
    </section></div>;
}

function Profile({id,close,toast}:{id:number;close:()=>void;toast:(t:string)=>void}){
  const[p,setP]=useState<any>(null);const[err,setErr]=useState("");
  useEffect(()=>{api<any>(`/api/customers/${id}`).then(setP).catch(e=>setErr(e.message));},[id]);
  if(err)return <div className="error-box">{err}</div>;
  if(!p)return <section className="card pad">Loading customer history…</section>;
  return <section className="card pad" style={{borderColor:"#d97706"}}>
    <div className="page-head"><div><h3 style={{margin:0}}>#{p.customer.id} {p.customer.name} — purchase-history timeline</h3>
      <p className="muted">{p.customer.city} · joined {["","Month 1","Month 2","Month 3","Month 4","Month 5","Month 6","Month 7","Month 8","Month 9","Month 10","Month 11","Month 12"][p.customer.joinedMonth]}
      · {p.customer.loyalty?"loyalty member":"not a loyalty member"} · {p.totalVisits} visits · {fmtRs(p.totalSpent)} total spent</p></div>
      <button className="btn" onClick={close}>Close</button></div>
    <div className="grid-2">
      <div><RiskBar pct={p.prediction.riskPct}/><p><Badge seg={p.prediction.segment}/></p>
        <h4>Why this risk?</h4><Reasons reasons={p.prediction.reasons}/>
        <div className="info-box"><strong>Suggested action:</strong> {p.prediction.offer}</div>
        <button className="btn primary" onClick={async()=>{
          await api("/api/retention",{method:"POST",body:JSON.stringify({customerId:id,offer:p.prediction.offer})});
          toast(`Retention action created for ${p.customer.name}. Track it in Retention Actions.`);}}>
          Create retention action</button></div>
      <div><h4>Favourite categories</h4>
        <Bars rows={p.favouriteCategories.map((f:any)=>({label:f.category,value:f.spent,display:fmtRs(f.spent)}))}/>
        <h4>Recent purchases</h4><ul className="plain-list">{p.recentPurchases.slice(0,6).map((x:any,i:number)=>
          <li key={i}>Month {x.month}, day {x.day} — {x.category}, {x.items} items, {fmtRs(x.amount)}</li>)}</ul></div>
    </div>
    <h4>Month by month — what he bought, and how risk progressed</h4>
    <div className="timeline">{p.timeline.map((t:any)=><div key={t.month} className={`tl-month ${t.visits===0?"empty":""}`}>
      <strong>{t.label}</strong>
      <div>{t.visits} visits · {fmtRs(t.spent)}</div>
      <small>{t.categories.join(", ")||"did not come"}</small>
      <div>{t.riskPct===null?<small>not joined yet</small>:<RiskBar pct={t.riskPct}/>}</div>
    </div>)}</div>
  </section>;
}

function Explain({d}:{d:any}){
  const[top,setTop]=useState<any>(null);const[changes,setChanges]=useState<any>({});
  const[whatIf,setWhatIf]=useState<any>(null);
  useEffect(()=>{api<any>("/api/customers?segment=high").then(r=>setTop(r.customers[0]));},[]);
  async function apply(ch:any){setChanges(ch);if(!top)return;
    setWhatIf(await api("/api/whatif",{method:"POST",body:JSON.stringify({base:top.features,changes:ch})}));}
  const sliders:[string,string,number,number,number][]=[
    ["recencyDays","Days since last purchase",0,180,1],["visitsPerMonth","Visits per month",0,12,0.5],
    ["avgBasket","Average basket (Rs)",0,12000,100],["discountRate","Discount use",0,1,0.05],["loyalty","Loyalty member (0/1)",0,1,1]];
  return <div className="page"><div className="page-head"><div><h1>Explainability</h1>
    <p className="muted">No black box: every prediction shows plain-word reasons, and the what-if simulator shows how risk changes.</p></div></div>
    <div className="grid-2">
      <section className="card pad"><h3>Global feature importance ({d.model})</h3>
        <Bars rows={d.importance.map((i:any)=>({label:i.label,value:i.importance,display:i.importance.toFixed(1)+" pts"}))}/>
        <p className="muted small">SHAP-style contribution: average risk change (points) when that factor is replaced by a typical customer's value.</p></section>
      <section className="card pad"><h3>What-if simulator{top?` — ${top.name} (#${top.id}, ${top.riskPct}% risk)`:""}</h3>
        {top?sliders.map(([k,label,min,max,step])=><div className="slider-row" key={k}><label>{label}</label>
          <input type="range" min={min} max={max} step={step} value={changes[k]??top.features[k]}
            onChange={e=>void apply({...changes,[k]:Number(e.target.value)})}/>
          <strong>{changes[k]??top.features[k]}</strong></div>):<p>Loading…</p>}
        {whatIf&&<><RiskBar pct={whatIf.after.riskPct}/>
          <p>Risk moves <strong>{whatIf.before.riskPct}% → {whatIf.after.riskPct}%</strong>
          ({whatIf.deltaPct>0?"+":""}{whatIf.deltaPct} points) with these changes.</p>
          <Reasons reasons={whatIf.after.reasons.slice(0,4)}/></>}
        {!whatIf&&<p className="muted">Move a slider — for example bring him back to the store (days since last purchase to 0) and watch risk fall.</p>}
      </section>
    </div></div>;
}

function Retention({toast,openProfile}:{toast:(t:string)=>void;openProfile:(id:number)=>void}){
  const[data,setData]=useState<any>(null);
  const load=useCallback(async()=>setData(await api("/api/retention")),[]);
  useEffect(()=>{void load();},[load]);
  async function setStatus(id:number,status:string){
    await api(`/api/retention/${id}`,{method:"PATCH",body:JSON.stringify({status})});
    toast(`Action marked ${status}.`);await load();}
  const counts=Object.fromEntries((data?.counts||[]).map((c:any)=>[c.status,c.c]));
  return <div className="page"><div className="page-head"><div><h1>Retention Actions</h1>
    <p className="muted">Bring customers back before they stop coming — suggested offers, then track who was contacted and saved.</p></div></div>
    <div className="kpi-grid">{["pending","contacted","saved","lost"].map(s=>
      <div className="kpi" key={s}><span>{s}</span><strong>{counts[s]||0}</strong></div>)}</div>
    <div className="grid-2">
      <section className="card pad"><h3>Suggested next actions</h3>
        {(data?.suggestions||[]).map((c:any)=><div className="reason" key={c.id}>
          <span className="grow"><strong>#{c.id} {c.name}</strong> <Badge seg={c.segment}/> {c.riskPct}%
            <div className="cell-sub">{c.offer}</div></span>
          <button className="btn small" onClick={()=>openProfile(c.id)}>History</button>
          <button className="btn small primary" onClick={async()=>{
            await api("/api/retention",{method:"POST",body:JSON.stringify({customerId:c.id,offer:c.offer})});
            toast(`Retention action created for ${c.name}.`);await load();}}>Add action</button></div>)}
      </section>
      <section className="card pad"><h3>Action tracking</h3>
        {(data?.actions||[]).length===0&&<p className="muted">No actions yet. Add one from the suggestions.</p>}
        {(data?.actions||[]).map((a:any)=><div className="reason" key={a.id}>
          <span className="grow"><strong>{a.name}</strong> <span className="badge badge-medium">{a.status}</span>
            <div className="cell-sub">{a.offer}</div></span>
          <select value={a.status} onChange={e=>void setStatus(a.id,e.target.value)}>
            {["pending","contacted","saved","lost"].map(s=><option key={s}>{s}</option>)}</select></div>)}
      </section>
    </div></div>;
}

function History(){
  const[data,setData]=useState<any>(null);const[a,setA]=useState(6);const[b,setB]=useState(12);const[cmp,setCmp]=useState<any>(null);
  useEffect(()=>{api<any>("/api/history").then(setData);},[]);
  useEffect(()=>{api<any>(`/api/history/compare?a=${a}&b=${b}`).then(setCmp).catch(()=>setCmp(null));},[a,b]);
  return <div className="page"><div className="page-head"><div><h1>Reports / History</h1>
    <p className="muted">Monthly snapshots are kept forever — Month 1, Month 2, Month 3… New data or retraining never overwrites history.</p></div>
    <div className="actions"><a className="btn" href="/api/export?format=csv&segment=high">Export high-risk CSV</a>
    <a className="btn" href="/api/export?format=xlsx&segment=high">Export high-risk Excel</a></div></div>
    <section className="card table-card"><div className="table-wrap"><table>
      <thead><tr><th>Month</th><th>Customers</th><th>Churn rate</th><th>High-risk</th><th>Medium</th><th>Revenue at risk</th><th>Saved</th><th>Lost that month</th><th>Model accuracy</th></tr></thead>
      <tbody>{(data?.snapshots||[]).map((s:any)=><tr key={s.month}><td><strong>{s.label}</strong></td><td>{s.customers}</td>
        <td>{s.churn_rate}%</td><td>{s.high_risk}</td><td>{s.medium_risk}</td><td>{fmtRs(s.revenue_at_risk)}</td>
        <td>{s.saved}</td><td>{s.lost}</td><td>{pct(s.accuracy)}</td></tr>)}</tbody></table></div></section>
    <div className="grid-2">
      <section className="card pad"><h3>Compare two months</h3>
        <div className="actions"><label>From <select value={a} onChange={e=>setA(Number(e.target.value))}>
          {[4,5,6,7,8,9,10,11,12].map(m=><option key={m} value={m}>Month {m}</option>)}</select></label>
        <label>To <select value={b} onChange={e=>setB(Number(e.target.value))}>
          {[4,5,6,7,8,9,10,11,12].map(m=><option key={m} value={m}>Month {m}</option>)}</select></label></div>
        {cmp&&<ul className="plain-list">
          <li>High-risk customers: {cmp.a.high_risk} → {cmp.b.high_risk} ({cmp.diff.high_risk>0?"+":""}{cmp.diff.high_risk})</li>
          <li>Churn rate: {cmp.a.churn_rate}% → {cmp.b.churn_rate}%</li>
          <li>Revenue at risk: {fmtRs(cmp.a.revenue_at_risk)} → {fmtRs(cmp.b.revenue_at_risk)}</li>
          <li>Customers tracked: {cmp.a.customers} → {cmp.b.customers}</li></ul>}
      </section>
      <section className="card pad"><h3>Training history</h3>
        <ul className="plain-list">{(data?.trainings||[]).map((t:any)=><li key={t.id}>
          <strong>{t.label}</strong>{t.active?" (active)":""} — accuracy {pct(t.metrics.accuracy)}, F1 {t.metrics.f1.toFixed(2)}
          <div className="cell-sub">{new Date(t.created_at).toLocaleString()}</div></li>)}</ul>
      </section>
    </div></div>;
}
