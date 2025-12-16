/* app.js — DeporCheck */

const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => [...el.querySelectorAll(s)];
const store = {
  get key(){ return "deporcheck_v1"; },
  load(){
    try{ return JSON.parse(localStorage.getItem(this.key)) ?? {env:{sex:"m",weight:70,temp:20}, sessions:[]}; }
    catch{ return {env:{sex:"m",weight:70,temp:20}, sessions:[]}; }
  },
  save(data){ localStorage.setItem(this.key, JSON.stringify(data)); }
};

let data = store.load();

/* ---------- UI Básica: Tabs ---------- */
$$(".tab").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    $$(".tab").forEach(b=>b.classList.remove("active"));
    $$(".tab-panel").forEach(p=>p.classList.remove("active"));
    btn.classList.add("active");
    $("#"+btn.dataset.tab).classList.add("active");
    redrawAll();
  });
});

/* ---------- Perfil/Entorno ---------- */
const envTemp = $("#envTemp");
const userSex = $("#userSex");
const userWeight = $("#userWeight");
const saveEnv = $("#saveEnv");

function loadEnv(){
  envTemp.value = Number(data.env?.temp ?? 20);
  userSex.value = (data.env?.sex ?? "m");
  userWeight.value = Number(data.env?.weight ?? 70);
}
saveEnv.addEventListener("click", ()=>{
  data.env = { temp: Number(envTemp.value||20), sex: userSex.value, weight: Number(userWeight.value||70) };
  store.save(data);
  redrawAll();
});

/* ---------- Utilidades de Cálculo ---------- */
// Ritmo (min/km) y Velocidad (km/h)
const paceMinPerKm = (min, km) => (km>0? (min/km): 0);
const speedKmh = (min, km) => (min>0? (km/(min/60)):0);

// Calorías estimadas (aprox): usar METs por deporte * peso * horas
// METs base: correr 9.8, bici 7.5, natación 8.0 (se ajusta por intensidad RPE)
const kcalEst = (metBase, rpe, weightKg, minutes) => {
  const intensity = 0.6 + (rpe-1)*0.07; // escala suave 0.6-1.23
  const mets = metBase*intensity;
  return mets * weightKg * (minutes/60);
};

// TRIMP (Bannister simplificado): dur(min) * zona HR factor (o RPE si no hay HR)
function trimp({minutes, hrAvg=0, sex="m", rpe=5}){
  // Si hay FC usar fracción de HRR aproximada (sin HRmax/HRrest -> proxy por HR/190)
  const hrFrac = hrAvg>0 ? Math.min(hrAvg/190, 0.99) : (0.5 + (rpe-5)*0.07); // fallback
  const y = sex==="m" ? 1.92 : 1.67;
  return Math.round(minutes * hrFrac * Math.exp(y*hrFrac));
}

// VO2max estimado desde correr: fórmula simple por ritmo (min/km) — aproximación
function vo2FromRun(min, km){
  if(km <= 0 || min <= 0) return 0;
  const pace = paceMinPerKm(min, km); // min/km
  // Daniels-like rough estimate (muy aproximada)
  const velocity_mps = (1000/ (pace*60));
  const vo2 = 3.5 + 12*velocity_mps; // mL/kg/min
  return Math.round(vo2);
}

// ACWR: agudo (7d) / crónico (28d)
function acwr(sessions, refDate=new Date()){
  const d = (dt)=> Math.floor((refDate - new Date(dt))/(1000*3600*24));
  const last7 = sessions.filter(s=> d(s.date) >=0 && d(s.date) < 7);
  const last28 = sessions.filter(s=> d(s.date) >=0 && d(s.date) < 28);
  const acute = last7.reduce((a,s)=>a+(s.trimp||0),0)/7;
  const chronic = last28.reduce((a,s)=>a+(s.trimp||0),0)/28 || 1;
  return Number((acute/chronic).toFixed(2));
}
function acwrBadge(v){
  if(v<0.8) return {cls:"warn", txt:`${v} — Riesgo de desentrenamiento`};
  if(v<=1.3) return {cls:"ok", txt:`${v} — Zona segura`};
  if(v<=1.5) return {cls:"warn", txt:`${v} — Cuidado con picos`};
  return {cls:"danger", txt:`${v} — Riesgo alto`};
}

// Hidratación y energía (guías generales basadas en consenso práctico)
// H2O: 400–800 ml/h según calor/intensidad; Carb: 30–60 g/h (>90 min: hasta 90 g/h)
function hydrationFuel(minutes, tempC){
  const hours = minutes/60;
  const hotFactor = Math.min(Math.max((tempC-10)/20, 0), 1); // 0→10°C, 1→30°C+
  const h2oPerH = 0.4 + 0.4*hotFactor; // L/h
  const carbPerH = (hours>=1.5) ? 60 : (hours>=1 ? 45 : 30);
  return {
    waterL: Number((h2oPerH*hours).toFixed(2)),
    carbsG: Math.round(carbPerH*hours),
    h2oPerH_L: h2oPerH,
    carbsPerH_g: carbPerH
  };
}

// Render helpers
function fmtMin(min){ const h = Math.floor(min/60), m = Math.round(min%60); return h? `${h}h ${m}m` : `${m}m`; }
function fmtPace(p){ if(!p) return "—"; const m = Math.floor(p), s = Math.round((p-m)*60); return `${m}:${String(s).padStart(2,"0")} /km`; }

/* ---------- Añadir Sesiones ---------- */
function addSession(sess){
  data.sessions.push(sess);
  data.sessions.sort((a,b)=> new Date(a.date) - new Date(b.date));
  store.save(data);
  redrawAll();
}

// Formularios
$("#runForm").addEventListener("submit", e=>{
  e.preventDefault();
  const minutes = Number($("#runMin").value);
  const km = Number($("#runKm").value);
  const hr = Number($("#runHr").value || 0);
  const rpe = Number($("#runRpe").value);
  const sex = data.env.sex;
  const tr = trimp({minutes, hrAvg:hr, sex, rpe});
  const vo2 = vo2FromRun(minutes, km);
  const kcal = Math.round(kcalEst(9.8, rpe, data.env.weight, minutes));
  addSession({
    id: crypto.randomUUID(), sport:"run", date: $("#runDate").value,
    minutes, distance: km, hr, rpe,
    surface: $("#runSurface").value, notes: $("#runNotes").value,
    pace: paceMinPerKm(minutes, km), speed: speedKmh(minutes, km),
    trimp: tr, vo2, kcal
  });
  e.target.reset();
});

$("#bikeForm").addEventListener("submit", e=>{
  e.preventDefault();
  const minutes = Number($("#bikeMin").value);
  const km = Number($("#bikeKm").value);
  const hr = Number($("#bikeHr").value || 0);
  const rpe = Number($("#bikeRpe").value);
  const tr = trimp({minutes, hrAvg:hr, sex:data.env.sex, rpe});
  const kcal = Math.round(kcalEst(7.5, rpe, data.env.weight, minutes));
  addSession({
    id: crypto.randomUUID(), sport:"bike", date: $("#bikeDate").value,
    minutes, distance: km, hr, rpe,
    surface: $("#bikeSurface").value, notes: $("#bikeNotes").value,
    speed: speedKmh(minutes, km), trimp: tr, kcal
  });
  e.target.reset();
});

$("#swimForm").addEventListener("submit", e=>{
  e.preventDefault();
  const minutes = Number($("#swimMin").value);
  const m = Number($("#swimM").value);
  const rpe = Number($("#swimRpe").value);
  const tr = trimp({minutes, sex:data.env.sex, rpe});
  const kcal = Math.round(kcalEst(8.0, rpe, data.env.weight, minutes));
  addSession({
    id: crypto.randomUUID(), sport:"swim", date: $("#swimDate").value,
    minutes, distance_m: m, rpe, style: $("#swimStyle").value,
    notes: $("#swimNotes").value, trimp: tr, pace100: m>0? (minutes*60)/(m/100) : 0, kcal
  });
  e.target.reset();
});

/* ---------- Listados y borrado ---------- */
function renderList(containerId, sport){
  const cont = $(containerId);
  const ses = data.sessions.filter(s=> s.sport===sport);
  cont.innerHTML = "";
  if(!ses.length){ cont.innerHTML = `<p class="muted">Sin sesiones aún.</p>`; return; }
  ses.forEach(s=>{
    const div = document.createElement("div");
    div.className = "item";
    const left = document.createElement("div");
    const right = document.createElement("div");
    right.className="actions";
    const dt = new Date(s.date);
    let line = `<strong>${dt.toLocaleDateString()}</strong> — `;
    if(sport==="run"){
      line += `${s.distance} km · ${fmtMin(s.minutes)} · ${fmtPace(s.pace)} · TRIMP ${s.trimp}`;
    } else if(sport==="bike"){
      line += `${s.distance} km · ${fmtMin(s.minutes)} · ${s.speed?s.speed.toFixed(1):0} km/h · TRIMP ${s.trimp}`;
    } else {
      line += `${s.distance_m} m · ${fmtMin(s.minutes)} · ${s.pace100? Math.round(s.pace100):0} s/100m · TRIMP ${s.trimp}`;
    }
    left.innerHTML = `<div>${line}</div><small>${s.notes||""}</small>`;
    const del = document.createElement("button");
    del.className="btn";
    del.textContent="Eliminar";
    del.addEventListener("click", ()=>{
      data.sessions = data.sessions.filter(x=> x.id!==s.id);
      store.save(data);
      redrawAll();
    });
    right.append(del);
    div.append(left,right);
    cont.append(div);
  });
}

/* ---------- Tarjetas de métricas por deporte ---------- */
function cardHTML(title, value, badge){
  return `<div class="card">
    <h3>${title}</h3>
    <div class="metric">${value}</div>
    ${badge? `<span class="badge ${badge.cls}">${badge.txt}</span>`:""}
  </div>`;
}

function renderSportInsights(sport, cardsId){
  const ses = data.sessions.filter(s=> s.sport===sport);
  const c = $(cardsId);
  if(!ses.length){ c.innerHTML = ""; return; }
  const last = ses[ses.length-1];
  const last7 = ses.filter(s=> (new Date(last.date)-new Date(s.date))/(1000*3600*24) < 7);
  const tr7 = last7.reduce((a,s)=>a+s.trimp,0);
  const avgPace = sport==="run" ? fmtPace(avg(ses.map(s=>s.pace).filter(Boolean))) : "—";
  const avgSpd = sport==="bike" ? (avg(ses.map(s=>s.speed).filter(Boolean))||0).toFixed(1)+" km/h" : (sport==="swim"? (avg(ses.map(s=>s.pace100).filter(Boolean))||0).toFixed(0)+" s/100m":"—");
  const totalKcal = ses.reduce((a,s)=>a+(s.kcal||0),0);
  c.innerHTML = [
    cardHTML("Última carga (TRIMP)", tr7, badgeByValue(tr7, [120, 300])),
    cardHTML("Promedio de ritmo/vel", sport==="run"? avgPace : avgSpd),
    cardHTML("Sesiones totales", ses.length),
    cardHTML("Calorías totales", Math.round(totalKcal)+" kcal")
  ].join("");
}

function avg(arr){ if(!arr.length) return 0; return arr.reduce((a,b)=>a+b,0)/arr.length; }
function badgeByValue(v, [mid, high]){
  if(v<mid) return {cls:"warn", txt:"Bajo"};
  if(v<high) return {cls:"ok", txt:"Adecuado"};
  return {cls:"danger", txt:"Alto"};
}

/* ---------- Canvas Charts (simple) ---------- */
function drawSeries(canvasId, series, opts={}){
  const cnv = $(canvasId); if(!cnv) return;
  const ctx = cnv.getContext("2d");
  const W = cnv.width, H = cnv.height;
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle="#0b1220"; ctx.fillRect(0,0,W,H);

  // ejes
  ctx.strokeStyle="#1f2937"; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(40,10); ctx.lineTo(40,H-30); ctx.lineTo(W-10,H-30); ctx.stroke();

  if(!series.length){ return; }

  const maxY = Math.max(...series.map(p=>p.y)) || 1;
  const minY = Math.min(...series.map(p=>p.y)) || 0;
  const padY = (maxY-minY)*0.2;
  const Ymax = maxY+padY, Ymin = Math.max(0, minY-padY);

  const X0=40, Y0=H-30, X1=W-10, Y1=10;
  const n = series.length;
  const step = (X1-X0)/Math.max(1,n-1);

  // grid y labels
  ctx.fillStyle="#9aa4b2"; ctx.font="12px system-ui";
  const ticks = 4;
  for(let i=0;i<=ticks;i++){
    const yv = Ymin + (Ymax-Ymin)*i/ticks;
    const y = Y0 - (yv - Ymin)/(Ymax-Ymin)*(Y0-Y1);
    ctx.strokeStyle="#162036"; ctx.beginPath(); ctx.moveTo(X0,y); ctx.lineTo(X1,y); ctx.stroke();
    ctx.fillText(Math.round(yv), 6, y+4);
  }

  // línea
  ctx.strokeStyle="#38bdf8"; ctx.lineWidth=2;
  ctx.beginPath();
  series.forEach((p,i)=>{
    const x = X0 + step*i;
    const y = Y0 - (p.y - Ymin)/(Ymax-Ymin)*(Y0-Y1);
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();

  // puntos
  ctx.fillStyle="#22c55e";
  series.forEach((p,i)=>{
    const x = X0 + step*i;
    const y = Y0 - (p.y - Ymin)/(Ymax-Ymin)*(Y0-Y1);
    ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill();
  });

  if(opts.label){
    ctx.fillStyle="#e5e7eb";
    ctx.fillText(opts.label, W-140, 20);
  }
}

/* ---------- Resumen y Planner ---------- */
function renderOverview(){
  const cont = $("#overviewCards");
  if(!data.sessions.length){ cont.innerHTML = `<p class="muted">Añade sesiones para ver el resumen.</p>`; $("#totalChart").getContext("2d").clearRect(0,0,900,280); return; }

  const bySport = (sp)=> data.sessions.filter(s=> s.sport===sp);
  const T = (arr)=> arr.reduce((a,s)=>a+(s.trimp||0),0);

  const trAll = T(data.sessions);
  const trRun = T(bySport("run"));
  const trBike = T(bySport("bike"));
  const trSwim = T(bySport("swim"));
  const ratio = acwr(data.sessions, new Date());

  const badge = acwrBadge(ratio);
  cont.innerHTML = [
    cardHTML("TRIMP total", trAll),
    cardHTML("Correr (TRIMP)", trRun),
    cardHTML("Bici (TRIMP)", trBike),
    cardHTML("Natación (TRIMP)", trSwim),
    cardHTML("ACWR (7/28 días)", ratio, badge),
    cardHTML("Sesiones", data.sessions.length),
    cardHTML("Minutos totales", data.sessions.reduce((a,s)=>a+s.minutes,0)),
    cardHTML("VO₂max (últ. carrera)", (bySport("run").slice(-1)[0]?.vo2)||"—")
  ].join("");

  // Chart total por día (TRIMP)
  const grouped = groupByDate(data.sessions);
  const days = Object.keys(grouped).sort();
  const series = days.map(d=> ({x:d, y:grouped[d].reduce((a,s)=>a+s.trimp,0)}));
  drawSeries("#totalChart", series, {label:"TRIMP/día"});

  // Consejos
  const tips = $("#quickTips");
  tips.innerHTML = genTips(ratio, trAll, data.sessions);
  // Hidratación/Fuel basado en última sesión larga
  const longest = [...data.sessions].sort((a,b)=> b.minutes - a.minutes)[0];
  const plan = hydrationFuel(longest.minutes, data.env.temp);
  $("#hydrationPlan").innerHTML = `
    <p><strong>Sesión larga reciente:</strong> ${fmtMin(longest.minutes)} — ${longest.sport}</p>
    <p>Agua total: <strong>${plan.waterL} L</strong> (${plan.h2oPerH_L.toFixed(2)} L/h)</p>
    <p>Carbohidratos: <strong>${plan.carbsG} g</strong> (${plan.carbsPerH_g} g/h)</p>
    <p class="muted">Ajusta según sudoración individual y tolerancia gastrointestinal.</p>
  `;
}

function groupByDate(sessions){
  return sessions.reduce((acc,s)=>{
    acc[s.date] ??= []; acc[s.date].push(s); return acc;
  },{});
}

function genTips(acwrVal, trAll, sessions){
  const tips = [];
  if(acwrVal>1.5) tips.push("Tu ACWR está alto: baja volumen 20–30% los próximos 3–4 días.");
  if(acwrVal<0.8) tips.push("ACWR bajo: añade 1 sesión moderada extra esta semana (Z2–Z3).");
  const last = sessions[sessions.length-1];
  if(last?.sport==="run" && last?.vo2){
    tips.push(`Con VO₂max≈${last.vo2}, prueba un test de 5 km controlado esta semana.`);
  }
  const longMin = Math.max(...sessions.map(s=>s.minutes));
  if(longMin>=90) tips.push("Incluye estrategia de carbohidratos 60–90 g/h en salidas >90′.");
  if(!tips.length) tips.push("Buen equilibrio de carga. Mantén progresiones del 5–10% semanal.");
  return tips.map(t=> `<li>${t}</li>`).join("");
}

/* ---------- Gráficos por deporte ---------- */
function renderSportCharts(){
  // RUN: TRIMP
  const r = data.sessions.filter(s=> s.sport==="run");
  drawSeries("#runChart", r.map(s=> ({x:s.date, y:s.trimp||0})), {label:"TRIMP Correr"});
  // BIKE
  const b = data.sessions.filter(s=> s.sport==="bike");
  drawSeries("#bikeChart", b.map(s=> ({x:s.date, y:s.trimp||0})), {label:"TRIMP Bici"});
  // SWIM
  const w = data.sessions.filter(s=> s.sport==="swim");
  drawSeries("#swimChart", w.map(s=> ({x:s.date, y:s.trimp||0})), {label:"TRIMP Natación"});
}

/* ---------- Planner semanal ---------- */
function makeDayLabel(offset){
  const d = new Date(); d.setDate(d.getDate()+offset);
  return d.toLocaleDateString(undefined,{weekday:"short", day:"2-digit"});
}
function planBlock(txt, vol){ return `<div><strong>${txt}</strong><br><span class="badge ${vol}">${vol.toUpperCase()}</span></div>`; }
function genWeekPlan(){
  const ratio = acwr(data.sessions, new Date());
  const vol = ratio>1.5 ? ["low","low","low","rest","low","low","rest"]
            : ratio<0.8 ? ["mod","mod","low","mod","mod","low","rest"]
                         : ["mod","high","low","mod","high","low","rest"];
  const sports = ["run","bike","swim"];
  const day = (i)=>{
    const sp = sports[i%3];
    let txt = "";
    if(sp==="run"){
      txt = vol[i]==="high" ? "Correr: Series 5×4′ Z4" : (vol[i]==="mod" ? "Correr: 40–60′ Z2" : (vol[i]==="low" ? "Correr: 30′ suave Z1–Z2" : "Descanso/Movilidad"));
    } else if(sp==="bike"){
      txt = vol[i]==="high" ? "Bici: 3×10′ Z4" : (vol[i]==="mod" ? "Bici: 90′ Z2" : (vol[i]==="low" ? "Bici: 45′ Z1–Z2" : "Descanso/Movilidad"));
    } else {
      txt = vol[i]==="high" ? "Swim: 10×100m fuerte" : (vol[i]==="mod" ? "Swim: 1500–2200m Z2" : (vol[i]==="low" ? "Swim: 1000m suave técnica" : "Descanso"));
    }
    return { label: makeDayLabel(i), html: vol[i]==="rest" ? planBlock("Descanso/Mov.", "warn") : planBlock(txt, vol[i]) };
  };
  return Array.from({length:7}, (_,i)=> day(i));
}
function renderPlan(){
  const p = $("#planWeek"); p.innerHTML = "";
  const week = genWeekPlan();
  week.forEach(d=>{
    const div = document.createElement("div");
    div.className="day";
    div.innerHTML = `<h4>${d.label}</h4>${d.html}`;
    p.append(div);
  });
}
$("#regenPlan").addEventListener("click", renderPlan);

/* ---------- Export/Import/Reset ---------- */
$("#exportData").addEventListener("click", ()=>{
  const blob = new Blob([JSON.stringify(data,null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href=url; a.download="deporcheck_data.json"; a.click();
  URL.revokeObjectURL(url);
});
$("#importDataBtn").addEventListener("click", ()=> $("#importData").click());
$("#importData").addEventListener("change", async (e)=>{
  const file = e.target.files[0]; if(!file) return;
  const text = await file.text();
  try{
    const parsed = JSON.parse(text);
    if(!parsed.sessions) throw new Error("Formato inválido");
    data = parsed; store.save(data); loadEnv(); redrawAll();
    alert("Datos importados correctamente.");
  }catch(err){ alert("No se pudo importar: "+err.message); }
});
$("#resetAll").addEventListener("click", ()=>{
  if(confirm("¿Borrar todos los datos?")){ data = {env:{sex:"m",weight:70,temp:20}, sessions:[]}; store.save(data); redrawAll(); }
});

/* ---------- Redibujar vistas ---------- */
function redrawAll(){
  // rellenar insights y listados
  renderSportInsights("run", "#runInsights");
  renderSportInsights("bike", "#bikeInsights");
  renderSportInsights("swim", "#swimInsights");

  renderList("#runList", "run");
  renderList("#bikeList", "bike");
  renderList("#swimList", "swim");

  renderSportCharts();
  renderOverview();
  renderPlan();
}

/* ---------- Init ---------- */
(function init(){
  loadEnv();
  // poner hoy en los date por comodidad
  const today = new Date().toISOString().slice(0,10);
  ["#runDate","#bikeDate","#swimDate"].forEach(s=> $(s).value = today);
  redrawAll();

/* Datos de prueba */
function rand(min,max){ return Math.random()*(max-min)+min; }
function randint(min,max){ return Math.floor(rand(min,max+1)); }
function pick(arr){ return arr[Math.floor(Math.random()*arr.length)]; }

function seedRandomData(days=28){
  const today = new Date();
  const sports = ["run","bike","swim"];
  const notesRun = ["Series","Z2 continuo","Cuestas","Progresivo","Tempo"];
  const notesBike = ["Rodillo","Z2","Z3","Cadencia alta","LC"];
  const notesSwim = ["Técnica","Series 100","Pull","Paddles","Aguas abiertas"];
  for(let d=days; d>=0; d--){
    const date = new Date(today); date.setDate(today.getDate()-d);
    const dateStr = date.toISOString().slice(0,10);
    const n = randint(0,2);
    for(let i=0;i<n;i++){
      const sp = pick(sports);
      if(sp==="run"){
        const minutes = randint(25,95);
        const km = Number((rand(4,16)).toFixed(1));
        const hr = randint(120,172);
        const rpe = randint(3,9);
        const tr = trimp({minutes, hrAvg:hr, sex:data.env.sex, rpe});
        const vo2 = vo2FromRun(minutes, km);
        const kcal = Math.round(kcalEst(9.8, rpe, data.env.weight, minutes));
        data.sessions.push({
          id: crypto.randomUUID(), sport:"run", date: dateStr,
          minutes, distance: km, hr, rpe,
          surface: pick(["Asfalto","Tierra","Mixto","Cinta"]), notes: pick(notesRun),
          pace: paceMinPerKm(minutes, km), speed: speedKmh(minutes, km),
          trimp: tr, vo2, kcal
        });
      } else if(sp==="bike"){
        const minutes = randint(30,150);
        const km = Number((rand(10,60)).toFixed(1));
        const hr = randint(110,168);
        const rpe = randint(3,9);
        const tr = trimp({minutes, hrAvg:hr, sex:data.env.sex, rpe});
        const kcal = Math.round(kcalEst(7.5, rpe, data.env.weight, minutes));
        data.sessions.push({
          id: crypto.randomUUID(), sport:"bike", date: dateStr,
          minutes, distance: km, hr, rpe,
          surface: pick(["Carretera","MTB","Rodillo","Gravel"]), notes: pick(notesBike),
          speed: speedKmh(minutes, km), trimp: tr, kcal
        });
      } else {
        const minutes = randint(20,80);
        const m = randint(600,2500);
        const rpe = randint(3,9);
        const tr = trimp({minutes, sex:data.env.sex, rpe});
        const kcal = Math.round(kcalEst(8.0, rpe, data.env.weight, minutes));
        data.sessions.push({
          id: crypto.randomUUID(), sport:"swim", date: dateStr,
          minutes, distance_m: m, rpe, style: pick(["Crol","Espalda","Braza","Mariposa"]),
          notes: pick(notesSwim), trimp: tr, pace100: m>0? (minutes*60)/(m/100) : 0, kcal
        });
      }
    }
  }
  data.sessions.sort((a,b)=> new Date(a.date) - new Date(b.date));
  store.save(data); redrawAll();
}

const seedBtn = document.querySelector("#seedDemo");
if(seedBtn){
  seedBtn.addEventListener("click", ()=>{
    if(confirm("¿Generar datos aleatorios para prueba? Se añadirán a tus sesiones actuales.")){
      seedRandomData(28);
    }
  });
}

})();
