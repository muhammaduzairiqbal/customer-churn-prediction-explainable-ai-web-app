import { mulberry32, type FeatureVec } from "./model.js";
export const MONTH_LABELS=["Month 1 · Jul 2025","Month 2 · Aug 2025","Month 3 · Sep 2025","Month 4 · Oct 2025","Month 5 · Nov 2025","Month 6 · Dec 2025","Month 7 · Jan 2026","Month 8 · Feb 2026","Month 9 · Mar 2026","Month 10 · Apr 2026","Month 11 · May 2026","Month 12 · Jun 2026"];
export const CATEGORIES=["Groceries","Beverages","Snacks","Dairy & Bakery","Household","Personal Care","Frozen","Spices & Masala"];
const FIRST=["Ahmed","Fatima","Ali","Ayesha","Bilal","Hira","Usman","Maryam","Hassan","Zainab","Omar","Noor","Hamza","Iqra","Shahid","Saima","Adnan","Rabia","Kamran","Mahnoor","Tariq","Shazia","Imran","Anum","Faisal","Kiran","Naveed","Sana","Asif","Hina"];
const LAST=["Khan","Ahmed","Malik","Iqbal","Raza","Shah","Akhtar","Butt","Chaudhry","Sheikh","Qureshi","Ansari","Farooq","Aziz","Hussain","Mehmood","Siddiqui","Baig","Dar","Gill"];
const CITIES=["Rawalpindi","Islamabad","Lahore","Karachi","Faisalabad","Multan"];
export interface GenCustomer{name:string;city:string;joinedMonth:number;loyalty:number;distanceKm:number;complaints:number;discountRate:number;churned:number;
  purchases:{month:number;day:number;category:string;items:number;amount:number}[]}
export function generateSample(count=600,seed=20261221):GenCustomer[]{
  const rnd=mulberry32(seed);const out:GenCustomer[]=[];
  const gauss=()=>(rnd()+rnd()+rnd()-1.5)/1.5;
  for(let i=0;i<count;i++){
    const roll=rnd();
    const type=roll<0.42?"loyal":roll<0.68?"fading":roll<0.86?"churned":"new";
    const joinedMonth=type==="new"?8+Math.floor(rnd()*4):1+Math.floor(rnd()*4);
    const baseVisits=2+rnd()*6;                       // visits/month at start
    const baseBasket=900+rnd()*4200;
    const loyalty=rnd()<(type==="loyal"?0.75:type==="churned"?0.2:0.45)?1:0;
    const distanceKm=+(0.4+rnd()*7).toFixed(1);
    const complaints=Math.max(0,Math.round((type==="churned"?1.6:type==="fading"?1:0.4)+gauss()*1.2));
    const discountRate=+Math.min(0.9,Math.max(0,(type==="fading"?0.45:0.25)+gauss()*0.25)).toFixed(2);
    const fav=[...CATEGORIES].sort(()=>rnd()-0.5).slice(0,2+Math.floor(rnd()*3));
    const stopMonth=type==="churned"?6+Math.floor(rnd()*5):13; // last active month
    const purchases:GenCustomer["purchases"]=[];
    for(let m=joinedMonth;m<=12;m++){
      if(m>stopMonth)break;
      let rate=baseVisits;
      if(type==="fading")rate=baseVisits*Math.max(0.15,1-(m-joinedMonth)*0.11);
      if(type==="churned")rate=baseVisits*Math.max(0.1,1-(m-joinedMonth)*0.16);
      if(type==="new")rate=baseVisits*(0.7+ (m-joinedMonth)*0.12);
      const visits=Math.max(rnd()<0.12?0:1,Math.round(rate+gauss()*1.4));
      for(let v=0;v<visits;v++){
        let basket=baseBasket*(1+gauss()*0.35);
        if(type==="fading"||type==="churned")basket*=Math.max(0.45,1-(m-joinedMonth)*0.05);
        purchases.push({month:m,day:1+Math.floor(rnd()*28),
          category:rnd()<0.75?fav[Math.floor(rnd()*fav.length)]:CATEGORIES[Math.floor(rnd()*CATEGORIES.length)],
          items:2+Math.floor(rnd()*14),amount:Math.max(150,Math.round(basket))});
      }
    }
    purchases.sort((a,b)=>a.month-b.month||a.day-b.day);
    // Label: churned = stopped coming (no purchase in final 2 months) with label noise
    const lastMonth=purchases.length?purchases[purchases.length-1].month:joinedMonth;
    let churned=lastMonth<=10?1:0;
    if(rnd()<0.05)churned=churned?0:1;
    out.push({name:`${FIRST[Math.floor(rnd()*FIRST.length)]} ${LAST[Math.floor(rnd()*LAST.length)]}`,
      city:CITIES[Math.floor(rnd()*CITIES.length)],joinedMonth,loyalty,distanceKm,complaints,discountRate,churned,purchases});
  }
  return out;
}
/** Features derived ONLY from purchase history up to `asOfMonth` (the tracking basis). */
export function featuresAsOf(c:{joinedMonth:number;loyalty:number;distanceKm:number;complaints:number;discountRate:number},
  purchases:{month:number;day:number;category:string;amount:number}[],asOfMonth:number):FeatureVec{
  const p=purchases.filter(x=>x.month<=asOfMonth);
  const last=p[p.length-1];
  const recencyDays=last?Math.max(0,(asOfMonth-last.month)*30+(28-last.day)):asOfMonth*30;
  const recent=p.filter(x=>x.month>asOfMonth-3), earlier=p.filter(x=>x.month<=asOfMonth-3&&x.month>asOfMonth-7);
  const visitsPerMonth=recent.length/3;
  const earlierRate=earlier.length/4;
  const avg=(a:typeof p)=>a.length?a.reduce((s,x)=>s+x.amount,0)/a.length:0;
  const avgBasket=avg(p)||0;
  return{
    tenureMonths:Math.max(1,asOfMonth-c.joinedMonth+1),
    recencyDays, visitsPerMonth:+visitsPerMonth.toFixed(2),
    visitTrend:+(earlierRate>0?visitsPerMonth/earlierRate:(visitsPerMonth>0?1.2:0.2)).toFixed(2),
    avgBasket:Math.round(avgBasket),
    basketTrend:+(avg(earlier)>0?avg(recent)/avg(earlier):1).toFixed(2),
    totalSpent:p.reduce((s,x)=>s+x.amount,0),
    categories:new Set(p.map(x=>x.category)).size,
    complaints:c.complaints,discountRate:c.discountRate,loyalty:c.loyalty,distanceKm:c.distanceKm,
  };
}
