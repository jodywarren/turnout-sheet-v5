// Screenshot reading and pager interpretation. Data is read in the browser,
// never uploaded by this module. Results are suggestions, not confirmed facts.
import {prepareOcrImage} from './ocr-image.js';
import {readPreparedOcr} from './ocr-read.js?v=6520';
import {scorePagerCandidates} from './pager-score.js?v=6500';

const families={STRU:'Building fire',NSTR:'Other fire','G&S':'Grass or scrub fire',ALAR:'Alarm or smoke',RESC:'Rescue or medical',INCI:'Other incident'};
const road='(?:STREET|ROAD|AVENUE|DRIVE|COURT|LANE|HIGHWAY|PLACE|WAY|CRESCENT|BOULEVARD|PARADE|CLOSE|TERRACE|CIRCUIT|RD|ST|AVE?|DR|CT|LN|HWY|PL|CR|BLVD|PDE|CL|TCE|CCT)';
const clean=s=>String(s||'').toUpperCase().replace(/[|]/g,'I').replace(/[ \t]+/g,' ');
let loader;
function loadOcr(){
  if(window.Tesseract)return Promise.resolve();
  if(!loader)loader=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    script.onload=resolve;script.onerror=()=>{script.remove();loader=null;reject(Error('Screenshot reader unavailable'));};
    document.head.append(script);
  });
  return loader;
}
function dateISO(s){const m=String(s||'').match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);if(!m)return '';const iso=m[3]+'-'+m[2]+'-'+m[1];const d=new Date(iso+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===iso?iso:'';}
export function parsePager(text, brigadeCode='CONN'){
  const raw=String(text||'').trim(), scored=scorePagerCandidates(raw), p=scored.primary?.parsed;
  const source=p?.rawText||raw;
  const s=clean(source);
  const idList=[...new Set(clean(raw).match(/\bF\d{9}\b/g)||[])];
  const event=p?.eventNumber || (idList.length===1?idList[0]:'');
  const date=dateISO(p?.pagerDate || s.match(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/)?.[0]);
  const time=p?.pagerTime || s.match(/\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/)?.[0]?.slice(0,5)||'';
  const area=p?.alertAreaCode || s.match(/\bALERT\s+([A-Z]{4}\d{1,2})\s+(?=(?:STRU|NSTR|ALAR|INCI|RESC|G&S)C[13]\b)/)?.[1]||'';
  const code=p?.incidentCode || s.match(/\b(?:STRU|NSTR|ALAR|INCI|RESC|G&S)C[13]\b/)?.[0]||'';
  const dispatch=families[code.slice(0,-2)]||'';
  // Work only with the message body, not the time/date or brigade banner.
  const codeEnd=code?s.indexOf(code)+code.length:0;
  const tail=s.slice(codeEnd).replace(/\bF\d{9}\b[\s\S]*$/,'').replace(/\b\d{2}:\d{2}(?::\d{2})?\b/g,'').replace(/\b\d{2}[-/]\d{2}[-/]\d{4}\b/g,'').trim();
  const compact=tail.replace(/\s+/g,' ');
  const marker=/\s+(?:M\s+\d|SVC\s|C(?!REEK\b|OURT\b|OAST\b|ROSS\b|HASE\b|LOSE\b|HILL\b)[A-Z]{4}(?=\s|$)|AFP(?:R)?(?=\s|$)|AV(?=\s|$)|P\d{2}[A-Z]?(?=\s|$)|R\d{2}[A-Z]?(?=\s|$))/;
  // Country-wide address fallback: identify a real road suffix and stop at
  // dispatch metadata. A local suburb match is preferred only after the
  // time/header has been removed.
  let address='', unitText='';
  const local=p?.scannedAddress||'';
  const cleanLocal=local.replace(/^.*?\b(?:STRU|NSTR|ALAR|INCI|RESC|G&S)C[13]\b\s*/,'').replace(/^.*?\bALERT\s+[A-Z]{4}\d{1,2}\s*/,'');
  const localValid=cleanLocal&&/^(?:CNR\s|\d+[A-Z]?\s)/.test(cleanLocal)&&compact.includes(cleanLocal)&&!/^\d{2}[-:/]/.test(cleanLocal);
  if(localValid){address=cleanLocal;unitText=compact.slice(compact.indexOf(address)+address.length);}
  else{
    // For unfamiliar suburbs, prefer a single line containing the street.
    const start=compact.search(new RegExp('(?:\\bCNR\\s|\\b\\d+[A-Z]?\\s+(?:[A-Z0-9\'/-]+\\s+){1,6}'+road+'\\b)','i'));
    if(start>=0){
      const after=compact.slice(start);
      // Treat CFA-prefixed units as metadata only after finding the street.
      const roadMatch=after.match(new RegExp('\\b'+road+'\\b','i'));
      const stop=roadMatch?after.slice(roadMatch.index+roadMatch[0].length).search(marker):-1;
      const end=stop>=0?roadMatch.index+roadMatch[0].length+stop:after.length;
      address=after.slice(0,end).trim();unitText=after.slice(end);
      // A trailing line of pager metadata should not become a suburb.
      address=address.replace(/\s+\bC\s+W\b.*$/,'').trim();
    }
  }
  // Only use explicit resource tokens after the address. In particular, do
  // not interpret CREEK or HIGH STREET as a brigade.
  const units=new Set(p?.sceneUnits||[]);
  for(const token of s.matchAll(/\b(?:CGROV|CFRES|CMTDU|CCONN|MTDU|AFP|AFPR|AV|FRV|SES)\b/g)){const code=token[0];units.add(/^(AFP|AFPR)$/.test(code)?'Police':/^C[A-Z]{4}$/.test(code)?code.slice(1):code);}
  for(const m of unitText.matchAll(/\bC([A-Z]{4})\b/g))units.add(m[1]);
  for(const m of unitText.matchAll(/\b(?:AFP|AFPR|FP|POLICE|AV|P\d{2}[A-Z]?|R\d{2}[A-Z]?|STHB1|LP63)\b/g))units.add(/^(AFP|AFPR|FP|POLICE)$/.test(m[0])?'Police':m[0]);
  if(area)units.add(area.slice(0,4));
  const status=/\bCANCEL RESPONSE NOT REQUIRED\b/.test(s)&&!scored.success?'Called off':'';
  return {event,date,time,address,dispatch,alertAreaCode:area,incidentFamily:code.slice(0,-2),incidentCode:code,dispatchCode:code?('Code '+code.slice(-1)):'',primary:area.slice(0,4),role:area?(area.slice(0,4)===brigadeCode.toUpperCase()?'Primary':'Support'):'',paged:[...units],raw,messageText:source,warning:idList.length>1?'More than one event was found. Check the job number and address.':event&&date&&event.slice(1,5)!==date.slice(2,4)+date.slice(5,7)?'Job number and pager date may not match. Check both.':'',status};
}
// Crop the actual original pixels using OCR line locations. Never fabricate
// or substitute a reconstructed message. When there is no reliable rectangle,
// the interface keeps the original under a separate reveal control.
export function cropRect(lines, parsed, pass, prepared){
  if(!parsed?.event||!Array.isArray(lines)||!lines.length||!pass?.width||!pass?.height)return null;
  const sorted=lines.slice().sort((a,b)=>a.top-b.top||a.left-b.left);
  const eventIndex=sorted.findIndex(l=>String(l.text).toUpperCase().replace(/\s/g,"").includes(parsed.event));
  if(eventIndex<0)return null;
  let header=-1;
  for(let i=eventIndex;i>=0;i--)if(/\bEMERGEN(?:CY|CV)\b/i.test(sorted[i].text)){header=i;break;}
  if(header<0)return null;
  if(!sorted.slice(header,eventIndex+1).some(l=>/\bALERT\b/i.test(l.text)))return null;
  let end=eventIndex;
  for(let i=eventIndex+1;i<sorted.length;i++){
    const l=sorted[i],prev=sorted[end];
    if(/\b(?:EMERGENCY|EMERGENCV|NON.EMERGENCY|RE:\s*EVENT)\b/i.test(l.text))break;
    if(l.top-prev.bottom>Math.max(8,(prev.bottom-prev.top)*1.8))break;
    if(!/\b(?:C[A-Z]{4}|AFP|AFPR|AV|MTDU|CONN|GROV|FRES|P\d{2}|R\d{2})\b/i.test(l.text))break;
    end=i;
  }
  const group=sorted.slice(header,end+1);
  const origin=pass.key.startsWith("emergencytrim")?prepared.crop:{x:0,y:Math.floor(prepared.source.height*.08),width:prepared.source.width,height:Math.floor(prepared.source.height*.84)};
  const sx=origin.width/pass.width,sy=origin.height/pass.height;
  const pad=Math.max(10,Math.round(prepared.source.width*.025));
  const left=Math.max(0,Math.floor(origin.x+Math.min(...group.map(l=>l.left))*sx-pad));
  const top=Math.max(0,Math.floor(origin.y+Math.min(...group.map(l=>l.top))*sy-pad));
  const right=Math.min(prepared.source.width,Math.ceil(origin.x+Math.max(...group.map(l=>l.right))*sx+pad));
  const bottom=Math.min(prepared.source.height,Math.ceil(origin.y+Math.max(...group.map(l=>l.bottom))*sy+pad));
  if(right-left<prepared.source.width*.25||bottom-top<20||bottom-top>prepared.source.height*.95)return null;
  return {x:left,y:top,width:right-left,height:bottom-top};
}
async function makeCrop(prepared,rect){
  if(!rect)return null;
  const canvas=document.createElement("canvas");canvas.width=rect.width;canvas.height=rect.height;
  canvas.getContext("2d").drawImage(prepared.originalCanvas,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);
  return new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
}
export async function readScreenshot(file,onStatus){
  onStatus("Preparing screenshot…");
  const prepared=await prepareOcrImage(file);
  onStatus("Reading pager message…");
  try{
    await loadOcr();
    const result=await readPreparedOcr(prepared,{onProgress:()=>onStatus("Reading pager message…")});
    const best=result.best, text=best?.rawText||"";
    const parsed=parsePager(text,"");
    const rect=cropRect(best?.lines,parsed,best,prepared);
    const crop=await makeCrop(prepared,rect).catch(()=>null);
    return {text,crop};
  }catch(error){return {text:"",crop:null,error:String(error.message||error)};}
}
