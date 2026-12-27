// Screenshot reading and pager interpretation. Data is read in the browser,
// never uploaded by this module. Results are suggestions, not confirmed facts.
import {prepareOcrImage} from './ocr-image.js';
import {readPreparedOcr} from './ocr-read.js';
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
  const units=new Set();
  for(const m of unitText.matchAll(/\bC([A-Z]{4})\b/g))units.add(m[1]);
  for(const m of unitText.matchAll(/\b(?:AFP|AFPR|FP|POLICE|AV|P\d{2}[A-Z]?|R\d{2}[A-Z]?|STHB1|LP63)\b/g))units.add(/^(AFP|AFPR|FP|POLICE)$/.test(m[0])?'Police':m[0]);
  if(area)units.add(area.slice(0,4));
  const status=/\bCANCEL RESPONSE NOT REQUIRED\b/.test(s)&&!scored.success?'Called off':'';
  return {event,date,time,address,dispatch,alertAreaCode:area,incidentFamily:code.slice(0,-2),incidentCode:code,dispatchCode:code?('Code '+code.slice(-1)):'',primary:area.slice(0,4),role:area?(area.slice(0,4)===brigadeCode.toUpperCase()?'Primary':'Support'):'',paged:[...units],raw,warning:idList.length>1?'More than one event was found. Check the job number and address.':event&&date&&event.slice(1,5)!==date.slice(2,4)+date.slice(5,7)?'Job number and pager date may not match. Check both.':'',status};
}
export async function readScreenshot(file,onStatus){
  onStatus('Preparing screenshot…');
  const prepared=await prepareOcrImage(file);
  const c=prepared.originalCanvas;
  // Keep a reduced copy for this device, not the original huge image.
  const ratio=Math.min(1,1400/Math.max(c.width,c.height));
  const preview=document.createElement('canvas');preview.width=Math.round(c.width*ratio);preview.height=Math.round(c.height*ratio);
  preview.getContext('2d').drawImage(c,0,0,preview.width,preview.height);
  const screenshot=preview.toDataURL('image/jpeg',.8);
  onStatus('Reading pager message…');
  try{
    await loadOcr();
    const result=await readPreparedOcr(prepared,{onProgress:()=>onStatus('Reading pager message…')});
    return {text:result.best?.rawText||'',screenshot};
  }catch(error){return {text:'',screenshot,error:String(error.message||error)};}
}
