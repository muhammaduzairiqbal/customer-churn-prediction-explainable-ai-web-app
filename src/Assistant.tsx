import { useEffect, useRef, useState } from "react";
import { parseAssistantCommand, ASSISTANT_HELP, type Screen } from "../shared/assistant";
export interface AssistantActions {
  highRiskCount:()=>Promise<string>; whyCustomer:(id:number)=>Promise<string>;
  topRisk:(n:number)=>Promise<string>; train:()=>Promise<string>; loadSample:()=>Promise<string>;
  whatIf:(field:string,delta:number)=>Promise<string>; history:(month?:number)=>Promise<string>;
  compareMonths:(a:number,b:number)=>Promise<string>; exportData:(f:"csv"|"xlsx")=>Promise<string>;
  accuracy:()=>Promise<string>; revenueAtRisk:()=>Promise<string>; retention:()=>Promise<string>;
  navigate:(s:Screen)=>void;
}
const NAMES:Record<Screen,string>={dashboard:"Dashboard",data:"Data / Upload",training:"Model Training",predict:"Predict Customer",atrisk:"Customers at Risk",explain:"Explainability",retention:"Retention Actions",history:"Reports / History"};
interface Msg{from:"user"|"assistant";text:string}
export default function Assistant({actions}:{actions:AssistantActions}){
  const[open,setOpen]=useState(false);
  const[messages,setMessages]=useState<Msg[]>([{from:"assistant",text:"Hello! I can do every task in this churn project — count high-risk customers, explain why a customer may leave, train the model, show monthly history, export lists. Type or tap the microphone and speak. Say \"help\" for examples. Manual screens always work too; I am only here if you want me."}]);
  const[input,setInput]=useState("");const[listening,setListening]=useState(false);
  const[speakReplies,setSpeakReplies]=useState(true);const[busy,setBusy]=useState(false);
  const pendingRef=useRef<null|(()=>Promise<string>)>(null);
  const listRef=useRef<HTMLDivElement>(null);const recRef=useRef<any>(null);
  const voiceSupported=typeof window!=="undefined"&&("SpeechRecognition"in window||"webkitSpeechRecognition"in window);
  useEffect(()=>{listRef.current?.scrollTo({top:listRef.current.scrollHeight,behavior:"smooth"});},[messages,open]);
  function speak(text:string){if(!speakReplies||!("speechSynthesis"in window))return;window.speechSynthesis.cancel();
    const u=new SpeechSynthesisUtterance(text.replace(/Rs\s/g,"rupees "));u.rate=1.02;window.speechSynthesis.speak(u);}
  function reply(text:string){setMessages(m=>[...m,{from:"assistant",text}]);speak(text);}
  async function handle(raw:string){
    const text=raw.trim();if(!text||busy)return;
    setMessages(m=>[...m,{from:"user",text}]);setInput("");
    const cmd=parseAssistantCommand(text);
    if(pendingRef.current&&cmd.type!=="confirm-yes"&&cmd.type!=="confirm-no"){reply("Please answer yes or no to my question first.");return;}
    setBusy(true);
    try{
      switch(cmd.type){
        case "confirm-yes":if(!pendingRef.current){reply("Nothing is waiting for confirmation.");break;}
          {const fn=pendingRef.current;pendingRef.current=null;reply(await fn());}break;
        case "confirm-no":pendingRef.current=null;reply("Okay, cancelled. Nothing was changed.");break;
        case "help":reply(ASSISTANT_HELP);break;
        case "high-risk-count":reply(await actions.highRiskCount());break;
        case "why-customer":actions.navigate("atrisk");reply(await actions.whyCustomer(cmd.id));break;
        case "top-risk":actions.navigate("atrisk");reply(await actions.topRisk(cmd.n));break;
        case "train":pendingRef.current=actions.train;reply("Shall I retrain both models on the current customer data? Say yes or no.");break;
        case "load-sample":pendingRef.current=actions.loadSample;reply("Shall I reset to the built-in sample data? Uploaded customers and retention actions will be replaced. Say yes or no.");break;
        case "what-if":actions.navigate("explain");reply(await actions.whatIf(cmd.field,cmd.delta));break;
        case "history":actions.navigate("history");reply(await actions.history(cmd.month));break;
        case "compare-months":actions.navigate("history");reply(await actions.compareMonths(cmd.a,cmd.b));break;
        case "export":pendingRef.current=()=>actions.exportData(cmd.format);reply(`Shall I export the at-risk customer list as ${cmd.format.toUpperCase()}? Say yes or no.`);break;
        case "accuracy":reply(await actions.accuracy());break;
        case "revenue-at-risk":reply(await actions.revenueAtRisk());break;
        case "retention":actions.navigate("retention");reply(await actions.retention());break;
        case "navigate":actions.navigate(cmd.screen);reply(`Opening ${NAMES[cmd.screen]}.`);break;
        default:reply("I only do tasks inside this churn project — high-risk customers, explanations, training, monthly history, retention and exports. Say \"help\" for examples.");
      }
    }catch(e){reply(e instanceof Error?e.message:"Something went wrong doing that.");}
    finally{setBusy(false);}
  }
  function toggleListening(){
    if(!voiceSupported){reply("Voice input is not supported in this browser. Please type instead — typed chat always works. (Voice works best in Chrome.)");return;}
    if(listening){recRef.current?.stop();setListening(false);return;}
    const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
    const rec=new SR();rec.lang="en-US";rec.interimResults=false;
    rec.onresult=(e:any)=>{setListening(false);void handle(e.results[0][0].transcript);};
    rec.onerror=()=>{setListening(false);reply("I could not hear that — microphone permission may be blocked. You can type instead.");};
    rec.onend=()=>setListening(false);recRef.current=rec;setListening(true);rec.start();
  }
  return(<>
    <button className="assistant-fab" onClick={()=>setOpen(o=>!o)} aria-label="Open voice and chat assistant">{open?"✕":"🎙"}<span>Assistant</span></button>
    {open&&(<div className="assistant-panel" role="dialog" aria-label="Voice and chat assistant">
      <div className="assistant-head"><div><strong>Retention Assistant</strong><small>Manual or assistant — your choice, every screen</small></div>
        <label className="speak-toggle"><input type="checkbox" checked={speakReplies} onChange={e=>setSpeakReplies(e.target.checked)}/> Voice replies</label></div>
      <div className="assistant-messages" ref={listRef}>{messages.map((m,i)=><div key={i} className={`msg ${m.from}`}>{m.text}</div>)}{busy&&<div className="msg assistant">Working…</div>}</div>
      <div className="assistant-quick">{["How many high-risk customers?","Show top 10 at risk","Train the model","Show month 12 history","Help"].map(q=><button key={q} onClick={()=>void handle(q)}>{q}</button>)}</div>
      <div className="assistant-input">
        <button className={listening?"mic listening":"mic"} onClick={toggleListening} aria-label="Speak to the assistant">{listening?"●":"🎙"}</button>
        <input value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")void handle(input);}}
          placeholder={listening?"Listening… speak now":"Type a task, e.g. why is customer 12 high risk"}/>
        <button className="btn primary" onClick={()=>void handle(input)} disabled={busy}>Send</button>
      </div>
      <small className="assistant-note">Voice uses your browser's speech recognition (best in Chrome, needs microphone permission). Typed chat always works. I ask before training, resetting data or exporting.</small>
    </div>)}
  </>);
}
