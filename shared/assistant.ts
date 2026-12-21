
export type Screen="dashboard"|"data"|"training"|"predict"|"atrisk"|"explain"|"retention"|"history";
export type AssistantCommand=
 |{type:"help"}|{type:"confirm-yes"}|{type:"confirm-no"}|{type:"navigate";screen:Screen}
 |{type:"high-risk-count"}|{type:"why-customer";id:number}|{type:"top-risk";n:number}
 |{type:"train"}|{type:"load-sample"}|{type:"what-if";field:string;delta:number}
 |{type:"history";month?:number}|{type:"compare-months";a:number;b:number}
 |{type:"export";format:"csv"|"xlsx"}|{type:"accuracy"}|{type:"revenue-at-risk"}
 |{type:"retention"}|{type:"off-topic"};
export const ASSISTANT_HELP=`Try: "How many high-risk customers?", "Why is customer 12 high risk?", "Show top 10 at risk", "Train the model", "Load sample data", "What if basket increases by 500?", "Show month 3 history", "Compare month 6 and month 12", "Export at-risk list", "What is the model accuracy?", "Open explainability".`;
const SCREENS:[RegExp,Screen][]=[[/dashboard|home/,"dashboard"],[/data|upload/,"data"],[/training|model screen/,"training"],[/predict/,"predict"],[/at risk|customers/,"atrisk"],[/explain/,"explain"],[/retention|offers/,"retention"],[/history|reports/,"history"]];
export function parseAssistantCommand(raw:string):AssistantCommand{
  const t=" "+raw.toLowerCase().trim().replace(/[?.!]+$/,"")+" ";
  if(/^\s*(yes|yeah|yep|confirm|ok|okay|sure|go ahead|do it)\s*$/.test(t))return{type:"confirm-yes"};
  if(/^\s*(no|nope|cancel|stop|don t|do not)\s*$/.test(t))return{type:"confirm-no"};
  if(/\bhelp\b|what can you do/.test(t))return{type:"help"};
  let m=t.match(/compare month (\d+).*?month (\d+)/); if(m)return{type:"compare-months",a:+m[1],b:+m[2]};
  m=t.match(/(?:why is|explain) customer (?:#|no\.? ?)?(\d+)/); if(m)return{type:"why-customer",id:+m[1]};
  m=t.match(/top (\d+)/); if(m&&/risk|customer/.test(t))return{type:"top-risk",n:Math.min(50,Math.max(1,+m[1]))};
  if(/how many high|high.?risk count|number of high/.test(t))return{type:"high-risk-count"};
  if(/train|retrain/.test(t)&&/model/.test(t))return{type:"train"};
  if(/load sample|sample data|reset data/.test(t))return{type:"load-sample"};
  m=t.match(/what if.*?(basket|spend|visits?|recency|days|discount).*?(increases?|decreases?|drops?|falls?|goes up|goes down|by)?\s*(?:by\s*)?(\d+(?:\.\d+)?)/);
  if(m){const neg=/decrease|drop|fall|down/.test(m[2]||"");return{type:"what-if",field:m[1],delta:(neg?-1:1)*parseFloat(m[3])};}
  m=t.match(/month (\d+).*history|history.*month (\d+)|show month (\d+)/); if(m)return{type:"history",month:+(m[1]||m[2]||m[3])};
  if(/history|trend over time|monthly/.test(t))return{type:"history"};
  if(/export|download/.test(t))return{type:"export",format:/excel|xlsx/.test(t)?"xlsx":"csv"};
  if(/accuracy|how good is the model|model performance/.test(t))return{type:"accuracy"};
  if(/revenue at risk|money at risk/.test(t))return{type:"revenue-at-risk"};
  if(/retention|offers?|saved customers/.test(t))return{type:"retention"};
  if(/open|go to|show|take me/.test(t)){for(const[re,s]of SCREENS)if(re.test(t))return{type:"navigate",screen:s};}
  if(/churn|customer|risk|model|store|month|predict/.test(t))return{type:"help"};
  return{type:"off-topic"};
}
