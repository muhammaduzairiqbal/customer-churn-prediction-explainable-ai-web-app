import { describe,it,expect } from "vitest";
import { parseAssistantCommand } from "../shared/assistant";
import { guessMapping } from "../shared/mapping";
describe("assistant parser",()=>{
  it("understands core tasks",()=>{
    expect(parseAssistantCommand("How many high-risk customers?").type).toBe("high-risk-count");
    expect(parseAssistantCommand("Why is customer 12 high risk?")).toEqual({type:"why-customer",id:12});
    expect(parseAssistantCommand("Show top 10 at risk")).toEqual({type:"top-risk",n:10});
    expect(parseAssistantCommand("Train the model").type).toBe("train");
    expect(parseAssistantCommand("Load sample data").type).toBe("load-sample");
    expect(parseAssistantCommand("What is the model accuracy?").type).toBe("accuracy");
    expect(parseAssistantCommand("Export at-risk list to excel")).toEqual({type:"export",format:"xlsx"});
    expect(parseAssistantCommand("Open explainability")).toEqual({type:"navigate",screen:"explain"});});
  it("understands history and compare",()=>{
    expect(parseAssistantCommand("Show month 3 history")).toEqual({type:"history",month:3});
    expect(parseAssistantCommand("Compare month 6 and month 12")).toEqual({type:"compare-months",a:6,b:12});});
  it("understands what-if with direction",()=>{
    const c=parseAssistantCommand("What if basket increases by 500?") as any;
    expect(c.type).toBe("what-if");expect(c.delta).toBe(500);
    const d=parseAssistantCommand("What if visits drop by 2?") as any;expect(d.delta).toBe(-2);});
  it("yes/no and off-topic",()=>{
    expect(parseAssistantCommand("yes").type).toBe("confirm-yes");
    expect(parseAssistantCommand("no").type).toBe("confirm-no");
    expect(parseAssistantCommand("What is the weather in Lahore?").type).toBe("off-topic");
    expect(parseAssistantCommand("Tell me a joke").type).toBe("off-topic");});
});
describe("smart mapping",()=>{
  it("guesses known columns with confidence and flags unknown",()=>{
    const g=guessMapping(["Customer Name","Days Since Last Purchase","Visits Per Month","Avg Basket","Mystery Column"],
      [{"Customer Name":"Ali","Days Since Last Purchase":40,"Visits Per Month":2,"Avg Basket":3000,"Mystery Column":"x"}]);
    expect(g[0].field).toBe("name");expect(g[1].field).toBe("recencyDays");expect(g[1].confidence).toBeGreaterThanOrEqual(80);
    expect(g[2].field).toBe("visitsPerMonth");expect(g[3].field).toBe("avgBasket");
    expect(g[4].field).toBeNull();});
});
