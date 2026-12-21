import { describe,it,expect } from "vitest";
import { trainLogistic,trainForest,predictWith,explain,computeMetrics,segment } from "../server/model";
import { generateSample,featuresAsOf } from "../server/sample";
const data=generateSample(300,99);
const rows=data.map(c=>featuresAsOf(c,c.purchases,12)), y=data.map(c=>c.churned);
describe("models",()=>{
  it("logistic regression learns with honest held-out metrics",()=>{
    const m=trainLogistic(rows,y);expect(m.metrics.testSize).toBeGreaterThan(50);
    expect(m.metrics.accuracy).toBeGreaterThan(0.75);expect(m.metrics.rocAuc).toBeGreaterThan(0.75);
    const c=m.metrics.confusion;expect(c.tp+c.fp+c.tn+c.fn).toBe(m.metrics.testSize);});
  it("random forest learns and probabilities are in [0,1]",()=>{
    const m=trainForest(rows,y);expect(m.metrics.accuracy).toBeGreaterThan(0.75);
    for(const r of rows.slice(0,20)){const p=predictWith(m.kind,m.params,r);expect(p).toBeGreaterThanOrEqual(0);expect(p).toBeLessThanOrEqual(1);}});
  it("stopped customer scores far higher than loyal recent customer",()=>{
    const m=trainForest(rows,y);
    const loyal={...rows[0],recencyDays:2,visitsPerMonth:6,visitTrend:1.1,avgBasket:4000,basketTrend:1.05,complaints:0,loyalty:1};
    const gone={...rows[0],recencyDays:170,visitsPerMonth:0,visitTrend:0.05,avgBasket:1200,basketTrend:0.4,complaints:3,loyalty:0};
    expect(predictWith(m.kind,m.params,gone)).toBeGreaterThan(predictWith(m.kind,m.params,loyal)+0.4);});
  it("explanation gives plain reasons with signed impacts",()=>{
    const m=trainLogistic(rows,y);const ex=explain(m.kind,m.params,m.medians,{...rows[0],recencyDays:150,visitsPerMonth:0});
    expect(ex.reasons.length).toBe(12);expect(ex.reasons[0].text.length).toBeGreaterThan(10);
    expect(ex.reasons.some(r=>r.impact>1)).toBe(true);});
  it("metrics math is correct on a known case",()=>{
    const m=computeMetrics([1,1,0,0],[0.9,0.4,0.8,0.1],10);
    expect(m.confusion).toEqual({tp:1,fp:1,tn:1,fn:1});expect(m.accuracy).toBe(0.5);});
  it("segments threshold correctly",()=>{expect(segment(0.9)).toBe("high");expect(segment(0.5)).toBe("medium");expect(segment(0.1)).toBe("low");});
  it("feature derivation uses only history up to that month",()=>{
    const c=data.find(x=>x.purchases.length>10)!;
    const early=featuresAsOf(c,c.purchases,4),late=featuresAsOf(c,c.purchases,12);
    expect(late.totalSpent).toBeGreaterThanOrEqual(early.totalSpent);
    expect(early.tenureMonths).toBeLessThanOrEqual(4);});
  it("sample data is deterministic and has both classes",()=>{
    const a=generateSample(50,5),b=generateSample(50,5);
    expect(a[0].purchases.length).toBe(b[0].purchases.length);
    expect(new Set(y).size).toBe(2);});
});
