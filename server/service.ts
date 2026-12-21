import type { DB } from "./db.js";
import { generateSample, featuresAsOf, MONTH_LABELS } from "./sample.js";
import { trainLogistic, trainForest, predictWith, explain, segment, offerFor, FEATURES, type FeatureVec, type TrainedModel } from "./model.js";
import * as XLSX from "xlsx";
import { guessMapping, FIELD_LABELS, type FieldKey } from "../shared/mapping.js";

export interface CustomerRow{id:number;name:string;city:string;joined_month:number;loyalty:number;distance_km:number;complaints:number;discount_rate:number;churned:number|null;source:string;features:string|null}
const now=()=>new Date().toISOString();
export function seed(db:DB,force=false){
  const c=(db.prepare("SELECT COUNT(*) c FROM customers").get() as any).c;
  if(c>0&&!force)return{seeded:false,customers:c};
  db.exec("DELETE FROM retention;DELETE FROM purchases;DELETE FROM customers;DELETE FROM models;DELETE FROM snapshots;");
  const data=generateSample();
  const insC=db.prepare("INSERT INTO customers(name,city,joined_month,loyalty,distance_km,complaints,discount_rate,churned,source) VALUES(?,?,?,?,?,?,?,?, 'sample')");
  const insP=db.prepare("INSERT INTO purchases(customer_id,month,day,category,items,amount) VALUES(?,?,?,?,?,?)");
  db.transaction(()=>{for(const cu of data){const id=Number(insC.run(cu.name,cu.city,cu.joinedMonth,cu.loyalty,cu.distanceKm,cu.complaints,cu.discountRate,cu.churned).lastInsertRowid);
    for(const p of cu.purchases)insP.run(id,p.month,p.day,p.category,p.items,p.amount);}})();
  const trained=trainAll(db);
  buildSnapshots(db,trained.active);
  // seed some retention history so tracking shows results
  const risk=atRisk(db,40).filter(r=>r.segment==="high").slice(0,18);
  const ins=db.prepare("INSERT INTO retention(customer_id,offer,status,created_at,updated_at) VALUES(?,?,?,?,?)");
  risk.forEach((r,i)=>ins.run(r.id,r.offer,i%3===0?"saved":i%3===1?"contacted":"pending",now(),now()));
  const savedCount=(db.prepare("SELECT COUNT(*) c FROM retention WHERE status='saved'").get() as any).c;
  db.prepare("UPDATE snapshots SET saved=? WHERE month=12").run(savedCount);
  return{seeded:true,customers:data.length,activeModel:trained.active.label,metrics:trained.active.metrics};
}
export function customerFeatures(db:DB,c:CustomerRow,asOf=12):FeatureVec{
  if(c.source==="upload"&&c.features)return JSON.parse(c.features);
  const purchases=db.prepare("SELECT month,day,category,amount FROM purchases WHERE customer_id=? ORDER BY month,day").all(c.id) as any[];
  return featuresAsOf({joinedMonth:c.joined_month,loyalty:c.loyalty,distanceKm:c.distance_km,complaints:c.complaints,discountRate:c.discount_rate},purchases,asOf);
}
export function allCustomers(db:DB){return db.prepare("SELECT * FROM customers ORDER BY id").all() as CustomerRow[];}
export function trainAll(db:DB){
  const rows:FeatureVec[]=[],y:number[]=[];
  for(const c of allCustomers(db)){if(c.churned===null)continue;rows.push(customerFeatures(db,c));y.push(c.churned);}
  if(rows.length<40)throw new Error("Not enough labelled customers to train (need at least 40).");
  const models=[trainLogistic(rows,y),trainForest(rows,y)];
  const active=[...models].sort((a,b)=>b.metrics.f1-a.metrics.f1)[0];
  db.prepare("UPDATE models SET active=0").run();
  const ins=db.prepare("INSERT INTO models(created_at,kind,label,metrics,params,medians,importance,active) VALUES(?,?,?,?,?,?,?,?)");
  for(const m of models)ins.run(now(),m.kind,m.label,JSON.stringify(m.metrics),JSON.stringify(m.params),JSON.stringify(m.medians),JSON.stringify(m.importance),m===active?1:0);
  return{models:models.map(stripModel),active:stripModel(active)};
}
const stripModel=(m:TrainedModel)=>({kind:m.kind,label:m.label,metrics:m.metrics,importance:m.importance});
export function activeModel(db:DB){
  const r=db.prepare("SELECT * FROM models WHERE active=1 ORDER BY id DESC").get() as any;
  if(!r)throw new Error("No trained model yet. Train the model first.");
  return{...r,metrics:JSON.parse(r.metrics),params:JSON.parse(r.params),medians:JSON.parse(r.medians),importance:JSON.parse(r.importance)};
}
export function predict(db:DB,features:FeatureVec){
  const m=activeModel(db);const clean=sanitize(features);
  const ex=explain(m.kind,m.params,m.medians,clean);const seg=segment(ex.risk);
  return{risk:+ex.risk.toFixed(4),riskPct:Math.round(ex.risk*100),segment:seg,offer:offerFor(seg),
    reasons:ex.reasons.slice(0,6),model:m.label,features:clean};
}
export function sanitize(f:Partial<FeatureVec>):FeatureVec{
  const d:FeatureVec={tenureMonths:12,recencyDays:30,visitsPerMonth:3,visitTrend:1,avgBasket:2500,basketTrend:1,totalSpent:60000,categories:4,complaints:0,discountRate:0.25,loyalty:0,distanceKm:2};
  const o={...d};for(const k of FEATURES){const v=Number((f as any)[k]);if(Number.isFinite(v))o[k]=v;}
  o.recencyDays=Math.min(720,Math.max(0,o.recencyDays));o.visitsPerMonth=Math.min(40,Math.max(0,o.visitsPerMonth));
  o.visitTrend=Math.min(4,Math.max(0,o.visitTrend));o.basketTrend=Math.min(4,Math.max(0,o.basketTrend));
  o.avgBasket=Math.min(200000,Math.max(0,o.avgBasket));o.discountRate=Math.min(1,Math.max(0,o.discountRate>1?o.discountRate/100:o.discountRate));
  o.loyalty=o.loyalty?1:0;o.complaints=Math.min(50,Math.max(0,o.complaints));o.tenureMonths=Math.min(240,Math.max(0,o.tenureMonths));
  o.categories=Math.min(30,Math.max(0,o.categories));o.distanceKm=Math.min(200,Math.max(0,o.distanceKm));o.totalSpent=Math.max(0,o.totalSpent);
  return o;
}
export function atRisk(db:DB,limit=1000){
  const m=activeModel(db);
  return allCustomers(db).map(c=>{
    const f=customerFeatures(db,c);const risk=predictWith(m.kind,m.params,f);const seg=segment(risk);
    const monthlySpend=Math.round(f.totalSpent/Math.max(1,f.tenureMonths)); // historical monthly value
    return{id:c.id,name:c.name,city:c.city,source:c.source,churned:c.churned,risk:+risk.toFixed(4),riskPct:Math.round(risk*100),
      segment:seg,offer:offerFor(seg),monthlySpend,features:f};
  }).sort((a,b)=>b.risk-a.risk).slice(0,limit);
}
export function buildSnapshots(db:DB,active?:any){
  const m=active?{kind:active.kind,params:JSON.parse((db.prepare("SELECT params FROM models WHERE active=1").get() as any).params),metrics:active.metrics}:activeModel(db);
  const customers=allCustomers(db).filter(c=>c.source==="sample");
  const ins=db.prepare(`INSERT OR IGNORE INTO snapshots(month,label,customers,churn_rate,high_risk,medium_risk,revenue_at_risk,saved,lost,accuracy,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  // purchases grouped once
  const byCust=new Map<number,any[]>();
  for(const p of db.prepare("SELECT * FROM purchases ORDER BY month,day").all() as any[]){
    if(!byCust.has(p.customer_id))byCust.set(p.customer_id,[]);byCust.get(p.customer_id)!.push(p);}
  for(let month=4;month<=12;month++){
    let high=0,med=0,rev=0,lost=0,activeCount=0,stopped=0;
    for(const c of customers){
      if(c.joined_month>month)continue;activeCount++;
      const ps=byCust.get(c.id)||[];
      const f=featuresAsOf({joinedMonth:c.joined_month,loyalty:c.loyalty,distanceKm:c.distance_km,complaints:c.complaints,discountRate:c.discount_rate},ps,month);
      const risk=predictWith(m.kind,m.params,f);const seg=segment(risk);
      if(seg==="high"){high++;rev+=Math.round(f.totalSpent/Math.max(1,f.tenureMonths));}else if(seg==="medium")med++;
      const last=ps.length?ps[ps.length-1].month:0;
      if(last===month&&month<12)lost++; // bought this month, never again
      if(last>0&&last<=month-2)stopped++; // no purchase for 2+ months = churned by then
    }
    const churnRate=activeCount?+(stopped/activeCount*100).toFixed(1):0;
    ins.run(month,MONTH_LABELS[month-1],activeCount,churnRate,high,med,rev,0,lost,m.metrics.accuracy,now());
  }
  return db.prepare("SELECT * FROM snapshots ORDER BY month").all();
}
export function dashboard(db:DB){
  const risk=atRisk(db);const m=activeModel(db);
  const high=risk.filter(r=>r.segment==="high"),med=risk.filter(r=>r.segment==="medium");
  const labelled=risk.filter(r=>r.churned!==null);
  const ret=db.prepare("SELECT status,COUNT(*) c FROM retention GROUP BY status").all() as any[];
  return{customers:risk.length,churnRate:labelled.length?+(labelled.filter(r=>r.churned).length/labelled.length*100).toFixed(1):0,
    highRisk:high.length,mediumRisk:med.length,lowRisk:risk.length-high.length-med.length,
    revenueAtRisk:high.reduce((s,r)=>s+r.monthlySpend,0),model:m.label,metrics:m.metrics,importance:m.importance,
    snapshots:db.prepare("SELECT * FROM snapshots ORDER BY month").all(),
    retention:Object.fromEntries(ret.map(r=>[r.status,r.c])),
    topRisk:risk.slice(0,8)};
}
export function customerProfile(db:DB,id:number){
  const c=db.prepare("SELECT * FROM customers WHERE id=?").get(id) as CustomerRow|undefined;
  if(!c)throw new Error("Customer not found.");
  const purchases=db.prepare("SELECT * FROM purchases WHERE customer_id=? ORDER BY month,day").all(id) as any[];
  const m=activeModel(db);
  const byMonth=MONTH_LABELS.map((label,i)=>{
    const month=i+1;const ps=purchases.filter(p=>p.month===month);
    const f=featuresAsOf({joinedMonth:c.joined_month,loyalty:c.loyalty,distanceKm:c.distance_km,complaints:c.complaints,discountRate:c.discount_rate},purchases,month);
    return{month,label,visits:ps.length,spent:ps.reduce((s,p)=>s+p.amount,0),
      categories:[...new Set(ps.map(p=>p.category))],
      riskPct:c.joined_month<=month?Math.round(predictWith(m.kind,m.params,f)*100):null};
  });
  const fav=new Map<string,number>();purchases.forEach(p=>fav.set(p.category,(fav.get(p.category)||0)+p.amount));
  const pred=predict(db,customerFeatures(db,c));
  return{customer:{id:c.id,name:c.name,city:c.city,joinedMonth:c.joined_month,loyalty:!!c.loyalty,distanceKm:c.distance_km,source:c.source,churned:c.churned},
    totalSpent:purchases.reduce((s,p)=>s+p.amount,0),totalVisits:purchases.length,
    favouriteCategories:[...fav.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([category,spent])=>({category,spent})),
    timeline:byMonth,recentPurchases:purchases.slice(-12).reverse(),prediction:pred,
    retention:db.prepare("SELECT * FROM retention WHERE customer_id=? ORDER BY id DESC").all(id)};
}
// ---- Upload with smart mapping ----
export function parseUpload(filename:string,buf:Buffer){
  let rows:Record<string,unknown>[]=[];
  if(/\.json$/i.test(filename)){const j=JSON.parse(buf.toString("utf8"));rows=Array.isArray(j)?j:j.rows||[];}
  else{const wb=XLSX.read(buf,{type:"buffer"});const ws=wb.Sheets[wb.SheetNames[0]];rows=XLSX.utils.sheet_to_json(ws,{defval:""});}
  if(!rows.length)throw new Error("That file has no data rows.");
  if(rows.length>5000)throw new Error("File too large: maximum 5,000 rows.");
  const columns=Object.keys(rows[0]);
  return{columns,rows};
}
export function uploadPreview(db:DB,filename:string,buf:Buffer){
  const{columns,rows}=parseUpload(filename,buf);
  const fp=columns.map(c=>c.toLowerCase().trim()).sort().join("|");
  const remembered=db.prepare("SELECT mapping FROM mapping_memory WHERE fingerprint=?").get(fp) as any;
  const guesses=guessMapping(columns,rows);
  if(remembered){const map=JSON.parse(remembered.mapping);
    guesses.forEach(g=>{if(map[g.column]){g.field=map[g.column];g.confidence=100;g.reason="Remembered from your previous file with the same columns";}});}
  return{filename,columns,rowCount:rows.length,guesses,preview:rows.slice(0,5),fieldLabels:FIELD_LABELS,
    rows:rows.slice(0,5000)}; // returned to client to confirm mapping, then sent back
}
export function confirmUpload(db:DB,filename:string,rows:Record<string,unknown>[],mapping:Record<string,string>){
  const fields=new Set(Object.values(mapping));
  const needed=["recencyDays","visitsPerMonth","avgBasket"];
  const missing=needed.filter(f=>!fields.has(f));
  if(missing.length)throw new Error(`Please map these important columns first: ${missing.map(f=>FIELD_LABELS[f as FieldKey]).join(", ")}`);
  const inv:Record<string,string>={};Object.entries(mapping).forEach(([col,f])=>{if(f)inv[f]=col;});
  const ins=db.prepare("INSERT INTO customers(name,city,joined_month,loyalty,distance_km,complaints,discount_rate,churned,source,features) VALUES(?,?,?,?,?,?,?,?, 'upload',?)");
  let added=0,skipped=0;
  db.transaction(()=>{for(const r of rows){
    const get=(f:string)=>inv[f]!==undefined?r[inv[f]]:undefined;
    const num=(f:string,d:number)=>{const v=parseFloat(String(get(f)??"").replace(/[^0-9.\-]/g,""));return Number.isFinite(v)?v:d;};
    if(get("recencyDays")===undefined||String(get("recencyDays")).trim()===""){skipped++;continue;}
    const f=sanitize({tenureMonths:num("tenureMonths",12),recencyDays:num("recencyDays",30),visitsPerMonth:num("visitsPerMonth",3),
      visitTrend:num("visitTrend",1),avgBasket:num("avgBasket",2500),basketTrend:num("basketTrend",1),totalSpent:num("totalSpent",0),
      categories:num("categories",3),complaints:num("complaints",0),discountRate:num("discountRate",0.25),
      loyalty:/^(1|yes|true|y)$/i.test(String(get("loyalty")??""))?1:0,distanceKm:num("distanceKm",2)});
    const labelRaw=get("churned");const churned=labelRaw===undefined||String(labelRaw).trim()===""?null:(/^(1|yes|true|y|churned)$/i.test(String(labelRaw).trim())?1:0);
    ins.run(String(get("name")||`Uploaded customer ${added+1}`),"",Math.max(1,13-Math.round(f.tenureMonths)),f.loyalty,f.distanceKm,f.complaints,f.discountRate,churned,JSON.stringify(f));
    added++;
  }})();
  const fp=Object.keys(rows[0]||{}).map(c=>c.toLowerCase().trim()).sort().join("|");
  db.prepare("INSERT OR REPLACE INTO mapping_memory(fingerprint,mapping) VALUES(?,?)").run(fp,JSON.stringify(mapping));
  db.prepare("INSERT INTO uploads(filename,rows,created_at) VALUES(?,?,?)").run(filename,added,now());
  return{added,skipped};
}
export function exportAtRisk(db:DB,format:"csv"|"xlsx",segmentFilter="all"){
  let rows=atRisk(db);if(segmentFilter!=="all")rows=rows.filter(r=>r.segment===segmentFilter);
  const data=rows.map(r=>({id:r.id,name:r.name,city:r.city,risk_pct:r.riskPct,segment:r.segment,monthly_spend_rs:r.monthlySpend,
    days_since_last_purchase:Math.round(r.features.recencyDays),visits_per_month:r.features.visitsPerMonth,
    avg_basket_rs:Math.round(r.features.avgBasket),suggested_offer:r.offer}));
  if(format==="csv"){
    const head=Object.keys(data[0]||{id:""}).join(",");
    const esc=(v:any)=>`"${String(v??"").replace(/"/g,'""')}"`;
    return{content:[head,...data.map(d=>Object.values(d).map(esc).join(","))].join("\n"),type:"text/csv",filename:"customers-at-risk.csv",rows:data.length};
  }
  const ws=XLSX.utils.json_to_sheet(data);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"At Risk");
  return{content:XLSX.write(wb,{type:"buffer",bookType:"xlsx"}) as Buffer,
    type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",filename:"customers-at-risk.xlsx",rows:data.length};
}
