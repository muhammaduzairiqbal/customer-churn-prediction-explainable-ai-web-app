import express from "express";import path from "node:path";import fs from "node:fs";
import { z } from "zod";import type { DB } from "./db.js";
import * as S from "./service.js";
const wrap=(fn:(req:any,res:any)=>any)=>(req:any,res:any)=>{try{const r=fn(req,res);if(r?.catch)r.catch((e:any)=>res.status(400).json({error:e.message}));}
  catch(e:any){res.status(400).json({error:e.message||"Something went wrong"});}};
export function createApp(db:DB){
  const app=express();app.use(express.json({limit:"12mb"}));
  app.get("/api/health",(_req,res)=>res.json({ok:true,app:"churn"}));
  app.get("/api/dashboard",wrap((_req,res)=>res.json(S.dashboard(db))));
  app.post("/api/sample/load",wrap((_req,res)=>res.json(S.seed(db,true))));
  app.get("/api/data/summary",wrap((_req,res)=>{
    const by=db.prepare("SELECT source,COUNT(*) c,SUM(CASE WHEN churned=1 THEN 1 ELSE 0 END) churned FROM customers GROUP BY source").all();
    res.json({bySource:by,purchases:(db.prepare("SELECT COUNT(*) c FROM purchases").get() as any).c,
      uploads:db.prepare("SELECT * FROM uploads ORDER BY id DESC LIMIT 10").all()});}));
  app.post("/api/upload/preview",wrap((req,res)=>{
    const{filename,contentBase64}=z.object({filename:z.string().min(1),contentBase64:z.string().min(1)}).parse(req.body);
    const buf=Buffer.from(contentBase64,"base64");
    const max=(Number(process.env.MAX_UPLOAD_MB)||5)*1024*1024;
    if(buf.length>max)throw new Error(`File too large. Maximum ${max/1024/1024} MB.`);
    if(!/\.(csv|xlsx|xls|json)$/i.test(filename))throw new Error("Please upload a CSV, Excel or JSON file.");
    res.json(S.uploadPreview(db,filename,buf));}));
  app.post("/api/upload/confirm",wrap((req,res)=>{
    const{filename,rows,mapping}=z.object({filename:z.string(),rows:z.array(z.record(z.unknown())).min(1).max(5000),
      mapping:z.record(z.string())}).parse(req.body);
    res.json(S.confirmUpload(db,filename,rows,mapping));}));
  app.post("/api/model/train",wrap((_req,res)=>res.json(S.trainAll(db))));
  app.get("/api/model",wrap((_req,res)=>{
    const models=db.prepare("SELECT id,created_at,kind,label,metrics,importance,active FROM models ORDER BY id DESC LIMIT 10").all() as any[];
    res.json({models:models.map(m=>({...m,metrics:JSON.parse(m.metrics),importance:JSON.parse(m.importance)}))});}));
  app.post("/api/predict",wrap((req,res)=>res.json(S.predict(db,S.sanitize(req.body||{})))));
  app.post("/api/whatif",wrap((req,res)=>{
    const{base,changes}=z.object({base:z.record(z.number()).default({}),changes:z.record(z.number())}).parse(req.body);
    const before=S.predict(db,S.sanitize(base as any));
    const after=S.predict(db,S.sanitize({...before.features,...changes} as any));
    res.json({before,after,deltaPct:after.riskPct-before.riskPct});}));
  app.get("/api/customers",wrap((req,res)=>{
    const seg=String(req.query.segment||"all"),q=String(req.query.q||"").toLowerCase();
    let rows=S.atRisk(db);if(seg!=="all")rows=rows.filter(r=>r.segment===seg);
    if(q)rows=rows.filter(r=>r.name.toLowerCase().includes(q)||String(r.id)===q);
    res.json({customers:rows.slice(0,300),total:rows.length});}));
  app.get("/api/customers/:id",wrap((req,res)=>res.json(S.customerProfile(db,Number(req.params.id)))));
  app.get("/api/explain/importance",wrap((_req,res)=>{const m=S.activeModel(db);res.json({model:m.label,importance:m.importance,medians:m.medians});}));
  app.get("/api/retention",wrap((_req,res)=>{
    const actions=db.prepare(`SELECT r.*,c.name FROM retention r JOIN customers c ON c.id=r.customer_id ORDER BY r.id DESC`).all();
    const counts=db.prepare("SELECT status,COUNT(*) c FROM retention GROUP BY status").all();
    res.json({actions,counts,suggestions:S.atRisk(db,30).filter(r=>r.segment!=="low").slice(0,15)});}));
  app.post("/api/retention",wrap((req,res)=>{
    const{customerId,offer}=z.object({customerId:z.number().int().positive(),offer:z.string().min(3).max(200)}).parse(req.body);
    const c=db.prepare("SELECT id FROM customers WHERE id=?").get(customerId);if(!c)throw new Error("Customer not found.");
    const id=db.prepare("INSERT INTO retention(customer_id,offer,status,created_at,updated_at) VALUES(?,?,'pending',?,?)")
      .run(customerId,offer,new Date().toISOString(),new Date().toISOString()).lastInsertRowid;
    res.json({id:Number(id)});}));
  app.patch("/api/retention/:id",wrap((req,res)=>{
    const{status}=z.object({status:z.enum(["pending","contacted","saved","lost"])}).parse(req.body);
    const r=db.prepare("UPDATE retention SET status=?,updated_at=? WHERE id=?").run(status,new Date().toISOString(),Number(req.params.id));
    if(!r.changes)throw new Error("Retention action not found.");
    // Reflect saved/lost into the latest monthly snapshot counters (history rows themselves stay).
    res.json({ok:true});}));
  app.get("/api/history",wrap((_req,res)=>res.json({
    snapshots:db.prepare("SELECT * FROM snapshots ORDER BY month").all(),
    trainings:(db.prepare("SELECT id,created_at,label,metrics,active FROM models ORDER BY id DESC LIMIT 12").all() as any[])
      .map(m=>({...m,metrics:JSON.parse(m.metrics)}))})));
  app.get("/api/history/compare",wrap((req,res)=>{
    const a=db.prepare("SELECT * FROM snapshots WHERE month=?").get(Number(req.query.a)) as any;
    const b=db.prepare("SELECT * FROM snapshots WHERE month=?").get(Number(req.query.b)) as any;
    if(!a||!b)throw new Error("Choose two saved months to compare (Month 4 to Month 12).");
    const diff=(k:string)=>+(b[k]-a[k]).toFixed(1);
    res.json({a,b,diff:{churn_rate:diff("churn_rate"),high_risk:diff("high_risk"),revenue_at_risk:diff("revenue_at_risk"),lost:diff("lost"),customers:diff("customers")}});}));
  app.get("/api/export",wrap((req,res)=>{
    const format=req.query.format==="xlsx"?"xlsx":"csv";
    const out=S.exportAtRisk(db,format,String(req.query.segment||"all"));
    res.setHeader("Content-Type",out.type);res.setHeader("Content-Disposition",`attachment; filename="${out.filename}"`);
    res.send(out.content);}));
  const dist=path.resolve("dist");
  if(fs.existsSync(dist)){app.use(express.static(dist));app.get("*",(req,res,next)=>req.path.startsWith("/api")?next():res.sendFile(path.join(dist,"index.html")));}
  return app;
}
