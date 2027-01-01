// Made for Guy.
// The film diary's pages: the rating box on a title's Mycelium page, and /{token}/diary.
import { parseCsv } from "./extract.js";

export const DIARY_CSS = `
.stars{display:inline-flex;font-size:2.1rem;line-height:1;touch-action:manipulation}
.stars button{all:unset;cursor:pointer;width:.55em;overflow:hidden;color:#3a3a4e;height:1.1em}
.stars button:nth-child(even) span{margin-left:-.55em}.stars button span{display:inline-block;width:1.1em;text-align:center}
.stars button.on{color:var(--star)}.stars button:focus-visible{outline:2px solid var(--accent)}
.st{color:var(--star);letter-spacing:1px}
textarea.rev{width:100%;min-height:110px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:10px;font:inherit;resize:vertical}
.ent{display:grid;grid-template-columns:54px 1fr auto;gap:12px;padding:12px 0;border-top:1px solid var(--border);align-items:start}
.ent img,.ent .noimg{width:54px;aspect-ratio:2/3;object-fit:cover;border-radius:5px;background:var(--s2)}
.ent p{white-space:pre-wrap;margin-top:4px;overflow-wrap:anywhere}.ent a{color:inherit}
.bars{display:flex;align-items:flex-end;gap:4px;height:70px;margin-top:12px}.bars div{flex:1;background:var(--star);border-radius:3px 3px 0 0;min-height:2px}
#dtabs .btn[aria-pressed="true"]{background:var(--accent);color:#fff}
input[type=date]{background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:8px;font:inherit;color-scheme:dark}
`;
// shared by both pages (runs in the browser)
const STAR_JS = `
const starText=n=>"★".repeat(Math.floor(n||0))+((n||0)%1?"½":"");
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const niceDay=d=>new Date(d+"T00:00:00Z").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
`;

export const rateBox = ({ shareOn }) => `
<section class="card"><h2>Your rating</h2>
  <div class="row"><div class="stars" id="stars" role="group" aria-label="Your rating">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-s="${(i + 1) / 2}" aria-label="${(i + 1) / 2} star${i === 1 ? "" : "s"}"><span>★</span></button>`).join("")}</div>
    <span class="note" id="starNote"></span><button class="btn ghost" id="starClear" type="button">Clear</button></div>
  <label for="rev" class="note" style="display:block;margin:14px 0 6px">Review (optional)</label>
  <textarea class="rev" id="rev" maxlength="10000"></textarea>
  <div class="row" style="margin-top:10px"><label class="chk"><input type="checkbox" id="log" checked> Log it in my diary, watched on</label><input type="date" id="day" aria-label="Day watched">
    <label class="chk"><input type="checkbox" id="again"> Seen it before</label><label class="chk"><input type="checkbox" id="spoil"> Has spoilers</label></div>
  <input type="text" id="tags" placeholder="Tags, separated by commas (optional)" style="margin-top:10px">
  <div class="row" style="margin-top:12px"><button class="btn primary" id="saveRate" type="button">Save</button><span class="note" id="rateNote" role="status">${shareOn ? "Reviews show on your share page (you turned that on in settings)." : "Only you can see this."}</span></div>
  <div id="ents" style="margin-top:14px"></div></section>`;

// "js" writes a value into the page safely. The names here don't clash with the title page's own script.
export const rateScript = ({ token, type, id, mine, entries, js }) => `${STAR_JS}
let mine=${js(mine)},ents=${js(entries)},was=null;const g=x=>document.getElementById(x),RID=${js(id)},RTY=${js(type)};
const send=(path,b)=>fetch("/"+${js(token)}+"/api/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(r=>r.json()).catch(()=>({error:"That didn't reach Mycelium. Try again."}));
function drawStars(){document.querySelectorAll("#stars button").forEach(b=>{b.classList.toggle("on",+b.dataset.s<=mine.s);b.setAttribute("aria-pressed",+b.dataset.s===mine.s)});g("starNote").textContent=mine.s?mine.s+" of 5":"Not rated";g("starClear").classList.toggle("hidden",!mine.s)}
function drawEnts(){g("ents").innerHTML=ents.length?"<h3>Your diary for this title</h3>"+ents.map(e=>'<div class="row" style="padding:6px 0;border-top:1px solid var(--border)"><span style="flex:1">'+niceDay(e.day)+' <span class="st">'+starText(e.stars)+'</span>'+(e.rewatch?' <span class="note">rewatch</span>':'')+(e.review?' <span class="note">review</span>':'')+'</span><button class="btn ghost" type="button" data-edit="'+e.day+'">Edit</button><button class="btn ghost" type="button" data-del="'+e.day+'">Delete</button></div>').join(""):""}
const fill=e=>{g("rev").value=e.review||"";g("day").value=e.day||today();g("again").checked=!!e.rewatch;g("spoil").checked=!!e.spoiler;g("tags").value=(e.tags||"").split(",").filter(Boolean).join(", ")};
fill({review:mine.r,spoiler:mine.sp,rewatch:ents.length>0});g("log").checked=!ents.length;   // already logged: Save changes the review unless you tick a new day
drawStars();drawEnts();
const say=t=>{g("rateNote").textContent=t};
const took=j=>{if(j.error){say(j.error);return false}mine=j.mine;ents=j.entries;drawStars();drawEnts();paint(j);return true};
g("stars").onclick=async e=>{const b=e.target.closest("button");if(!b)return;mine.s=+b.dataset.s;drawStars();if(was)return;say("Saving…");if(took(await send("rate",{id:RID,type:RTY,stars:mine.s})))say("Rating saved.")};
g("starClear").onclick=async()=>{mine.s=0;drawStars();if(was)return;if(took(await send("rate",{id:RID,type:RTY,stars:0})))say("Rating removed.")};
g("saveRate").onclick=async()=>{say("Saving…");const log=g("log").checked||!!was,b={id:RID,type:RTY,stars:mine.s,review:g("rev").value,spoiler:g("spoil").checked};
  const j=await send(log?"diary":"rate",log?{...b,day:g("day").value,was,rewatch:g("again").checked,tags:g("tags").value}:b);
  if(took(j)){was=null;g("log").checked=false;say(log?"Saved to your diary.":ents.length?"Saved as your current review. To change a day in your diary, press Edit beside it.":"Saved.")}};
g("ents").onclick=async e=>{const d=e.target.dataset;if(d.edit){const x=ents.find(y=>y.day===d.edit);was=x.day;mine={...mine,s:x.stars||0};fill(x);drawStars();g("log").checked=true;say("Editing "+niceDay(x.day)+". Press Save when done.");g("rev").focus()}
  if(d.del&&confirm("Delete the diary entry for "+niceDay(d.del)+"?")){if(took(await send("diary/remove",{id:RID,type:RTY,day:d.del}))){was=null;say("Entry deleted. Your rating and review stay.")}}};
g("newMg").onclick=async()=>{const n=g("mgName").value.trim();if(!n)return;const l=await send("lists",{name:n,mg:true});if(!l.lid)return say(l.error||"That didn't work.");await send("member",{id:RID,type:RTY,list:"l:"+l.lid,on:true});location.reload()};
`;

export function diaryBody({ token }) {
  return `<style>${DIARY_CSS}</style><div class="wrap">
<h1><img src="/logo.svg" alt="">My film diary</h1>
<p class="lead">What you watched, what you thought of it, and your own microgenres. It belongs to your Mycelium, and you can take it all out at any time. <a href="/${token}/guide#rate">How to use it</a></p>
<section class="card"><label for="q"><b>Log a film or series</b></label>
  <div class="row" style="margin-top:8px"><input type="text" id="q" placeholder="Search by title" style="max-width:420px;margin:0"><button class="btn primary" id="find" type="button">Search</button></div><div id="hits"></div></section>
<div class="row" id="dtabs" style="margin:18px 0" role="group" aria-label="Sections">${[["diary", "Diary"], ["ratings", "Ratings"], ["reviews", "Reviews"], ["mg", "My microgenres"], ["files", "Import and export"]]
    .map(([k, l], i) => `<button class="btn" type="button" data-t="${k}" aria-pressed="${!i}">${l}</button>`).join("")}</div>
<section class="card" id="sec-list"><div class="row" id="sorts"></div><div id="stat" class="note"></div><div id="rows"></div><button class="btn ghost hidden" id="more" type="button" style="margin-top:12px">Show more</button></section>
<section class="card hidden" id="sec-mg"><h2>My microgenres</h2>
  <p class="note">Make one up, then add titles to it from their Mycelium page (choose 🍄 Mycelium on a title in Stremio, or search above). Each one is in Discover under ✎ Your own genres. Stremio lists a new one after Mycelium's next update there; "Install everything in Stremio" in settings does it at once.</p>
  <div class="row" style="margin-top:10px"><input type="text" id="mgNew" placeholder="Name, for example Swampcore" style="max-width:320px;margin:0"><button class="btn primary" id="mgAdd" type="button">Make it</button></div><div id="mgs"></div></section>
<section class="card hidden" id="sec-files"><h2>Bring in from Letterboxd</h2>
  <p class="note"><a href="/${token}/guide#lbin">Step-by-step guide</a></p>
  <p class="note">On Letterboxd: Settings, then Data, then Export your data. Choose the ZIP file it gives you (or the diary, reviews, ratings or watched CSV files from inside it). It is read in your browser; only the titles, dates, ratings, tags and reviews are sent to Mycelium. You can bring in a newer file later: nothing is added twice.</p>
  <input type="file" id="lb" accept=".zip,.csv" multiple style="margin-top:10px" aria-label="Letterboxd export file">
  <label class="chk" style="margin-top:8px"><input type="checkbox" id="lbWins"> Where both have a rating or review, use Letterboxd's (otherwise yours in Mycelium stays)</label>
  <div class="row" style="margin-top:10px"><button class="btn primary" id="lbGo" type="button">Bring it in</button><span class="note" id="lbNote" role="status"></span></div>
  <div class="bar hidden" id="lbBar"><i id="lbFill"></i></div><details class="hidden" id="lbMiss" style="margin-top:8px"><summary class="note"></summary><p class="note"></p></details>
  <h2 style="margin-top:26px">Take out to Letterboxd</h2>
  <p class="note"><a href="/${token}/guide#lbout">Step-by-step guide</a></p>
  <p class="note">Makes a file with your diary, ratings, tags and reviews. Upload it at <a href="https://letterboxd.com/import/" target="_blank" rel="noopener">letterboxd.com/import</a>. Films only; series are left out. This last step is by hand, because Mycelium has no access to write to Letterboxd.</p>
  <div class="row" style="margin-top:10px"><button class="btn" id="outNew" type="button">What's new since last time</button><button class="btn" id="outAll" type="button">Everything</button><span class="note" id="outNote" role="status"></span></div>
  <h2 style="margin-top:26px">Trakt (optional)</h2>
  <p class="note"><a href="/${token}/guide#trakt">What Trakt is, and the steps</a>. You don't need it: it is here for people who already keep their history there.</p>
  <p class="note" style="margin-top:8px"><b>Bring in:</b> on Trakt, open Settings, then Data, then Export now. Choose the ZIP file it gives you. It is read in your browser. Films bring their dates and ratings; series bring their ratings.</p>
  <input type="file" id="tk" accept=".zip,.json" multiple style="margin-top:10px" aria-label="Trakt export file">
  <label class="chk" style="margin-top:8px"><input type="checkbox" id="tkList"> Put my Trakt watchlist in my library too</label>
  <div class="row" style="margin-top:10px"><button class="btn primary" id="tkGo" type="button">Bring it in</button><button class="btn" id="tkOut" type="button">Make a file for Trakt</button><span class="note" id="tkNote" role="status"></span></div>
  <h2 style="margin-top:26px">Full copy</h2><p class="note">Everything in your diary, series too, as one file of your own.</p>
  <div class="row" style="margin-top:10px"><a class="btn ghost" href="/${token}/api/export?format=diary" download>Download my diary</a></div></section>
<p class="note"><a href="/${token}/configure">← Back to settings</a></p></div>`;
}

export const diaryScript = ({ token, js, common }) => `
const token=${js(token)};
${common}
${STAR_JS}
${parseCsv.toString()}
let tab="diary",off=0,sort="newest",turn=0;
const page=x=>"/"+token+"/act/"+x.type+"/"+x.id;
const img=x=>x.poster?'<img loading="lazy" alt="" src="'+esc(x.poster)+'">':'<div class="noimg"></div>';
const row=x=>'<div class="ent"><a href="'+page(x)+'" tabindex="-1" aria-hidden="true">'+img(x)+'</a><div><a href="'+page(x)+'"><b>'+esc(x.name||x.id)+'</b></a> <span class="note">'+esc(x.year||"")+(x.type==="series"?" · series":"")+'</span><div><span class="st">'+starText(x.stars)+'</span>'+(x.rewatch?' <span class="note">rewatch</span>':"")+(x.tags?' <span class="note">'+esc(x.tags.split(",").join(" · "))+'</span>':"")+'</div>'+(x.review&&tab!=="ratings"?(x.spoiler?'<details><summary class="note">Has spoilers</summary><p>'+esc(x.review)+'</p></details>':'<p>'+esc(x.review)+'</p>'):"")+'</div><span class="note">'+(x.day?niceDay(x.day):"")+'</span></div>';
async function draw(add){const mineTurn=++turn;if(!add){off=0;$("rows").innerHTML='<p class="note">Loading…</p>'}
  const r=await api(tab==="diary"?"diary?offset="+off:"ratings?offset="+off+"&sort="+sort+(tab==="reviews"?"&reviews=1":""));if(mineTurn!==turn)return;if(r.error)return toast(r.error);
  const h=r.map(row).join("");if(add)$("rows").insertAdjacentHTML("beforeend",h);else $("rows").innerHTML=h||'<p class="note" style="margin-top:8px">'+({diary:"Nothing logged yet. Search for something above, or bring in your Letterboxd file.",ratings:"Nothing rated yet.",reviews:"No reviews yet."})[tab]+'</p>';
  off+=r.length;$("more").classList.toggle("hidden",r.length<100)}
async function stat(){const s=await api("diary/stats");if(s.error)return;const max=Math.max(1,...s.hist.map(h=>h.n));
  $("stat").innerHTML=s.entries||s.rated?"<b>"+s.entries.toLocaleString()+"</b> in the diary, <b>"+s.thisYear.toLocaleString()+"</b> this year · <b>"+s.rated.toLocaleString()+"</b> rated"+(s.rated?", "+s.average+" on average":"")+" · <b>"+s.reviews.toLocaleString()+"</b> reviews"
   +(s.rated?'<div class="bars" role="img" aria-label="How many titles have each rating">'+[.5,1,1.5,2,2.5,3,3.5,4,4.5,5].map(n=>{const c=(s.hist.find(h=>h.stars===n)||{n:0}).n;return '<div title="'+n+" stars: "+c+'" style="height:'+Math.round(100*c/max)+'%"></div>'}).join("")+'</div>':""):""}
$("more").onclick=()=>draw(true);
$("dtabs").onclick=e=>{const b=e.target.closest("[data-t]");if(!b)return;tab=b.dataset.t;document.querySelectorAll("#dtabs .btn").forEach(x=>x.setAttribute("aria-pressed",x===b));
  const L=["diary","ratings","reviews"].includes(tab);$("sec-list").classList.toggle("hidden",!L);$("sec-mg").classList.toggle("hidden",tab!=="mg");$("sec-files").classList.toggle("hidden",tab!=="files");
  $("sorts").innerHTML=L&&tab!=="diary"?'<label for="so" class="note">Sort</label><select id="so" style="width:auto">'+[["newest","Latest"],["stars","Highest rated"],["low","Lowest rated"],["year","Newest releases"],["name","A–Z"]].map(([k,l])=>'<option value="'+k+'"'+(k===sort?" selected":"")+'>'+l+'</option>').join("")+'</select>':"";
  if($("so"))$("so").onchange=()=>{sort=$("so").value;draw()};if(L)draw();if(tab==="mg")mgs()};
// ── search ──
async function find(){const q=$("q").value.trim();if(!q)return;$("hits").innerHTML='<p class="note">Searching…</p>';
  const r=await Promise.all(["movie","series"].map(t=>fetch("https://v3-cinemeta.strem.io/catalog/"+t+"/top/search="+encodeURIComponent(q)+".json").then(x=>x.json()).catch(()=>({metas:[]}))));
  const m=r.flatMap((x,i)=>(x.metas||[]).slice(0,6).map(y=>({id:y.imdb_id||y.id,type:i?"series":"movie",name:y.name,year:y.releaseInfo,poster:y.poster}))).filter(x=>/^tt\\d+$/.test(x.id));
  $("hits").innerHTML=m.map(row).join("")||'<p class="note">Nothing found.</p>'}
$("find").onclick=find;$("q").onkeydown=e=>{if(e.key==="Enter")find()};
// ── own microgenres ──
async function mgs(){const l=(await api("lists")).filter(x=>x.mg);$("mgs").innerHTML=l.map(x=>'<div class="row" style="padding:8px 0;border-top:1px solid var(--border)"><b style="flex:1">✎ '+esc(x.name)+'</b><span class="note">'+(x.n||0)+(x.n===1?' title':' titles')+'</span><button class="btn ghost" type="button" data-del="'+x.lid+'">Delete</button></div>').join("")}
$("mgAdd").onclick=async()=>{const n=$("mgNew").value.trim();if(!n)return;await api("lists",{name:n,mg:true});$("mgNew").value="";mgs()};
$("mgs").onclick=async e=>{const d=e.target.dataset.del;if(d&&confirm("Delete this microgenre? The titles in it stay in your other lists.")){await api("lists/"+d+"/delete",{});mgs()}};
// ── Letterboxd's ZIP, read in the browser ──
async function unzip(buf,want){want=want||/^(?:letterboxd-[^/]*\\/)?(diary|reviews|ratings|watched)\\.csv$/;const v=new DataView(buf),out={};let i=buf.byteLength-22;while(i>=0&&v.getUint32(i,true)!==0x06054b50)i--;if(i<0)throw new Error("That ZIP file can't be read.");
  let n=v.getUint16(i+10,true),p=v.getUint32(i+16,true);
  for(;n--;){const how=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),at=v.getUint32(p+42,true);
    const name=new TextDecoder().decode(new Uint8Array(buf,p+46,nl));p+=46+nl+xl+cl;
    // the export's top folder only: "deleted/" and "orphaned/" hold what you removed
    if(!want.test(name))continue;
    const from=at+30+v.getUint16(at+26,true)+v.getUint16(at+28,true),data=new Blob([new Uint8Array(buf,from,size)]);
    out[want.source.includes("json")?name:name.split("/").pop()]=await new Response(how?data.stream().pipeThrough(new DecompressionStream("deflate-raw")):data).text()}
  return out}
const say=t=>{$("lbNote").textContent=t};
$("lbGo").onclick=async()=>{const fs=[...$("lb").files];if(!fs.length)return toast("Choose the file first");$("lbGo").disabled=true;$("lbMiss").classList.add("hidden");
  try{await bringIn(fs)}catch(e){say(e.message||"That didn't work.")}$("lbGo").disabled=false;$("lbBar").classList.add("hidden")};
// what the files say: every film, every dated entry, and each film's rating and latest review
function readFiles(files){
  const films=new Map(),ents=new Map(),rates=new Map();
  for(const [name,text] of Object.entries(files)){for(const r of parseCsv(text.replace(/^\\uFEFF/,""))){const t=r.Name||r.Title;if(!t)continue;
    const y=(r.Year||"").slice(0,4),k=t+"\\u0000"+y,s=+r.Rating||0,wd=r["Watched Date"]||r.WatchedDate||"",day=/^\\d{4}-\\d\\d-\\d\\d$/.test(wd)?wd:"";
    films.set(k,{kind:"title",input:y?t+" ("+y+")":t,ref:k});
    if(day){const ek=k+"|"+day,o=ents.get(ek)||{};ents.set(ek,{k,day,stars:s||o.stars||0,rewatch:/^(yes|true)$/i.test(r.Rewatch||"")||!!o.rewatch,tags:r.Tags||o.tags||"",review:r.Review||o.review||""})}
    const at=day||r.Date||"",o=rates.get(k)||{k,stars:0,review:"",sd:"",rd:"",fixed:false};
    if(/ratings/i.test(name)&&s){o.stars=s;o.fixed=true}else if(s&&!o.fixed&&at>=o.sd){o.stars=s;o.sd=at}
    if(r.Review&&at>=o.rd){o.review=r.Review;o.rd=at}
    rates.set(k,o)}}
  return {films:[...films.values()],ents:[...ents.values()],rates:[...rates.values()]}}
async function bringIn(fs){
  const files={};for(const f of fs){if(/\\.zip$/i.test(f.name))Object.assign(files,await unzip(await f.arrayBuffer()));else files[f.name.toLowerCase()]=await f.text()}
  const got=readFiles(files),all=got.films;
  if(!all.length)throw new Error("No films found in that file. Choose Letterboxd's export ZIP, or its diary, reviews, ratings or watched CSV.");
  const ids=new Map(),miss=[];$("lbBar").classList.remove("hidden");
  for(let at=0;at<all.length;at+=5000){
    const part=all.slice(at,at+5000),s=await api("import/start",{target:"watched",source:"letterboxd",rows:part});if(s.error)throw new Error(s.error);
    const show=q=>{const done=at+(q.total||0)-(q.pending||0);$("lbFill").style.width=Math.round(100*done/all.length)+"%";say("Matching films: "+done.toLocaleString()+" of "+all.length.toLocaleString())};
    const worker=async n=>{let q;do{q=await api("import/"+s.job+"/step",{shard:n,of:4});if(q.error||q.phase==="error")throw new Error(q.error||q.msg);show(q)}while(q.phase==="collect"||q.phase==="resolve")};
    await Promise.all([0,1,2,3].map(worker));
    const rows=(await api("import/"+s.job+"/results")).rows,good=[];
    for(const x of rows){if(x.status===1&&(x.conf==null||x.conf>=70)){good.push(x.idx);ids.set(part[x.idx].ref,{id:x.id,type:x.type})}else miss.push(x.input)}
    for(let i=0;i<good.length;i+=150){say("Adding to Watched…");const j=await api("import/"+s.job+"/commit",{idxs:good.slice(i,i+150),target:"watched"});if(j.error)throw new Error(j.error)}}
  const E=got.ents.filter(x=>ids.has(x.k)).map(({k,...x})=>({...x,...ids.get(k)})),R=got.rates.filter(x=>ids.has(x.k)&&(x.stars||x.review)).map(x=>({stars:x.stars,review:x.review,...ids.get(x.k)}));
  let e=0,r=0;for(let i=0;i<Math.max(E.length,R.length);i+=50){say("Saving your diary…");const j=await api("diary/import",{entries:E.slice(i,i+50),ratings:R.slice(i,i+50),replace:$("lbWins").checked});if(j.error)throw new Error(j.error);e+=j.entries;r+=j.ratings}
  say("Done: "+e.toLocaleString()+" diary entries and "+r.toLocaleString()+" ratings or reviews, from "+ids.size.toLocaleString()+" titles.");
  if(miss.length){const m=$("lbMiss");m.classList.remove("hidden");m.querySelector("summary").textContent=miss.length.toLocaleString()+(miss.length===1?" title wasn't found":" titles weren't found");m.querySelector("p").textContent=miss.join(" · ")}
  stat()}
// ── out to Letterboxd ──
async function out(all){$("outNote").textContent="Making the file…";const r=await api("diary/letterboxd",{all});if(r.error)return $("outNote").textContent=r.error;
  if(!r.files.length)return $("outNote").textContent=all?"Nothing to take out yet.":"Nothing new since last time.";
  r.files.forEach((f,i)=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([f],{type:"text/csv"}));a.download="mycelium-to-letterboxd"+(r.files.length>1?"-"+(i+1):"")+".csv";a.click()});
  $("outNote").textContent=(r.files.length>1?r.files.length+" files":"The file")+" downloaded. Upload "+(r.files.length>1?"them one by one":"it")+" at letterboxd.com/import."}
$("outAll").onclick=()=>out(true);$("outNew").onclick=()=>out(false);
// ── Trakt ── (records are told apart by what is in them, not by file name)
const tkSay=t=>{$("tkNote").textContent=t};
function readTrakt(files){
  const E=new Map(),R=new Map(),W=new Map(),seen=new Map();let noId=0;
  const walk=x=>{if(Array.isArray(x))return x.forEach(walk);if(!x||typeof x!=="object")return;
    const it=x.movie||x.show,type=x.movie?"movie":"series";if(!it||!it.ids)return Object.values(x).forEach(v=>{if(v&&typeof v==="object")walk(v)});
    const id=it.ids.imdb;if(!/^tt\\d+$/.test(id||"")){noId++;return}
    const whole=!x.episode&&!x.season,row={id,type,name:it.title||id};
    if(x.rating&&whole){R.set(id,{...row,stars:x.rating/2})}
    else if(type==="movie"&&(x.watched_at||x.last_watched_at)){const day=(x.watched_at||x.last_watched_at).slice(0,10);seen.set(id,row);E.set(id+day,{...row,day})}
    else if(x.listed_at&&whole)W.set(id,row)};
  Object.values(files).forEach(t=>{try{walk(JSON.parse(t))}catch{}});
  return {E:[...E.values()],R:[...R.values()],W:[...W.values()],seen:[...seen.values()],noId}}
async function shelve(rows,target,what){
  for(let at=0;at<rows.length;at+=5000){const part=rows.slice(at,at+5000),s=await api("import/start",{target:"library",source:"trakt",rows:part.map(x=>({kind:"id",input:x.name,ref:x.id}))});if(s.error)throw new Error(s.error);
    await Promise.all([0,1,2,3].map(async n=>{let q;do{q=await api("import/"+s.job+"/step",{shard:n,of:4});if(q.error||q.phase==="error")throw new Error(q.error||q.msg);tkSay(what+": "+(at+q.total-q.pending).toLocaleString()+" of "+rows.length.toLocaleString())}while(q.phase==="collect"||q.phase==="resolve")}));
    const good=(await api("import/"+s.job+"/results")).rows.filter(x=>x.status===1).map(x=>x.idx);
    for(let i=0;i<good.length;i+=150){const j=await api("import/"+s.job+"/commit",{idxs:good.slice(i,i+150),target});if(j.error)throw new Error(j.error)}}}
$("tkGo").onclick=async()=>{const fs=[...$("tk").files];if(!fs.length)return toast("Choose the file first");$("tkGo").disabled=true;
  try{const files={};for(const f of fs)/\\.zip$/i.test(f.name)?Object.assign(files,await unzip(await f.arrayBuffer(),/\\.json$/)):files[f.name]=await f.text();
    const g=readTrakt(files),have=new Set(g.seen.map(x=>x.id)),rated=g.R.filter(x=>!have.has(x.id));if(!g.E.length&&!g.R.length&&!g.W.length)throw new Error("No films or ratings found. Choose the ZIP file from Trakt's Export now.");
    if(g.seen.length)await shelve(g.seen,"watched","Watched films");if(rated.length)await shelve(rated,"rated","Rated titles");if($("tkList").checked&&g.W.length)await shelve(g.W,"library","Watchlist");
    let e=0,r=0;for(let i=0;i<Math.max(g.E.length,g.R.length);i+=50){tkSay("Saving your diary…");const j=await api("diary/import",{entries:g.E.slice(i,i+50),ratings:g.R.slice(i,i+50)});if(j.error)throw new Error(j.error);e+=j.entries;r+=j.ratings}
    tkSay("Done: "+e.toLocaleString()+" diary entries and "+r.toLocaleString()+" ratings."+(g.noId?" "+g.noId.toLocaleString()+" records had no IMDb number and were left out.":""));stat()
  }catch(e){tkSay(e.message||"That didn't work.")}$("tkGo").disabled=false};
$("tkOut").onclick=async()=>{tkSay("Making the file…");const r=await api("diary/trakt",{});if(r.error)return tkSay(r.error);if(!r.rows.length)return tkSay("Nothing to take out yet.");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(r.rows,null,1)],{type:"application/json"}));a.download="mycelium-to-trakt.json";a.click();tkSay("The file is downloaded. On Trakt, open Settings, then Data, and import it there.")};
stat();draw();
`;
