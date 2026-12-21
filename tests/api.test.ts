import { describe,it,expect,beforeAll } from "vitest";
import request from "supertest";
import { openDb } from "../server/db";import { createApp } from "../server/app";import { seed } from "../server/service";
const db=openDb(":memory:");seed(db);const app=createApp(db);
describe("api",()=>{
  it("health + dashboard",async()=>{
    expect((await request(app).get("/api/health")).body.ok).toBe(true);
    const d=(await request(app).get("/api/dashboard")).body;
    expect(d.customers).toBe(600);expect(d.highRisk).toBeGreaterThan(20);
    expect(d.metrics.accuracy).toBeGreaterThan(0.8);expect(d.snapshots.length).toBe(9);});
  it("monthly history snapshots exist and compare works",async()=>{
    const h=(await request(app).get("/api/history")).body;
    expect(h.snapshots.map((s:any)=>s.month)).toEqual([4,5,6,7,8,9,10,11,12]);
    const c=(await request(app).get("/api/history/compare?a=6&b=12")).body;
    expect(c.b.high_risk).toBeGreaterThan(c.a.high_risk);
    expect((await request(app).get("/api/history/compare?a=1&b=12")).status).toBe(400);});
  it("history is not overwritten by retraining",async()=>{
    const before=(await request(app).get("/api/history")).body.snapshots;
    await request(app).post("/api/model/train");
    const after=(await request(app).get("/api/history")).body.snapshots;
    expect(after).toEqual(before);});
  it("customer profile has 12-month timeline and reasons",async()=>{
    const list=(await request(app).get("/api/customers?segment=high")).body;
    const p=(await request(app).get(`/api/customers/${list.customers[0].id}`)).body;
    expect(p.timeline.length).toBe(12);expect(p.prediction.reasons.length).toBeGreaterThan(3);
    expect(p.timeline[11].riskPct).toBeGreaterThanOrEqual(60);
    expect((await request(app).get("/api/customers/99999")).status).toBe(400);});
  it("predict + what-if extremes are clamped",async()=>{
    const r=(await request(app).post("/api/predict").send({recencyDays:99999,visitsPerMonth:-5,avgBasket:1e9})).body;
    expect(r.riskPct).toBeLessThanOrEqual(100);expect(r.features.recencyDays).toBeLessThanOrEqual(720);
    const w=(await request(app).post("/api/whatif").send({base:{recencyDays:120,visitsPerMonth:0},changes:{recencyDays:0,visitsPerMonth:6}})).body;
    expect(w.after.riskPct).toBeLessThan(w.before.riskPct);});
  it("upload preview guesses mapping; confirm adds; bad file rejected",async()=>{
    const csv="Customer Name,Days Since Last Purchase,Visits Per Month,Avg Basket,Churned\nAli Khan,90,0.5,1500,1\nSara Malik,3,6,4200,0\n";
    const prev=(await request(app).post("/api/upload/preview")
      .send({filename:"customers.csv",contentBase64:Buffer.from(csv).toString("base64")})).body;
    expect(prev.rowCount).toBe(2);
    expect(prev.guesses.find((g:any)=>g.column==="Days Since Last Purchase").field).toBe("recencyDays");
    const mapping:Record<string,string>={};prev.guesses.forEach((g:any)=>{if(g.field)mapping[g.column]=g.field;});
    const conf=(await request(app).post("/api/upload/confirm").send({filename:"customers.csv",rows:prev.rows,mapping})).body;
    expect(conf.added).toBe(2);
    const bad=await request(app).post("/api/upload/preview").send({filename:"evil.exe",contentBase64:Buffer.from("x").toString("base64")});
    expect(bad.status).toBe(400);
    const noMap=await request(app).post("/api/upload/confirm").send({filename:"x.csv",rows:[{a:1}],mapping:{}});
    expect(noMap.status).toBe(400);});
  it("retention lifecycle + export",async()=>{
    const created=(await request(app).post("/api/retention").send({customerId:1,offer:"20% comeback discount"})).body;
    expect(created.id).toBeGreaterThan(0);
    expect((await request(app).patch(`/api/retention/${created.id}`).send({status:"saved"})).body.ok).toBe(true);
    expect((await request(app).patch("/api/retention/99999").send({status:"saved"})).status).toBe(400);
    const csv=await request(app).get("/api/export?format=csv&segment=high");
    expect(csv.headers["content-type"]).toContain("text/csv");expect(csv.text.split("\n").length).toBeGreaterThan(20);
    const xlsx=await request(app).get("/api/export?format=xlsx");
    expect(xlsx.headers["content-type"]).toContain("spreadsheet");});
  it("empty search returns empty, not error",async()=>{
    const r=(await request(app).get("/api/customers?q=zzzznope")).body;expect(r.total).toBe(0);});
});
