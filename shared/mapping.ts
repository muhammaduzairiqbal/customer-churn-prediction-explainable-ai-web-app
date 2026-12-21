
export const FIELD_LABELS = {
  name: "Customer name", tenureMonths: "Tenure (months)", recencyDays: "Days since last purchase",
  visitsPerMonth: "Visits per month", visitTrend: "Visit trend (recent vs earlier)",
  avgBasket: "Average basket (Rs)", basketTrend: "Basket trend", totalSpent: "Total spent (Rs)",
  categories: "Categories bought", complaints: "Complaints / returns", discountRate: "Discount use (0-1)",
  loyalty: "Loyalty member (1/0)", distanceKm: "Distance from store (km)", churned: "Churned label (1/0, optional)",
} as const;
export type FieldKey = keyof typeof FIELD_LABELS;
const SYN: Record<FieldKey, string[]> = {
  name:["name","customer","customer name","full name","client"],
  tenureMonths:["tenure","tenuremonths","tenure months","months","customer since","age months","membership months"],
  recencyDays:["recency","recencydays","days since last purchase","last purchase days","days since","inactive days","gap days"],
  visitsPerMonth:["visits","visitspermonth","visits per month","frequency","purchase frequency","orders per month","trips"],
  visitTrend:["visittrend","visit trend","frequency trend","visits trend"],
  avgBasket:["avgbasket","avg basket","average basket","basket","basket size","avg spend","average spend","monthly spend"],
  basketTrend:["baskettrend","basket trend","spend trend"],
  totalSpent:["totalspent","total spent","total spend","lifetime value","ltv","revenue"],
  categories:["categories","category count","product categories","departments"],
  complaints:["complaints","returns","complaint","return count","issues"],
  discountRate:["discountrate","discount","discount rate","discount use","promo"],
  loyalty:["loyalty","loyalty member","member","membership","loyal"],
  distanceKm:["distance","distancekm","distance km","km","distance from store"],
  churned:["churned","churn","label","left","is churned","churn label","target"],
};
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
export interface MappingGuess { column:string; field:FieldKey|null; confidence:number; reason:string; samples:string[] }
export function guessMapping(columns:string[], rows:Record<string,unknown>[]): MappingGuess[] {
  const used=new Set<FieldKey>();
  return columns.map(col=>{
    const n=norm(col); let best:FieldKey|null=null, score=0, why="";
    (Object.keys(SYN) as FieldKey[]).forEach(f=>{
      for(const s of SYN[f]){
        let sc=0;
        if(n===s) sc=100; else if(n.includes(s)||s.includes(n)) sc=82;
        else { const a=new Set(n.split(" ")), b=s.split(" "); const hit=b.filter(x=>a.has(x)).length; if(hit) sc=45+Math.round(30*hit/b.length); }
        if(sc>score){score=sc;best=f;why=sc>=100?"Column name matches exactly":sc>=82?"Column name closely matches":"Column name partly matches";}
      }
    });
    if(best && used.has(best) && score<100){ /* keep but lower */ score=Math.min(score,55); why="Another column already matches this field better"; }
    if(best && score>=45) used.add(best); else {best=null;score=Math.min(score,40);why="Not sure — please choose what this column is";}
    return {column:col, field:best, confidence:score, reason:why, samples:rows.slice(0,3).map(r=>String(r[col]??""))};
  });
}
