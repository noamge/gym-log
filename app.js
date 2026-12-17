(function(){
"use strict";
const VERSION = "1.3.0";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const LS = {
  get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},
  del(k){try{localStorage.removeItem(k)}catch(e){}}
};
const todayISO = () => {const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)};
const fmtDate = iso => {if(!iso)return"";const [y,m,d]=String(iso).slice(0,10).split("-");return `${+d}.${+m}.${y.slice(2)}`};
const fmtW = w => (w==null||w==="")?"":String(+(+w).toFixed(2));
const num = v => {if(v===""||v==null)return null;const n=parseFloat(String(v).replace(",","."));return isFinite(n)?n:null};
const fmtT = s => {s=Math.max(0,Math.round(s));return `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`};
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function toast(m){const t=$("toast");t.textContent=m;t.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove("show"),2300)}

/* ---------------- data ---------------- */
let sessions = LS.get("gl.sessions",{});      // id -> session
let dirty = new Set(LS.get("gl.dirty",[]));
let settings = Object.assign({syncUrl:"",token:"",choices:{},variant:"gym",lastSync:null}, LS.get("gl.settings",{}));
let notes = LS.get("gl.notes",[]);           // [{scope,key,text}]
let draft = LS.get("gl.draft",null);
const persist = () => {LS.set("gl.sessions",sessions);LS.set("gl.dirty",[...dirty]);LS.set("gl.settings",settings);LS.set("gl.notes",notes)};
const saveDraft = () => LS.set("gl.draft",draft);

const W = id => WORKOUTS.find(w=>w.id===id) || WORKOUTS[0];
const live = () => Object.values(sessions).filter(s=>!s.deleted).sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.updatedAt||0)-(a.updatedAt||0));
const unitOf = id => (EX[id]||{u:"m"}).u;
const weighted = id => ["side","db","m"].includes(unitOf(id));
function range(slot,exId){ const u=unitOf(exId); return (u==="reps") ? [slot.hlo,slot.hhi] : [slot.lo,slot.hi]; }
function nextWorkoutId(){ const l=live()[0]; if(!l) return WORKOUTS[0].id; const i=WORKOUTS.findIndex(w=>w.id===l.workout); return WORKOUTS[(i+1)%WORKOUTS.length].id; }
function lastDateOf(wid){ const s=live().find(x=>x.workout===wid); return s?s.date:null }
function lastFor(exId, skipId){
  for(const s of live()){ if(s.id===skipId) continue; const e=(s.entries||[]).find(x=>x.id===exId); if(e&&e.sets&&e.sets.length) return {s,e}; }
  return null;
}
function choiceFor(wid,slot,variant){ return settings.choices[`${wid}:${slot.slot}:${variant}`] || (variant==="home"?slot.home:slot.main); }
function notesFor(scope,key){ return notes.filter(n=>n.scope===scope && (scope==="global"||n.key===key)).map(n=>n.text).filter(Boolean); }

function advice(slot, exId){
  const def=EX[exId]||{u:"m",step:2.5}, [lo,hi]=range(slot,exId), L=lastFor(exId, draft&&draft.editingId);
  if(def.u==="sec") return {w:null,reps:null,kind:"first",text:`יעד ${lo}–${hi} שניות`,last:L};
  if(def.u==="reps"){
    if(!L) return {w:null,kind:"first",text:`יעד ${lo}–${hi} חזרות`};
    const all=L.e.sets.length>=slot.sets && L.e.sets.every(s=>s.r>=hi);
    return all?{w:null,kind:"up",last:L,text:`הגעת ל־${hi} בכל הסטים: גרסה קשה יותר (בדגשים)`}:{w:null,kind:"hold",last:L,text:`נסה להוסיף חזרה`};
  }
  if(!L) return {w:null,kind:"first",text:"משקל לפי הסט הראשון"};
  const cnt={}; L.e.sets.forEach(s=>{const k=s.w??0;cnt[k]=(cnt[k]||0)+1});
  const baseW=+Object.keys(cnt).sort((x,y)=>cnt[y]-cnt[x]||y-x)[0];
  const done=L.e.sets.length>=slot.sets && L.e.sets.every(s=>(s.w??0)===baseW && s.r>=hi);
  if(done){ const nw=+(baseW+(def.step||2.5)).toFixed(2); return {w:nw,kind:"up",last:L,text:`כל הסטים ב־${hi}: עולים ל־${fmtW(nw)}`}; }
  return {w:baseW,kind:"hold",last:L,text:`בסיס ${fmtW(baseW)} מהפעם הקודמת. נסה להוסיף חזרה`};
}
function freshSets(slot, exId){
  const a=advice(slot,exId), [lo]=range(slot,exId), lastSets=a.last?a.last.e.sets:[];
  return Array.from({length:slot.sets},(_,i)=>({
    w: weighted(exId) ? (a.w!=null?a.w:(lastSets[i]?.w??null)) : null,
    r: lastSets[i]?.r ?? lo,
    done:false
  }));
}
function newDraft(wid, variant){
  const w=W(wid), ex={};
  w.slots.forEach(sl=>{ const id=choiceFor(wid,sl,variant); ex[sl.slot]={id,sets:freshSets(sl,id)}; });
  return {workout:wid, variant, date:todayISO(), editingId:null, ex, bw:null, startedAt:Date.now()};
}
function ensureDraft(){ if(!draft || !WORKOUTS.some(w=>w.id===draft.workout)){ draft=newDraft(nextWorkoutId(), settings.variant||"gym"); saveDraft(); } }

/* ---------------- logging helpers ---------------- */
function setsLog(sets, exId){
  if(!sets||!sets.length) return "";
  const u=unitOf(exId);
  if(u==="sec") return sets.map(s=>s.r+"s").join(" · ");
  if(u==="reps") return sets.map(s=>s.r).join(",")+" reps";
  const ws=[...new Set(sets.map(s=>fmtW(s.w)))];
  if(ws.length===1) return `${ws[0]||"—"} × ${sets.map(s=>s.r).join(",")}`;
  return sets.map(s=>`${fmtW(s.w)||"—"}×${s.r}`).join(" · ");
}
const unitLabel = id => ({side:"ק״ג לצד",db:"ק״ג",m:"ק״ג"})[unitOf(id)]||"";

/* ---------------- views ---------------- */
let view="workout";
function show(v){ view=v; ["workout","history","weight","settings"].forEach(x=>$("view-"+x).hidden=x!==v);
  document.querySelectorAll(".nav button").forEach(b=>{ if(b.dataset.view===v) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
  $("title").textContent={workout:"יומן אימונים",history:"היסטוריה",weight:"משקל גוף",settings:"הגדרות"}[v];
  render(); window.scrollTo(0,0); }
function render(){ ({workout:renderWorkout,history:renderHistory,weight:renderWeight,settings:renderSettings})[view](); renderSyncPill(); document.querySelectorAll(".stp input").forEach(fitInput); if(typeof markActive==="function") markActive(); }

function renderWorkout(){
  ensureDraft();
  const w=W(draft.workout), nx=nextWorkoutId();
  const wf=[...notesFor("workout",w.id),...notesFor("global")];
  let h=`<div class="chips" role="group" aria-label="אימון">${WORKOUTS.map(x=>{const ld=lastDateOf(x.id);return `<button type="button" class="chip" data-w="${x.id}" aria-pressed="${x.id===w.id}"><b>${esc(x.name)}</b>${x.id===nx?`<span class="next">הבא בתור</span>`:""}<small class="num">${ld?"אחרון: "+fmtDate(ld):"עוד לא בוצע"}</small></button>`}).join("")}</div>
  <div class="row"><div class="seg" role="group" aria-label="מקום"><button type="button" data-var="gym" aria-pressed="${draft.variant==="gym"}">חדר כושר</button><button type="button" data-var="home" aria-pressed="${draft.variant==="home"}">בית</button></div>
  <input type="date" id="d-date" value="${esc(draft.date)}" aria-label="תאריך"></div>
  ${draft.editingId?`<div class="missing">עורך אימון שמור. <button type="button" class="link" id="cancel-edit">ביטול עריכה</button></div>`:""}
  <p class="sub">${esc(w.sub)}${draft.variant==="home"?" · בבית, בלי ציוד":""}</p>
  ${wf.length?`<div class="focus-box"><h4>דגשים להיום</h4><ul>${wf.map(t=>`<li>${esc(t)}</li>`).join("")}</ul></div>`:""}
  <details class="rules"><summary>כללים לכל אימון</summary><ul>${RULES.map(t=>`<li>${esc(t)}</li>`).join("")}</ul></details>
  <div class="ex-list">`;
  w.slots.forEach((sl,i)=>{
    const st=draft.ex[sl.slot]; if(!st) return;
    const id=st.id, def=EX[id]||{n:id,u:"m",tips:[]}, [lo,hi]=range(sl,id), a=advice(sl,id);
    const doneN=st.sets.filter(s=>s.done).length, complete=doneN>=sl.sets;
    const tag = id===sl.main?"":(id===sl.home?`<span class="badge">בית</span>`:`<span class="badge">חלופה</span>`);
    const ef=notesFor("exercise",id);
    const one=!weighted(id);
    h+=`<article class="ex${complete?" complete":""}" id="ex-${sl.slot}">
      <div class="ex-head"><h3>${esc(def.n)}${tag}${def.uni?`<span class="badge">לכל צד</span>`:""}</h3>${(sl.alts.length||sl.home!==sl.main)?`<button type="button" class="swap" data-swap="${sl.slot}">החלף</button>`:""}</div>
      <div class="target"><b class="num">${sl.sets} × ${lo}–${hi}${def.u==="sec"?" שנ׳":""}</b>${sl.rest?` · מנוחה ${fmtT(sl.rest)} <button type="button" class="rest-btn" data-start="${sl.slot}">▶ התחל</button>`:""}${sl.optional?" · אופציונלי":""} · <span class="num">${i+1}/${w.slots.length}</span></div>
      <div class="prev">${a.last?`<span>פעם קודמת (${fmtDate(a.last.s.date)}):</span><span class="log">${esc(setsLog(a.last.e.sets,id))}</span>`:""}<span class="pill ${a.kind}">${esc(a.text)}</span></div>
      ${ef.map(t=>`<div class="focus"><b>דגש:</b> ${esc(t)}</div>`).join("")}
      <div class="sets">${st.sets.map((s,j)=>`<div class="set${s.done?" done":""}${one?" onecol":""}">
        <span class="idx">${j+1}</span>
        ${one?"":stepper(sl.slot,j,"w",s.w,unitLabel(id))}
        ${stepper(sl.slot,j,"r",s.r,def.u==="sec"?"שניות":"חזרות")}
        <button type="button" class="ok" data-done="${sl.slot}" data-i="${j}" aria-label="סט ${j+1} הושלם" aria-pressed="${s.done}">✓</button>
      </div>`).join("")}</div>
      <div class="set-btns"><button type="button" class="ghost" data-add="${sl.slot}">+ סט</button>${st.sets.length>1?`<button type="button" class="ghost" data-rm="${sl.slot}">− סט</button>`:""}</div>
      ${def.tips&&def.tips.length?`<details class="tips"><summary>דגשים לתרגיל</summary><ul>${def.tips.map(t=>`<li>${esc(t)}</li>`).join("")}</ul></details>`:""}
    </article>`;
  });
  const total=w.slots.reduce((n,sl)=>n+(draft.ex[sl.slot]?.sets.filter(s=>s.done).length||0),0);
  h+=`</div><div class="finish"><button type="button" class="primary" id="finish">${draft.editingId?"עדכן אימון":"סיים אימון"} · ${total} סטים</button>
  <button type="button" class="secondary" id="reset-draft">התחל מחדש</button></div>`;
  $("view-workout").innerHTML=h;
}
function stepper(slot,i,f,val,label){
  return `<div class="stp"><button type="button" data-step="-1" data-slot="${slot}" data-i="${i}" data-f="${f}" aria-label="הורד">−</button><label><input inputmode="decimal" data-slot="${slot}" data-i="${i}" data-f="${f}" value="${esc(f==="w"?fmtW(val):(val??""))}" aria-label="${esc(label)}"><small>${esc(label)}</small></label><button type="button" data-step="1" data-slot="${slot}" data-i="${i}" data-f="${f}" aria-label="הוסף">+</button></div>`;
}

/* ---------- workout events ---------- */
$("view-workout").addEventListener("click",e=>{
  const t=e.target.closest("button"); if(!t) return;
  if(t.dataset.w){ if(t.dataset.w===draft.workout) return; if(hasProgress()&&!t.dataset.confirm){ return confirmSheet("להחליף אימון? מה שמילאת באימון הנוכחי יימחק.",()=>{draft=newDraft(t.dataset.w,draft.variant);draft.manual=true;saveDraft();render()}); } draft=newDraft(t.dataset.w,draft.variant); draft.manual=true; saveDraft(); return render(); }
  if(t.dataset.var){ if(t.dataset.var===draft.variant) return; settings.variant=t.dataset.var; persist();
    const keepDate=draft.date; draft=newDraft(draft.workout,t.dataset.var); draft.date=keepDate; saveDraft(); return render(); }
  if(t.dataset.step){ const st=draft.ex[t.dataset.slot], s=st.sets[+t.dataset.i], f=t.dataset.f, dir=+t.dataset.step;
    if(f==="w"){ const step=(EX[st.id]||{}).step||2.5; s.w=Math.max(0,+((num(s.w)||0)+dir*step).toFixed(2)); carryWeight(t.dataset.slot,+t.dataset.i); }
    else { const u=unitOf(st.id); s.r=Math.max(0,(num(s.r)||0)+dir*(u==="sec"?5:1)); }
    saveDraft(); return refreshInput(t.dataset.slot,+t.dataset.i,f,f==="w"?fmtW(s.w):s.r); }
  if(t.dataset.done){ const sl=W(draft.workout).slots.find(x=>x.slot===t.dataset.done), st=draft.ex[t.dataset.done], i=+t.dataset.i, s=st.sets[i];
    s.done=!s.done;
    if(s.done){ if(num(s.r)==null){s.done=false;return toast("מלא חזרות קודם")}
      if(weighted(st.id)&&num(s.w)==null){s.done=false;return toast("מלא משקל קודם")}
      const nx=st.sets[i+1]; if(nx&&!nx.done&&weighted(st.id)&&nx.w==null) nx.w=s.w;
      if(cyc&&cyc.slot===t.dataset.done){ if(cyc.phase==="work") nextPhase(); }
      else if(sl.rest) startTimer(sl.rest,"rest",{info:exName(t.dataset.done)}); keepAwake(); askNotify(); }
    saveDraft(); return render(); }
  if(t.dataset.add){ const st=draft.ex[t.dataset.add], l=st.sets[st.sets.length-1]||{}; st.sets.push({w:l.w??null,r:l.r??null,done:false}); saveDraft(); return render(); }
  if(t.dataset.rm){ draft.ex[t.dataset.rm].sets.pop(); saveDraft(); return render(); }
  if(t.dataset.swap) return swapSheet(t.dataset.swap);
  if(t.id==="finish") return finishSheet();
  if(t.id==="reset-draft") return confirmSheet("להתחיל את האימון מחדש? מה שמילאת יימחק.",()=>{draft=newDraft(nextWorkoutId(),settings.variant);saveDraft();render()});
  if(t.id==="cancel-edit"){ draft=newDraft(nextWorkoutId(),settings.variant); saveDraft(); return render(); }
});
$("view-workout").addEventListener("input",e=>{
  const t=e.target;
  if(t.id==="d-date"){ draft.date=t.value; return saveDraft(); }
  if(t.dataset.slot){ const s=draft.ex[t.dataset.slot].sets[+t.dataset.i]; s[t.dataset.f]=num(t.value); if(t.dataset.f==="w") carryWeight(t.dataset.slot,+t.dataset.i); saveDraft(); }
});
/* a changed weight becomes the base for the not-yet-done sets after it */
function carryWeight(slot,i){ const sets=draft.ex[slot].sets; for(let j=i+1;j<sets.length;j++){ if(sets[j].done) continue; sets[j].w=sets[i].w; refreshInput(slot,j,"w",fmtW(sets[j].w)); } }
function fitInput(el){ const n=String(el.value).length; el.style.fontSize=n>=6?"13px":n>=5?"15px":""; }
function refreshInput(slot,i,f,v){ const el=document.querySelector(`input[data-slot="${slot}"][data-i="${i}"][data-f="${f}"]`); if(el){ el.value=v??""; fitInput(el); } }
document.addEventListener("input",e=>{ if(e.target.matches&&e.target.matches(".stp input")) fitInput(e.target); });
document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest(".rest-btn"); if(b&&draft){ startCycle(b.dataset.start); keepAwake(); askNotify(); } });
function hasProgress(){ return draft && Object.values(draft.ex).some(st=>st.sets.some(s=>s.done)); }

/* ---------- sheets ---------- */
function openSheet(html){ $("sheet").innerHTML=html; $("sheet").hidden=false; $("sheet-bg").hidden=false; }
function closeSheet(){ $("sheet").hidden=true; $("sheet-bg").hidden=true; $("sheet").innerHTML=""; }
$("sheet-bg").addEventListener("click",closeSheet);
function confirmSheet(msg,onYes){
  openSheet(`<h3>${esc(msg)}</h3><div class="btnrow"><button type="button" class="primary" id="c-yes">כן</button><button type="button" class="secondary" id="c-no">ביטול</button></div>`);
  $("c-yes").onclick=()=>{closeSheet();onYes()}; $("c-no").onclick=closeSheet;
}
function swapSheet(slotId){
  const sl=W(draft.workout).slots.find(x=>x.slot===slotId), cur=draft.ex[slotId].id;
  const opts=[[sl.main,"ראשי"],...sl.alts.map(a=>[a,"חדר כושר"]),[sl.home,"בית, בלי ציוד"]].filter((o,i,arr)=>arr.findIndex(x=>x[0]===o[0])===i);
  openSheet(`<h3>החלפת תרגיל</h3><p class="note">אותו שריר ואותה תנועה. כל חלופה נשמרת עם ההיסטוריה שלה.</p>${opts.map(([id,lbl])=>{const L=lastFor(id);return `<button type="button" class="opt" data-pick="${id}" aria-pressed="${id===cur}"><span><b>${esc(EX[id].n)}</b><br><small>${esc(lbl)}${L?` · אחרון ${fmtDate(L.s.date)}: <span class="log">${esc(setsLog(L.e.sets,id))}</span>`:""}</small></span><span>${id===cur?"✓":""}</span></button>`}).join("")}<button type="button" class="secondary" id="s-close" style="width:100%">סגור</button>`);
  $("sheet").onclick=e=>{const b=e.target.closest("[data-pick]"); if(b){ const id=b.dataset.pick; settings.choices[`${draft.workout}:${slotId}:${draft.variant}`]=id; persist();
      const st=draft.ex[slotId]; if(st.id!==id){ draft.ex[slotId]={id,sets:freshSets(sl,id)}; saveDraft(); } closeSheet(); render(); }
    if(e.target.id==="s-close") closeSheet(); };
}
function finishSheet(){
  const w=W(draft.workout), miss=[];
  w.slots.forEach(sl=>{ if(sl.optional) return; const st=draft.ex[sl.slot]; const n=st?st.sets.filter(s=>s.done).length:0; if(n<sl.sets) miss.push(`${EX[st.id].n}: ${sl.sets-n} ${sl.sets-n===1?"סט חסר":"סטים חסרים"}`); });
  const lastBw=live().find(s=>typeof s.bodyWeight==="number");
  const bw=draft.bw, ph=lastBw?fmtW(lastBw.bodyWeight):"";
  openSheet(`<h3>${draft.editingId?"עדכון אימון":"סיום אימון"}</h3>
   ${miss.length?`<div class="missing"><b>חסרים סטים:</b><ul>${miss.map(m=>`<li>${esc(m)}</li>`).join("")}</ul></div>`:`<p class="note">כל הסטים הושלמו.</p>`}
   <div class="field">שקילה בסוף האימון (ק״ג)
     <div class="stp"><button type="button" id="bw-dec">−</button><label><input id="bw-in" inputmode="decimal" value="${esc(fmtW(bw))}" placeholder="${esc(ph)}" aria-label="משקל גוף"><small>ק״ג</small></label><button type="button" id="bw-inc">+</button></div>
     <span class="note">תמיד באותו מצב: בסוף האימון, לפני שאוכלים. אפשר להשאיר ריק.</span></div>
   <div class="btnrow"><button type="button" class="primary" id="f-save">שמור</button><button type="button" class="secondary" id="f-back">חזרה לאימון</button></div>`);
  const inp=$("bw-in"), base=()=>num(inp.value)??num(ph)??70;
  $("bw-dec").onclick=()=>{inp.value=fmtW(Math.max(0,+(base()-0.1).toFixed(1)))};
  $("bw-inc").onclick=()=>{inp.value=fmtW(+(base()+0.1).toFixed(1))};
  $("f-back").onclick=()=>{draft.bw=num(inp.value);saveDraft();closeSheet()};
  $("f-save").onclick=()=>saveSession(num(inp.value));
}
function saveSession(bw){
  const w=W(draft.workout), entries=[];
  w.slots.forEach(sl=>{ const st=draft.ex[sl.slot]; if(!st) return; const sets=st.sets.filter(s=>s.done&&num(s.r)!=null).map(s=>({w:weighted(st.id)?num(s.w):null,r:num(s.r)})); if(sets.length) entries.push({slot:sl.slot,id:st.id,name:EX[st.id].n,sets}); });
  if(!entries.length){ closeSheet(); return toast("סמן ✓ לפחות על סט אחד"); }
  if(bw!=null&&(bw<30||bw>200)) return toast("משקל הגוף לא נראה תקין");
  const id=draft.editingId||uid();
  sessions[id]={id,date:draft.date||todayISO(),workout:w.id,workoutName:w.name,variant:draft.variant,entries,bodyWeight:bw,updatedAt:Date.now(),deleted:false};
  dirty.add(id); persist();
  const was=!!draft.editingId;
  draft=newDraft(nextWorkoutId(),settings.variant); saveDraft();
  closeSheet(); stopTimer(); releaseWake(); toast(was?"האימון עודכן":"האימון נשמר"); render(); sync();
}

/* ---------------- timer (work/rest cycle + plain rest) ---------------- */
let tEnd=0,tTotal=0,tInt=null,tFired=false,cyc=null,tPaused=null,tLastBeep=-1,tLabel={};
const workSec=()=>settings.work||35;
const exName=slot=>{ const st=draft&&draft.ex[slot]; return st?((EX[st.id]||{}).n||""):""; };
function startCycle(slot){
  const st=draft.ex[slot], sl=W(draft.workout).slots.find(x=>x.slot===slot); if(!st||!sl) return;
  let i=st.sets.findIndex(x=>!x.done); if(i<0) i=st.sets.length;
  cyc={slot,set:i,n:Math.max(st.sets.length,i+1),phase:"work",rest:sl.rest||90};
  startTimer(workSec(),"work"); scrollToActive();
}
function nextPhase(auto){
  const base=auto?tEnd:Date.now();   // automatic changes chain on the planned end, so a late wake-up doesn't stretch the plan
  if(!cyc){ stopTimer(); return; }
  if(cyc.phase==="work"){
    if(cyc.set+1>=cyc.n){ const c=cyc; cyc=null; startTimer(c.rest,"rest",{info:`${exName(c.slot)} · לתרגיל הבא`},base); return; }
    cyc.phase="rest"; startTimer(cyc.rest,"rest",{},base); scrollToActive();
  } else { cyc.set++; cyc.phase="work"; startTimer(workSec(),"work",{},base); scrollToActive(); }
}
function timerText(mode,c=cyc){
  if(c){
    const nm=exName(c.slot);
    return mode==="work"?{phase:"עבודה",info:`${nm} · סט ${c.set+1}/${c.n}`,main:"✓ סיימתי סט"}
                        :{phase:"מנוחה",info:`הבא: ${nm} · סט ${c.set+2}/${c.n}`,main:"▶ התחל סט"};
  }
  return {phase:"מנוחה",info:"",main:"דלג"};
}
function startTimer(sec,mode="rest",over={},base){
  tLabel=Object.assign(timerText(mode),over); tTotal=sec; tEnd=(base||Date.now())+sec*1000; tFired=false; tPaused=null; tLastBeep=-1;
  const T=$("timer"); T.dataset.mode=mode; T.hidden=false; T.classList.remove("over","paused");
  $("t-phase").textContent=tLabel.phase; $("t-info").textContent=tLabel.info; $("t-main").textContent=tLabel.main; $("t-pause").textContent="⏸";
  document.body.classList.add("has-timer");
  clearInterval(tInt); tInt=setInterval(tick,250); tick(); unlockAudio(); markActive(); notifyTimer(false); nativeSync();
}
function stopTimer(){ clearInterval(tInt); tInt=null; cyc=null; tPaused=null; $("timer").hidden=true; document.body.classList.remove("has-timer"); markActive(); clearTimerNote(); nativeSync(); }
function leftSec(){ return tPaused!=null?tPaused:(tEnd-Date.now())/1000; }
function tick(){
  const left=leftSec();
  $("t-val").textContent= left>=0?fmtT(Math.ceil(left-0.001)):"+"+fmtT(-left);
  $("t-fill").style.width=Math.min(100,Math.max(0,100*(1-left/tTotal)))+"%";
  $("timer").classList.toggle("soon", left>0&&left<=5);
  const whole=Math.ceil(left);
  if(tPaused==null && whole>=1 && whole<=3 && whole!==tLastBeep){ tLastBeep=whole; tickBeep(); }
  if(left<=0&&!tFired&&tPaused==null){ tFired=true;
    if(cyc){ const was=cyc.phase; alertDone(was==="work"?"מנוחה":`סט ${cyc.set+2} – לעבודה`); nextPhase(true); if(document.hidden) notifyTimer(true); return; }
    $("timer").classList.add("over"); $("t-phase").textContent="נגמר"; $("t-main").textContent="סגור"; alertDone("המנוחה נגמרה"); }
  if(left<-90) stopTimer();
}
function adjust(sec){ if(tPaused!=null){ tPaused=Math.max(0,tPaused+sec); } else { tEnd+=sec*1000; } tTotal=Math.max(15,tTotal+sec);
  if(tFired&&leftSec()>0){ tFired=false; $("timer").classList.remove("over"); $("t-phase").textContent=tLabel.phase; $("t-main").textContent=tLabel.main; } tick(); notifyTimer(false); nativeSync(); }
function togglePause(){ if(tPaused==null){ tPaused=Math.max(0,leftSec()); $("timer").classList.add("paused"); $("t-pause").textContent="▶"; clearTimerNote(); }
  else { tEnd=Date.now()+tPaused*1000; tPaused=null; $("timer").classList.remove("paused"); $("t-pause").textContent="⏸"; notifyTimer(false); } tick(); nativeSync(); }
function mainAction(){
  if(!cyc) return stopTimer();
  if(cyc.phase!=="work") return nextPhase();
  const st=draft.ex[cyc.slot], s=st&&st.sets[cyc.set];
  if(s&&s.done) return nextPhase();
  const b=document.querySelector(`.ok[data-done="${cyc.slot}"][data-i="${cyc.set}"]`);
  if(b) b.click(); else nextPhase();   // ✓ handler moves the cycle to rest when the set is valid
}
$("t-minus").onclick=()=>adjust(-15);
$("t-plus").onclick=()=>adjust(15);
$("t-pause").onclick=togglePause;
$("t-main").onclick=mainAction;
$("t-stop").onclick=stopTimer;
$("t-info").onclick=scrollToActive;
function markActive(){ document.querySelectorAll(".set.active").forEach(e=>e.classList.remove("active"));
  if(cyc){ const i=cyc.phase==="rest"?cyc.set+1:cyc.set; const b=document.querySelector(`.ok[data-done="${cyc.slot}"][data-i="${i}"]`); if(b) b.closest(".set").classList.add("active"); } }
function scrollToActive(){ markActive(); const r=document.querySelector(".set.active"); if(r&&view==="workout") r.scrollIntoView({block:"center",behavior:"smooth"}); }
/* Android app: the native side keeps the countdown in the notification shade and rings on time */
const NT=(()=>{ try{ const C=window.Capacitor; return C&&C.isNativePlatform&&C.isNativePlatform()&&C.Plugins&&C.Plugins.GymTimer||null; }catch(e){ return null; } })();
function buildPlan(){
  if(!tInt||tPaused!=null||tFired&&!cyc) return [];
  const out=[], mode=$("timer").dataset.mode;
  let c=cyc?{...cyc}:null, end=tEnd, m=mode, lab=tLabel;
  const mainOf=(m,c)=>c?(m==="work"?"סיימתי סט":"התחל סט"):"";
  for(let k=0;k<40;k++){
    let next=null, alert="המנוחה נגמרה";
    if(c){
      if(m==="work"){ if(c.set+1>=c.n){ next={m:"rest",c:null,sec:c.rest,lab:{phase:"מנוחה",info:`${exName(c.slot)} · לתרגיל הבא`}}; }
                      else { const n2={...c,phase:"rest"}; next={m:"rest",c:n2,sec:c.rest,lab:timerText("rest",n2)}; }
                      alert="מנוחה"; }
      else { const n2={...c,set:c.set+1,phase:"work"}; next={m:"work",c:n2,sec:workSec(),lab:timerText("work",n2)}; alert=`סט ${c.set+2} – לעבודה`; }
    }
    out.push({endAt:Math.round(end),mode:m,title:lab.phase,body:lab.info||"",main:mainOf(m,c),alert});
    if(!next) break;
    end+=next.sec*1000; m=next.m; c=next.c; lab=next.lab;
  }
  return out;
}
function nativeSync(){ if(!NT) return; try{ const p=buildPlan(); (p.length?NT.schedule({phases:p}):NT.cancel()).catch(()=>{}); }catch(e){} }
if(NT){ try{ NT.addListener("action",d=>{ const a=d&&d.action; if(a==="stop") stopTimer(); else if(!tInt) return; else if(a==="main") mainAction(); else if(a==="plus") adjust(15); }); }catch(e){} }
/* notification-shade card: end time + actions (a web app can't show a live countdown there) */
const clock=ms=>new Date(ms).toLocaleTimeString("he-IL",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
function notifyTimer(loud){
  if(NT) return;
  if(!("Notification" in window)||Notification.permission!=="granted"||!navigator.serviceWorker||tPaused!=null) return;
  const mode=$("timer").dataset.mode, main=cyc?(cyc.phase==="work"?"סיימתי סט":"התחל סט"):"דלג";
  navigator.serviceWorker.ready.then(r=>r.showNotification(`${tLabel.phase} · עד ${clock(tEnd)}`,{
    body:tLabel.info||"", tag:"timer", renotify:!!loud, silent:!loud, requireInteraction:true, timestamp:tEnd,
    vibrate:loud?[300,150,300]:undefined, icon:"icons/icon-192.png", badge:"icons/icon-192.png",
    actions:[{action:"main",title:main},{action:"plus",title:"+15 שנ׳"}], data:{mode}})).catch(()=>{});
}
function clearTimerNote(){ if(navigator.serviceWorker) navigator.serviceWorker.ready.then(r=>r.getNotifications({tag:"timer"})).then(ns=>ns&&ns.forEach(n=>n.close())).catch(()=>{}); }
if(navigator.serviceWorker) navigator.serviceWorker.addEventListener("message",e=>{ const d=e.data||{}; if(d.type!=="timer"||!tInt) return;
  if(d.action==="main") mainAction(); else if(d.action==="plus") adjust(15); });
let actx=null;
function unlockAudio(){ try{ if(!actx){const C=window.AudioContext||window.webkitAudioContext; if(C) actx=new C();} if(actx&&actx.state==="suspended") actx.resume(); }catch(e){} }
function beep(){ try{ if(!actx) return; [0,0.25,0.5].forEach(d=>{const o=actx.createOscillator(),g=actx.createGain();o.frequency.value=880;o.connect(g);g.connect(actx.destination);const t=actx.currentTime+d;g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.4,t+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t+0.18);o.start(t);o.stop(t+0.2)}); }catch(e){} }
function alertDone(msg){
  if(NT) return;   // the Android side rings
  try{ navigator.vibrate && navigator.vibrate([300,150,300,150,300]); }catch(e){}
  beep();
  if(document.hidden && "Notification" in window && Notification.permission==="granted" && navigator.serviceWorker){
    navigator.serviceWorker.ready.then(r=>r.showNotification(msg,{body:"",tag:"timer",renotify:true,vibrate:[300,150,300],icon:"icons/icon-192.png",actions:[{action:"plus",title:"+15 שנ׳"}]})).catch(()=>{});
  }
}
function tickBeep(){ try{ if(!actx||document.hidden) return; const o=actx.createOscillator(),g=actx.createGain(); o.frequency.value=660; o.connect(g); g.connect(actx.destination); const t=actx.currentTime; g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.25,t+0.01); g.gain.exponentialRampToValueAtTime(0.0001,t+0.09); o.start(t); o.stop(t+0.1); }catch(e){} }
let asked=false;
function askNotify(){ if(asked) return; asked=true; try{ if("Notification" in window && Notification.permission==="default") Notification.requestPermission(); }catch(e){} }
let wake=null;
async function keepAwake(){ try{ if("wakeLock" in navigator && !wake){ wake=await navigator.wakeLock.request("screen"); wake.addEventListener("release",()=>{wake=null}); } }catch(e){} }
function releaseWake(){ try{ wake&&wake.release(); }catch(e){} wake=null; }
document.addEventListener("visibilitychange",()=>{ if(!document.hidden){ if(hasProgress()) keepAwake(); if(tInt) tick(); } });

/* ---------------- history ---------------- */
let histEx="";
function renderHistory(){
  const list=live();
  let h=`<div class="section-title"><h2>אימונים</h2><span>${list.length} אימונים</span></div>`;
  if(!list.length) h+=`<div class="empty">עוד אין אימונים שמורים. אחרי שתסיים אימון ותלחץ „שמור”, הוא יופיע כאן. אם הגדרת סנכרון, ההיסטוריה מהגיליון תיטען אוטומטית.</div>`;
  else h+=`<div class="stack">${list.slice(0,60).map(s=>`<details class="card sess"><summary><span class="d">${fmtDate(s.date)}</span><span class="w">${esc(W(s.workout).name)}${s.variant==="home"?` <span class="badge">בית</span>`:""}</span><span class="p">${(s.entries||[]).length===1?"תרגיל אחד":(s.entries||[]).length+" תרגילים"}${typeof s.bodyWeight==="number"?" · "+fmtW(s.bodyWeight)+" ק״ג":""}</span></summary>
    <div class="body">${(s.entries||[]).map(e=>`<div class="line"><span>${esc((EX[e.id]||{n:e.name||e.id}).n)}</span><span class="log">${esc(setsLog(e.sets,e.id))}</span></div>`).join("")}
    <div class="actions" data-id="${esc(s.id)}"><button type="button" class="link" data-edit="${esc(s.id)}">ערוך</button><button type="button" class="link danger" data-del="${esc(s.id)}">מחק</button></div></div></details>`).join("")}</div>`;
  // per-exercise progress
  const ids=[...new Set(list.flatMap(s=>(s.entries||[]).map(e=>e.id)))].filter(id=>EX[id]);
  if(ids.length){
    if(!ids.includes(histEx)) histEx=ids[0];
    h+=`<div class="section-title"><h2>התקדמות לפי תרגיל</h2></div><select id="h-ex" aria-label="תרגיל">${ids.map(id=>`<option value="${id}"${id===histEx?" selected":""}>${esc(EX[id].n)}</option>`).join("")}</select><div id="h-chart" style="margin-top:10px"></div>`;
  }
  $("view-history").innerHTML=h;
  if(ids.length) drawExercise();
}
function drawExercise(){
  const pts=live().slice().reverse().map(s=>{const e=(s.entries||[]).find(x=>x.id===histEx);return e?{date:s.date,e}:null}).filter(Boolean);
  const wtd=weighted(histEx);
  const val=p=>wtd?Math.max(...p.e.sets.map(s=>s.w||0)):Math.max(...p.e.sets.map(s=>s.r||0));
  const vs=pts.map(val), lo=Math.min(...vs), hi=Math.max(...vs);
  const svg=lineChart(pts.map((p,i)=>({x:i,y:vs[i],lbl:fmtDate(p.date)})), lo===hi?lo-1:lo, lo===hi?hi+1:hi, wtd?unitLabel(histEx):"חזרות");
  $("h-chart").innerHTML=`<div class="card">${svg}<div class="stack" style="margin-top:8px;gap:4px">${pts.slice().reverse().slice(0,12).map(p=>`<div class="line"><span class="num">${fmtDate(p.date)}</span><span class="log">${esc(setsLog(p.e.sets,histEx))}</span></div>`).join("")}</div></div>`;
}
$("view-history").addEventListener("change",e=>{ if(e.target.id==="h-ex"){ histEx=e.target.value; drawExercise(); } });
$("view-history").addEventListener("click",e=>{
  const ed=e.target.closest("[data-edit]"), del=e.target.closest("[data-del]");
  if(ed){ const s=sessions[ed.dataset.edit]; if(!s) return; const w=W(s.workout), ex={};
    w.slots.forEach(sl=>{ const en=(s.entries||[]).find(x=>x.slot===sl.slot)||(s.entries||[]).find(x=>x.id===sl.main||x.id===sl.home||sl.alts.includes(x.id));
      ex[sl.slot]= en?{id:en.id,sets:en.sets.map(z=>({w:z.w,r:z.r,done:true}))}:{id:choiceFor(w.id,sl,s.variant||"gym"),sets:Array.from({length:sl.sets},()=>({w:null,r:null,done:false}))}; });
    draft={workout:w.id,variant:s.variant||"gym",date:s.date,editingId:s.id,ex,bw:s.bodyWeight??null,startedAt:Date.now()}; saveDraft(); show("workout"); }
  if(del){ confirmSheet("למחוק את האימון הזה?",()=>{ const s=sessions[del.dataset.del]; s.deleted=true; s.updatedAt=Date.now(); dirty.add(s.id); persist(); toast("האימון נמחק"); render(); sync(); }); }
});

/* ---------------- weight ---------------- */
function renderWeight(){
  const pts=live().filter(s=>typeof s.bodyWeight==="number").reverse();
  let h=`<p class="sub">היעד לבניית מסה: כחצי ק״ג בחודש. השקילה נרשמת במסך סיום האימון.</p>`;
  if(!pts.length){ $("view-weight").innerHTML=h+`<div class="empty">עוד אין שקילות.</div>`; return; }
  const first=pts[0], last=pts[pts.length-1], days=(Date.parse(last.date)-Date.parse(first.date))/864e5;
  const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
  let st;
  if(days<21||pts.length<4) st={k:"first",t:`צריך לפחות 3 שבועות של שקילות כדי לראות מגמה (${Math.max(0,Math.round(days))} ימים עד עכשיו)`};
  else { const a1=avg(pts.slice(0,3).map(p=>p.bodyWeight)),a2=avg(pts.slice(-3).map(p=>p.bodyWeight)),rate=(a2-a1)/days*30,r=(rate>=0?"+":"")+rate.toFixed(1);
    st=rate<0.25?{k:"warn",t:`${r} ק״ג בחודש: איטי מהיעד. הוסף כ־150 קלוריות ביום`}:rate>1?{k:"warn",t:`${r} ק״ג בחודש: מהר מדי. הורד כ־150 קלוריות ביום`}:{k:"up",t:`${r} ק״ג בחודש: בקצב היעד`}; }
  const ys=pts.map(p=>p.bodyWeight);
  h+=`<div class="card stack"><div class="prev"><span>אחרון: <b class="num" style="color:var(--ink)">${fmtW(last.bodyWeight)} ק״ג</b> · ${fmtDate(last.date)}</span><span class="pill ${st.k}">${esc(st.t)}</span></div>
    ${lineChart(pts.map((p,i)=>({x:Date.parse(p.date),y:p.bodyWeight,lbl:fmtDate(p.date)})),Math.floor(Math.min(...ys)-0.5),Math.ceil(Math.max(...ys)+0.5),"ק״ג")}</div>
    <div class="stack" style="margin-top:12px">${pts.slice().reverse().map(p=>`<div class="line card"><span class="num">${fmtDate(p.date)}</span><span class="num">${fmtW(p.bodyWeight)} ק״ג</span></div>`).join("")}</div>`;
  $("view-weight").innerHTML=h;
}
function lineChart(pts,lo,hi,unit){
  const Wd=600,H=170,L=40,R=14,T=14,B=26;
  const xs=pts.map(p=>p.x), x0=Math.min(...xs), x1=Math.max(...xs);
  const X=x=>pts.length===1?(L+Wd-R)/2:L+(x-x0)/((x1-x0)||1)*(Wd-L-R);
  const Y=y=>T+(hi-y)/((hi-lo)||1)*(H-T-B);
  const d=pts.map((p,i)=>`${i?"L":"M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
  return `<svg class="chart" viewBox="0 0 ${Wd} ${H}" role="img" aria-label="גרף">
   <line x1="${L}" x2="${Wd-R}" y1="${Y(hi)}" y2="${Y(hi)}" stroke="var(--line)"/><line x1="${L}" x2="${Wd-R}" y1="${Y(lo)}" y2="${Y(lo)}" stroke="var(--line)"/>
   <text x="${L-6}" y="${Y(hi)+4}" text-anchor="end" font-size="12" fill="var(--muted)">${fmtW(hi)}</text>
   <text x="${L-6}" y="${Y(lo)+4}" text-anchor="end" font-size="12" fill="var(--muted)">${fmtW(lo)}</text>
   ${pts.length>1?`<path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>`:""}
   ${pts.map((p,i)=>`<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${i===pts.length-1?5:3.5}" fill="var(--accent)"/>`).join("")}
   <text x="${L}" y="${H-6}" font-size="12" fill="var(--muted)">${esc(pts[0].lbl)}</text>
   ${pts.length>1?`<text x="${Wd-R}" y="${H-6}" text-anchor="end" font-size="12" fill="var(--muted)">${esc(pts[pts.length-1].lbl)}</text>`:""}
   <text x="${Wd-R}" y="${T+2}" text-anchor="end" font-size="11" fill="var(--muted)">${esc(unit)}</text></svg>`;
}

/* ---------------- settings + sync ---------------- */
function renderSettings(){
  $("view-settings").innerHTML=`<div class="stack">
   <div class="card stack"><h3>סנכרון לגיליון Google</h3>
    <label class="field">קישור הסנכרון (Web App URL)<input type="url" id="s-url" value="${esc(settings.syncUrl)}" placeholder="https://script.google.com/macros/s/.../exec" dir="ltr"></label>
    <label class="field">קוד גישה<input type="text" id="s-token" value="${esc(settings.token)}" dir="ltr" autocomplete="off"></label>
    <div class="btnrow"><button type="button" class="primary" id="s-save">שמור וסנכרן</button></div>
    <p class="note" id="s-status">${settings.lastSync?`סנכרון אחרון: ${new Date(settings.lastSync).toLocaleString("he-IL")}`:"עוד לא סונכרן"}${dirty.size?` · ${dirty.size} ממתינים לסנכרון`:""}</p></div>
   <div class="card stack"><h3>טיימר</h3><label class="field">זמן עבודה לסט (שניות)<input type="text" inputmode="numeric" id="s-work" value="${workSec()}" dir="ltr"></label><p class="note">"▶ התחל" ליד תרגיל מריץ עבודה, מנוחה, עבודה עד סוף הסטים. הכפתור הלבן בפס: בזמן עבודה מסמן את הסט ועובר למנוחה, בזמן מנוחה מתחיל את הסט הבא. כשההתראות מאושרות, הטיימר מופיע גם בשורת ההתראות עם שעת הסיום.</p></div>
   <div class="card stack"><h3>התראות</h3><p class="note">רטט וצליל כשהמנוחה נגמרת. התראה מופיעה גם אם יצאת מהאפליקציה לרגע.</p>
    <button type="button" class="secondary" id="s-notify">אפשר התראות</button></div>
   <div class="card stack"><h3>גיבוי</h3>
    <div class="btnrow"><button type="button" class="secondary" id="s-export">ייצוא לקובץ</button><label class="secondary" style="text-align:center;cursor:pointer">ייבוא מקובץ<input type="file" id="s-import" accept="application/json" hidden></label></div></div>
   <p class="note">גרסה ${VERSION}</p></div>`;
}
$("view-settings").addEventListener("click",e=>{
  if(e.target.id==="s-save"){ let u=$("s-url").value.trim(), t=$("s-token").value.trim(); const k=u.indexOf("#setup="); if(k>=0){ const [a,b]=decodeURIComponent(u.slice(k+7)).split("|"); u=a||""; t=b||t; } settings.syncUrl=u; settings.token=t; persist(); sync(true); }
  if(e.target.id==="s-notify"){ try{ Notification.requestPermission().then(p=>toast(p==="granted"?"התראות הופעלו":"ההתראות לא אושרו")); }catch(err){ toast("הדפדפן לא תומך בהתראות"); } }
  if(e.target.id==="s-export"){ const blob=new Blob([JSON.stringify({version:VERSION,exported:new Date().toISOString(),sessions:Object.values(sessions)},null,1)],{type:"application/json"}); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`gym-log-${todayISO()}.json`; document.body.appendChild(a); a.click(); a.remove(); }
});
$("view-settings").addEventListener("change",e=>{
  if(e.target.id!=="s-import"||!e.target.files[0]) return;
  e.target.files[0].text().then(t=>{ const data=JSON.parse(t); let n=0; (data.sessions||[]).forEach(s=>{ if(s&&s.id&&(!sessions[s.id]||(s.updatedAt||0)>(sessions[s.id].updatedAt||0))){ sessions[s.id]=s; dirty.add(s.id); n++; } }); persist(); toast(`יובאו ${n} אימונים`); sync(); }).catch(()=>toast("הקובץ לא תקין"));
});
let syncing=false;
async function sync(verbose){
  if(!settings.syncUrl){ renderSyncPill(); return; }
  if(syncing) return; syncing=true; renderSyncPill("…");
  const push=[...dirty].map(id=>sessions[id]).filter(Boolean);
  try{
    const res=await fetch(settings.syncUrl,{method:"POST",body:JSON.stringify({token:settings.token,action:"sync",sessions:push})});
    const data=await res.json();
    if(!data.ok) throw new Error(data.error||"error");
    push.forEach(s=>{ if(sessions[s.id]&&sessions[s.id].updatedAt===s.updatedAt) dirty.delete(s.id); });
    (data.sessions||[]).forEach(r=>{ if(!r||!r.id) return; const l=sessions[r.id]; if(!l||(r.updatedAt||0)>(l.updatedAt||0)) sessions[r.id]=r; });
    if(Array.isArray(data.notes)) notes=data.notes;
    if(draft && !hasProgress() && !draft.editingId && !draft.manual){ draft=newDraft(nextWorkoutId(),settings.variant); saveDraft(); }
    settings.lastSync=Date.now(); persist();
    if(verbose) toast("סונכרן");
  }catch(err){ if(verbose) toast(err.message==="token"?"קוד הגישה שגוי":"הסנכרון נכשל. הנתונים שמורים בטלפון"); }
  syncing=false;
  if(!(view==="workout"&&hasProgress())) render(); else renderSyncPill();
}
function renderSyncPill(state){
  const p=$("sync-pill");
  if(!settings.syncUrl){ p.hidden=true; return; }
  p.hidden=false;
  if(state){ p.className="sync"; p.textContent="מסנכרן…"; return; }
  if(dirty.size){ p.className="sync wait"; p.textContent=`${dirty.size} ממתינים לסנכרון`; }
  else { p.className="sync ok"; p.textContent="מסונכרן"; }
}
window.addEventListener("online",()=>sync());

/* ---------------- boot ---------------- */
document.querySelector(".nav").addEventListener("click",e=>{ const b=e.target.closest("button[data-view]"); if(b) show(b.dataset.view); });
if(location.hash.startsWith("#setup=")){ try{ const [u,t]=decodeURIComponent(location.hash.slice(7)).split("|"); settings.syncUrl=u||""; settings.token=t||""; persist(); history.replaceState(null,"",location.pathname); toast("הסנכרון הוגדר"); }catch(e){} }
show("workout");
sync();
if("serviceWorker" in navigator){
  const hadCtl=!!navigator.serviceWorker.controller; let reloaded=false;
  navigator.serviceWorker.addEventListener("controllerchange",()=>{ if(hadCtl&&!reloaded&&!hasProgress()){ reloaded=true; location.reload(); } });
  navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r=>{ r.update(); document.addEventListener("visibilitychange",()=>{ if(!document.hidden) r.update(); }); }).catch(()=>{});
}
})();

document.addEventListener("change",e=>{ if(e.target.id==="s-work"){ const v=Math.round(+e.target.value); if(v>=5&&v<=300){ settings.work=v; persist(); toast("נשמר"); } else e.target.value=workSec(); } });
