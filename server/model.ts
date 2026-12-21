// Pure-TypeScript ML: logistic regression + random forest, honest held-out metrics,
// model-agnostic SHAP-style contributions (feature replaced by typical value).
export const FEATURES = [
  "tenureMonths","recencyDays","visitsPerMonth","visitTrend","avgBasket","basketTrend",
  "totalSpent","categories","complaints","discountRate","loyalty","distanceKm",
] as const;
export type FeatureKey = typeof FEATURES[number];
export type FeatureVec = Record<FeatureKey, number>;
export const FEATURE_LABELS: Record<FeatureKey,string> = {
  tenureMonths:"How long a customer (months)", recencyDays:"Days since last purchase",
  visitsPerMonth:"Visits per month (recent)", visitTrend:"Visit trend (recent vs earlier)",
  avgBasket:"Average basket (Rs)", basketTrend:"Basket trend (recent vs earlier)",
  totalSpent:"Total spent so far (Rs)", categories:"Categories bought",
  complaints:"Complaints / returns", discountRate:"Discount use",
  loyalty:"Loyalty member", distanceKm:"Distance from store (km)",
};
export function mulberry32(seed:number){return()=>{seed|=0;seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
const sigmoid=(z:number)=>1/(1+Math.exp(-Math.max(-35,Math.min(35,z))));
export interface Metrics{accuracy:number;precision:number;recall:number;f1:number;rocAuc:number;
  confusion:{tp:number;fp:number;tn:number;fn:number};roc:{fpr:number;tpr:number}[];trainSize:number;testSize:number}
export function computeMetrics(y:number[],p:number[],trainSize:number):Metrics{
  let tp=0,fp=0,tn=0,fn=0;
  y.forEach((v,i)=>{const pred=p[i]>=0.5?1:0; if(pred&&v)tp++;else if(pred)fp++;else if(v)fn++;else tn++;});
  const acc=(tp+tn)/Math.max(1,y.length), prec=tp/Math.max(1,tp+fp), rec=tp/Math.max(1,tp+fn);
  const f1=2*prec*rec/Math.max(1e-9,prec+rec);
  // ROC-AUC by rank statistic (Mann-Whitney), ties handled
  const pairs=y.map((v,i)=>({v,p:p[i]})).sort((a,b)=>a.p-b.p);
  let rankSum=0; pairs.forEach((x,i)=>{ if(x.v){ let j=i; while(j+1<pairs.length&&pairs[j+1].p===x.p)j++; let k=i; while(k-1>=0&&pairs[k-1].p===x.p)k--; rankSum+=(k+j)/2+1; }});
  const pos=y.filter(v=>v).length, neg=y.length-pos;
  const auc=pos&&neg?(rankSum-pos*(pos+1)/2)/(pos*neg):0.5;
  const roc=[{fpr:0,tpr:0}];
  for(let t=0.95;t>=0.05;t-=0.05){let TP=0,FP=0;y.forEach((v,i)=>{if(p[i]>=t){if(v)TP++;else FP++;}});roc.push({fpr:+(FP/Math.max(1,neg)).toFixed(3),tpr:+(TP/Math.max(1,pos)).toFixed(3)});}
  roc.push({fpr:1,tpr:1});
  const r=(n:number)=>+n.toFixed(4);
  return{accuracy:r(acc),precision:r(prec),recall:r(rec),f1:r(f1),rocAuc:r(auc),confusion:{tp,fp,tn,fn},roc,trainSize,testSize:y.length};
}
export interface TrainedModel{kind:"logistic"|"forest";label:string;metrics:Metrics;params:any;medians:FeatureVec;importance:{feature:FeatureKey;label:string;importance:number}[]}
function medians(rows:FeatureVec[]):FeatureVec{const o={} as FeatureVec;for(const f of FEATURES){const s=rows.map(r=>r[f]).sort((a,b)=>a-b);o[f]=s[Math.floor(s.length/2)]??0;}return o;}
function split(rows:FeatureVec[],y:number[],seed:number){
  const rnd=mulberry32(seed);const idx=rows.map((_,i)=>i);
  // stratified shuffle
  const pos=idx.filter(i=>y[i]),neg=idx.filter(i=>!y[i]);
  for(const a of[pos,neg])for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  const test=new Set([...pos.slice(0,Math.round(pos.length*0.3)),...neg.slice(0,Math.round(neg.length*0.3))]);
  return{train:idx.filter(i=>!test.has(i)),test:[...test]};
}
// ---- Logistic regression (standardised, L2, gradient descent) ----
export function trainLogistic(rows:FeatureVec[],y:number[],seed=42):TrainedModel{
  const{train,test}=split(rows,y,seed);
  const mean={} as FeatureVec,sd={} as FeatureVec;
  for(const f of FEATURES){mean[f]=train.reduce((s,i)=>s+rows[i][f],0)/train.length;sd[f]=Math.sqrt(train.reduce((s,i)=>s+(rows[i][f]-mean[f])**2,0)/train.length)||1;}
  const X=(r:FeatureVec)=>FEATURES.map(f=>(r[f]-mean[f])/sd[f]);
  let w=FEATURES.map(()=>0),b=0;const lr=0.15,lambda=0.01;
  for(let epoch=0;epoch<600;epoch++){
    const gw=FEATURES.map(()=>0);let gb=0;
    for(const i of train){const x=X(rows[i]);const p=sigmoid(b+x.reduce((s,v,j)=>s+v*w[j],0));const e=p-y[i];x.forEach((v,j)=>gw[j]+=e*v);gb+=e;}
    w=w.map((v,j)=>v-lr*(gw[j]/train.length+lambda*v));b-=lr*gb/train.length;
  }
  const params={mean,sd,w,b};
  const pred=(r:FeatureVec)=>predictWith("logistic",params,r);
  const metrics=computeMetrics(test.map(i=>y[i]),test.map(i=>pred(rows[i])),train.length);
  return{kind:"logistic",label:"Logistic Regression",metrics,params,medians:medians(rows),importance:importance(pred,rows)};
}
// ---- Random forest (CART, Gini, bagging + feature subsampling) ----
interface Node{leaf?:number;f?:number;t?:number;l?:Node;r?:Node}
function buildTree(rows:FeatureVec[],y:number[],idx:number[],depth:number,rnd:()=>number):Node{
  const pos=idx.reduce((s,i)=>s+y[i],0),n=idx.length;
  if(depth>=7||n<=8||pos===0||pos===n)return{leaf:pos/Math.max(1,n)};
  const feats=[...FEATURES.keys()].sort(()=>rnd()-0.5).slice(0,5);
  let best:{f:number;t:number;gain:number;l:number[];r:number[]}|null=null;
  const gini=(a:number[])=>{if(!a.length)return 0;const p=a.reduce((s,i)=>s+y[i],0)/a.length;return 2*p*(1-p);};
  const base=gini(idx);
  for(const f of feats){
    const vals=[...new Set(idx.map(i=>rows[i][FEATURES[f]]))].sort((a,b)=>a-b);
    for(let k=0;k<vals.length-1;k+=Math.max(1,Math.floor(vals.length/12))){
      const t=(vals[k]+vals[k+1])/2,l=idx.filter(i=>rows[i][FEATURES[f]]<=t),r=idx.filter(i=>rows[i][FEATURES[f]]>t);
      if(l.length<4||r.length<4)continue;
      const gain=base-(l.length/n)*gini(l)-(r.length/n)*gini(r);
      if(!best||gain>best.gain)best={f,t,gain,l,r};
    }
  }
  if(!best||best.gain<=0.0005)return{leaf:pos/n};
  return{f:best.f,t:best.t,l:buildTree(rows,y,best.l,depth+1,rnd),r:buildTree(rows,y,best.r,depth+1,rnd)};
}
export function trainForest(rows:FeatureVec[],y:number[],seed=7):TrainedModel{
  const{train,test}=split(rows,y,seed);const rnd=mulberry32(seed+1000);const trees:Node[]=[];
  for(let t=0;t<70;t++){const sample=train.map(()=>train[Math.floor(rnd()*train.length)]);trees.push(buildTree(rows,y,sample,0,rnd));}
  const params={trees};
  const pred=(r:FeatureVec)=>predictWith("forest",params,r);
  const metrics=computeMetrics(test.map(i=>y[i]),test.map(i=>pred(rows[i])),train.length);
  return{kind:"forest",label:"Random Forest",metrics,params,medians:medians(rows),importance:importance(pred,rows)};
}
export function predictWith(kind:string,params:any,r:FeatureVec):number{
  if(kind==="logistic"){const z=params.b+FEATURES.reduce((s,f,j)=>s+params.w[j]*((r[f]-params.mean[f])/params.sd[f]),0);return sigmoid(z);}
  const walk=(n:Node):number=>n.leaf!==undefined?n.leaf:(r[FEATURES[n.f!]]<=n.t!?walk(n.l!):walk(n.r!));
  return params.trees.reduce((s:number,t:Node)=>s+walk(t),0)/params.trees.length;
}
function importance(pred:(r:FeatureVec)=>number,rows:FeatureVec[]){
  const med=medians(rows);const sample=rows.filter((_,i)=>i%3===0);
  return FEATURES.map(f=>({feature:f,label:FEATURE_LABELS[f],
    importance:+((sample.reduce((s,r)=>s+Math.abs(pred(r)-pred({...r,[f]:med[f]})),0)/sample.length)*100).toFixed(2)}))
    .sort((a,b)=>b.importance-a.importance);
}
export interface Reason{feature:FeatureKey;label:string;value:number;typical:number;impact:number;text:string}
export function explain(kind:string,params:any,med:FeatureVec,r:FeatureVec):{risk:number;reasons:Reason[]}{
  const risk=predictWith(kind,params,r);
  const reasons=FEATURES.map(f=>{
    const impact=(risk-predictWith(kind,params,{...r,[f]:med[f]}))*100;
    return{feature:f,label:FEATURE_LABELS[f],value:+r[f].toFixed(2),typical:+med[f].toFixed(2),impact:+impact.toFixed(1),text:reasonText(f,r,med,impact)};
  }).sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact));
  return{risk,reasons};
}
function reasonText(f:FeatureKey,r:FeatureVec,med:FeatureVec,impact:number):string{
  const v=r[f];const up=impact>0.5,down=impact<-0.5;
  const dir=up?"increases risk":down?"lowers risk":"little effect";
  switch(f){
    case "recencyDays":return `Last purchase ${Math.round(v)} days ago (typical ${Math.round(med[f])}) — ${dir}`;
    case "visitsPerMonth":return `Now visits ${v.toFixed(1)} times a month (typical ${med[f].toFixed(1)}) — ${dir}`;
    case "visitTrend":return v<0.7?`Visits dropped to ${Math.round(v*100)}% of his earlier habit — ${dir}`:`Visits are ${Math.round(v*100)}% of his earlier habit — ${dir}`;
    case "avgBasket":return `Average basket Rs ${Math.round(v).toLocaleString("en-PK")} (typical Rs ${Math.round(med[f]).toLocaleString("en-PK")}) — ${dir}`;
    case "basketTrend":return v<0.8?`Basket shrank to ${Math.round(v*100)}% of earlier — ${dir}`:`Basket is ${Math.round(v*100)}% of earlier — ${dir}`;
    case "tenureMonths":return `Customer for ${Math.round(v)} months — ${dir}`;
    case "complaints":return `${Math.round(v)} complaints/returns — ${dir}`;
    case "loyalty":return v?"Loyalty member — "+dir:"Not a loyalty member — "+dir;
    case "discountRate":return `Uses discounts ${Math.round(v*100)}% of visits — ${dir}`;
    case "distanceKm":return `Lives ${v.toFixed(1)} km from the store — ${dir}`;
    case "categories":return `Buys from ${Math.round(v)} categories — ${dir}`;
    case "totalSpent":return `Spent Rs ${Math.round(v).toLocaleString("en-PK")} in total so far — ${dir}`;
  }
}
export const segment=(risk:number)=>risk>=0.6?"high":risk>=0.35?"medium":"low";
export const offerFor=(seg:string)=>seg==="high"?"Personal call + 20% comeback discount on favourite category":seg==="medium"?"10% discount coupon + WhatsApp reminder of new stock":"Loyalty points bonus on next visit";
