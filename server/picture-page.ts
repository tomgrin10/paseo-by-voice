import type { Shot } from "./pictures.ts";

/**
 * The page that shows pictures inside the chat ("MCP Apps", version 2026-01-26; ChatGPT and Claude both have it). It gets them from the
 * tool's answer, loads nothing, calls nothing and keeps nothing.
 */
export const PAGE_URI = "ui://paseo-by-voice/pictures-1.html", PAGE_MIME = "text/html;profile=mcp-app", GIVEN = "paseo-by-voice/pictures";
/** For the page only: the app's model doesn't get this part. `data` is left out where the page finds the picture beside the words. */
export const given = (shots: Shot[], data: boolean) => ({ [GIVEN]: shots.map(s => ({ name: s.name, mime: s.mime, ...(data ? { data: s.data.toString("base64") } : {}) })) });

const STYLE = `:root{color-scheme:light dark;--fg:#1a1a1a;--dim:#666;--line:#0002;--bg:#f4f4f4}:root[data-theme=dark]{--fg:#f2f2f2;--dim:#a5a5a5;--line:#fff3;--bg:#222}@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--fg:#f2f2f2;--dim:#a5a5a5;--line:#fff3;--bg:#222}}*{box-sizing:border-box}html,body{margin:0;background:transparent;color:var(--fg);font:15px/1.4 -apple-system,system-ui,sans-serif}#all{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding:2px 2px 8px}figure{margin:0;flex:0 0 100%;scroll-snap-align:center;min-width:0}#all.more figure{flex-basis:90%}button{all:unset;display:block;width:100%;cursor:zoom-in;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--bg)}button:focus-visible{outline:2px solid var(--fg);outline-offset:1px}img{display:block;width:100%;max-height:520px;object-fit:contain}figcaption{padding:6px 2px 0;color:var(--dim);overflow-wrap:anywhere}#all.full{flex-direction:column;overflow:visible;gap:22px;padding:60px 12px 32px}#all.full figure{flex-basis:auto}#all.full img{max-height:none}#all.full button{cursor:zoom-out}p{margin:4px 2px;color:var(--dim)}`;
const SCRIPT = `(()=>{
const all=document.getElementById("all"),say=document.getElementById("say"),root=document.documentElement,waits=new Map;let n=0,full=false,can=false,shown="";
const send=m=>parent.postMessage({jsonrpc:"2.0",...m},"*"),ask=(method,params)=>new Promise((ok,no)=>{waits.set(++n,{ok,no});send({id:n,method,params})}),tell=(method,params)=>send({method,params});
const size=()=>{const r=document.body.getBoundingClientRect();tell("ui/notifications/size-changed",{width:Math.ceil(r.width),height:Math.ceil(r.height)})};
const look=c=>{if(!c)return;if(c.theme)root.dataset.theme=c.theme;if(c.availableDisplayModes)can=c.availableDisplayModes.includes("fullscreen");if(c.displayMode){full=c.displayMode==="fullscreen";all.classList.toggle("full",full)}size()};
const press=async i=>{const to=full?"inline":"fullscreen";try{if(can){const r=await ask("ui/request-display-mode",{mode:to});look({displayMode:r&&r.mode||to})}else if(window.openai&&openai.requestDisplayMode){const r=await openai.requestDisplayMode({mode:to});look({displayMode:r&&r.mode||to})}else look({displayMode:to})}catch{look({displayMode:to})}all.children[i]&&all.children[i].scrollIntoView({block:"start",inline:"center"})};
const show=r=>{const mine=((r&&r._meta||{})["${GIVEN}"])||[],beside=(r&&r.content||[]).filter(c=>c&&c.type==="image"&&c.data),list=(mine.length?mine:beside).map((p,i)=>({name:p.name||"",mime:p.mime||beside[i]&&beside[i].mimeType,data:p.data||beside[i]&&beside[i].data})).filter(p=>/^image\\/(png|jpeg|webp)$/.test(p.mime)&&p.data);
const key=list.length+":"+list.map(p=>p.data.length+p.data.slice(-40)).join();if(list.length&&key===shown)return;if(!list.length){if(!shown)say.textContent="No picture came with this. Paseo shows it, in the chat that named it.";size();return}
shown=key;say.textContent="";all.classList.toggle("more",list.length>1);all.replaceChildren(...list.map((p,i)=>{const f=document.createElement("figure"),b=document.createElement("button"),g=document.createElement("img"),c=document.createElement("figcaption");b.type="button";b.setAttribute("aria-label","Larger or smaller: "+(p.name||"picture"));b.onclick=()=>void press(i);g.alt=p.name||"Picture";g.onload=size;g.onerror=()=>{g.remove();b.textContent="This app couldn't open this picture."};g.src="data:"+p.mime+";base64,"+p.data;c.textContent=(list.length>1?(i+1)+" of "+list.length+(p.name?": ":""):"")+p.name;b.append(g);f.append(b,c);return f}));size()};
addEventListener("message",e=>{if(e.source!==parent)return;const m=e.data;if(!m||m.jsonrpc!=="2.0")return;if(m.id!==undefined&&!m.method){const w=waits.get(m.id);waits.delete(m.id);if(w)m.error?w.no(m.error):w.ok(m.result);return}
if(m.method==="ui/notifications/tool-result")show(m.params);else if(m.method==="ui/notifications/host-context-changed")look(m.params);else if(m.id!==undefined)send({id:m.id,result:{}})});
const older=()=>{const o=window.openai;if(!o)return;const t=o.toolResponseMetadata;if(t)show(t[
"${GIVEN}"]?{_meta:t}:t);if(o.theme)look({theme:o.theme})};addEventListener("openai:set_globals",older);
new ResizeObserver(size).observe(document.body);
ask("ui/initialize",{protocolVersion:"2026-01-26",appInfo:{name:"paseo-by-voice",version:"1"},appCapabilities:{availableDisplayModes:["inline","fullscreen"]}}).then(r=>{look(r&&r.hostContext);tell("ui/notifications/initialized",{})},()=>{});older()})()`;
export const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pictures from Paseo</title><style>${STYLE}</style></head><body><p id="say">Waiting for the pictures</p><div id="all"></div><script>${SCRIPT}</script></body></html>`;
/** It may load nothing from anywhere. */
export const pageMeta = { ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false } };
