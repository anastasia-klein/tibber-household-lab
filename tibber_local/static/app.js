/* Local dashboard: no external libraries, analytics, or credential persistence in JS. */
const $ = id => document.getElementById(id);
const fmt = (v, digits=2) => v == null ? '—' : new Intl.NumberFormat('en-GB', {maximumFractionDigits:digits, minimumFractionDigits:digits}).format(v);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
let initialized = false, busy = false, lastSignature = '', data, status, requestId = 0, shiftRequestId = 0, cutoffInitialized = false;
async function request(path, body) {
  const response = await fetch(path, body === undefined ? {} : {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Request failed');
  return value;
}
function error(e) { $('status').textContent=e.message; $('status').className='error'; }
async function action(path, body) { try { await request(path,body); await poll(); await load(); } catch(e) {error(e);} }
function plot(id, labels, series, {bars=false, digits=1}={}) {
  const width=700,height=260,p={l:64,r:16,t:12,b:40},w=width-p.l-p.r,h=height-p.t-p.b;
  const values=series.flatMap(s=>s.values).filter(v=>v!=null&&Number.isFinite(v));
  if (!values.length) {$(id).innerHTML='<p class="empty">No comparable data in this selection</p>';return;}
  let lo=Math.min(0,...values),hi=Math.max(0,...values); if(hi===lo)hi=lo+1;
  const extra=(hi-lo)*.12;hi+=extra;if(lo<0)lo-=extra;
  const x=i=>p.l+(i+.5)*w/labels.length,y=v=>p.t+(hi-v)/(hi-lo)*h;
  let svg=`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc($(id).parentElement.querySelector('h3').textContent)}">`;
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;svg+=`<line class="gridline" x1="${p.l}" y1="${y(v)}" x2="${width-p.r}" y2="${y(v)}"/><text x="${p.l-10}" y="${y(v)+4}" text-anchor="end">${fmt(v,digits)}</text>`;}
  series.forEach((s,j)=>{
    if(bars){s.values.forEach((v,i)=>{if(v==null)return;const bw=Math.min(22,w/labels.length/(series.length+1));const bx=x(i)+(j-series.length/2)*bw;svg+=`<rect x="${bx}" y="${Math.min(y(v),y(0))}" width="${bw*.88}" height="${Math.abs(y(v)-y(0))}" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)}: ${fmt(v)}</title></rect>`;});}
    else {let path='',open=false;s.values.forEach((v,i)=>{if(v==null){open=false;return;}path+=`${open?'L':'M'}${x(i)},${y(v)} `;open=true;});svg+=`<path class="series" stroke="${s.color}" d="${path}"/>`;s.values.forEach((v,i)=>{if(v!=null)svg+=`<circle cx="${x(i)}" cy="${y(v)}" r="${labels.length>50?2:3}" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)}: ${fmt(v,3)}</title></circle>`;});}
  });
  const step=Math.max(1,Math.ceil(labels.length/12));labels.forEach((label,i)=>{if(i%step===0)svg+=`<text x="${x(i)}" y="${height-12}" text-anchor="middle">${esc(label)}</text>`;});
  $(id).innerHTML=svg+'</svg>';
}
function priceLoadPlot(id, rows, allRows, currency) {
  const matched=allRows.filter(r=>r.matched_samples>0);
  if (!rows.some(r=>r.matched_samples>0)) {$(id).innerHTML='<p class="empty">No matched consumption and price hours in this selection</p>';return;}
  const width=760,height=310,p={l:66,r:66,t:35,b:46},w=width-p.l-p.r,h=height-p.t-p.b;
  const loadHi=Math.max(.01,...matched.map(r=>r.matched_mean_kwh))*1.15;
  const ps=matched.map(r=>r.matched_mean_price*100);
  let priceLo=Math.min(0,...ps),priceHi=Math.max(0,...ps);
  const pad=(priceHi-priceLo||1)*.12;priceHi+=pad;if(priceLo<0)priceLo-=pad;
  const x=hour=>p.l+(hour+.5)*w/24;
  const yl=v=>p.t+h-v/loadHi*h,yp=v=>p.t+(priceHi-v)/(priceHi-priceLo)*h;
  let svg=`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc($(id).parentElement.querySelector('h3').textContent)}"><text x="${p.l}" y="17" class="load-label">kWh / hour</text><text x="${width-p.r}" y="17" text-anchor="end" class="price-label">${esc(currency)} cents / kWh</text>`;
  for(let i=0;i<=4;i++){
    const y=p.t+h-i*h/4;
    svg+=`<line class="gridline" x1="${p.l}" x2="${width-p.r}" y1="${y}" y2="${y}"/><text x="${p.l-9}" y="${y+4}" text-anchor="end" class="load-label">${fmt(loadHi*i/4,2)}</text><text x="${width-p.r+9}" y="${y+4}" class="price-label">${fmt(priceLo+(priceHi-priceLo)*i/4,1)}</text>`;
  }
  const series=[{field:'matched_mean_kwh',scale:yl,mult:1,color:'#397de0',unit:'kWh',name:'Mean consumption'}, {field:'matched_mean_price',scale:yp,mult:100,color:'#dc8b27',unit:`${currency} cents/kWh`,name:'Mean quoted total price'}];
  series.forEach(s=>{
    let path='',open=false;
    rows.forEach(r=>{const value=r[s.field];if(value==null){open=false;return;}const cy=s.scale(value*s.mult);path+=`${open?'L':'M'}${x(r.hour)},${cy} `;open=true;});
    svg+=`<path class="series" stroke="${s.color}" d="${path}"/>`;
    rows.forEach(r=>{if(r[s.field]==null)return;const label=`${String(r.hour).padStart(2,'0')}:00 · ${s.name}: ${fmt(r[s.field]*s.mult,3)} ${s.unit} · ${r.matched_samples} matched hours`;svg+=`<circle tabindex="0" aria-label="${esc(label)}" cx="${x(r.hour)}" cy="${s.scale(r[s.field]*s.mult)}" r="3.2" fill="${s.color}"><title>${esc(label)}</title></circle>`;});
  });
  for(let hour=0;hour<24;hour+=2)svg+=`<text x="${x(hour)}" y="${height-25}" text-anchor="middle">${String(hour).padStart(2,'0')}</text>`;
  svg+=`<text x="${width/2}" y="${height-5}" text-anchor="middle">Local clock hour · ${esc(data.timezone)}</text></svg>`;
  $(id).innerHTML=svg;
}
function table(id, headers, rows) {$(id).innerHTML=`<thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;}
function render() {
  const d=data,s=d.summary,c=d.currency;
  const cards=[['Consumption',fmt(s.kwh,1)+' kWh',`${s.known_consumption_hours} observed hours`],['Recorded API cost',fmt(s.api_cost)+' '+c,'Variable consumption cost; not an invoice'],['Hourly − unweighted benchmark',fmt(s.hourly_minus_mean)+' '+c,s.hourly_minus_mean==null?'Needs a complete price month':'Research benchmark; not the billed SLP tariff'],['Scenario coverage',fmt(s.comparable_hours,0)+' hours',`${s.matched_price_hours} hours matched to prices`]];
  $('cards').innerHTML=cards.map(([name,v,note])=>`<article class="card"><h3>${esc(name)}</h3><div class="value">${esc(v)}</div><p>${esc(note)}</p></article>`).join('');
  const byDay=$('month').value!=='all',costRows=byDay?d.daily:d.monthly;
  const costLabels=costRows.map(r=>byDay?($('year').value==='all'?r.day:r.day.slice(8)):r.month.slice(2));
  $('cost-period').textContent=byDay?'Daily cost in the selected month · '+c:'Monthly cost · '+c;
  plot('cost-chart',costLabels,[{name:'Hourly scenario',color:'#397de0',values:costRows.map(r=>r.monthly_mean_cost==null?null:r.hourly_cost)},{name:'Unweighted benchmark',color:'#19a59d',values:costRows.map(r=>r.monthly_mean_cost)}],{bars:true});
  plot('daily-chart',d.daily.map(r=>r.day.slice(5)),[{name:'Consumption kWh',color:'#397de0',values:d.daily.map(r=>r.kwh)}]);
  table('monthly-table',['Month','Hours / full month','kWh',`API cost · ${c}`,`Hourly · ${c}`,`Unweighted benchmark · ${c}`,'Hourly − benchmark',`Known rate cost · ${c}`,'Price pattern'],d.monthly.map(m=>[m.month,`${m.hours} / ${m.expected_hours}`,fmt(m.kwh,1),fmt(m.api_cost),fmt(m.hourly_cost),fmt(m.monthly_mean_cost),fmt(m.hourly_minus_mean),fmt(m.custom_cost),`${m.applied_price_count} distinct API prices`]));
  const series=field=>[false,true].map((weekend,i)=>({name:weekend?'Weekend':'Weekday',color:i?'#19a59d':'#397de0',values:d.profiles.filter(p=>p.weekend===weekend).map(p=>p[field])}));
  plot('profile-chart',Array.from({length:24},(_,i)=>String(i).padStart(2,'0')),series('mean_kwh'),{digits:2});
  plot('price-chart',Array.from({length:24},(_,i)=>String(i).padStart(2,'0')),series('mean_price'),{digits:2});
  priceLoadPlot('weekday-price-load',d.profiles.filter(p=>!p.weekend),d.profiles,c);
  priceLoadPlot('weekend-price-load',d.profiles.filter(p=>p.weekend),d.profiles,c);
  const ms=[...new Set(d.heatmap.map(r=>r.month))],width=1100,cell=38,row=25,left=90,height=ms.length*row+35;
  const max=Math.max(.001,...d.heatmap.map(r=>r.kwh??0));
  let svg=`<svg viewBox="0 0 ${width} ${Math.max(60,height)}" role="img" aria-label="Mean consumption by month and hour">`;
  for(let i=0;i<24;i++)svg+=`<text x="${left+i*cell+cell/2}" y="15" text-anchor="middle">${i}</text>`;
  ms.forEach((m,i)=>svg+=`<text x="78" y="${35+i*row}" text-anchor="end">${m}</text>`);
  d.heatmap.forEach(r=>{const t=(r.kwh??0)/max;const fill=r.kwh==null?'#edf1f7':`rgb(${Math.round(233-190*t)},${Math.round(243-122*t)},${Math.round(255-42*t)})`;const label=`${r.month}, ${r.hour}:00: ${fmt(r.kwh,3)} kWh, ${r.samples} observations`;svg+=`<rect class="focus-cell" tabindex="0" aria-label="${esc(label)}" x="${left+r.hour*cell}" y="${22+ms.indexOf(r.month)*row}" width="${cell-2}" height="${row-2}" rx="3" fill="${fill}"><title>${esc(label)}</title></rect>`;});
  $('heatmap').innerHTML=ms.length?svg+'</svg>':'<p class="empty">No history in this selection</p>';
  table('peak-table',['Local start (UTC offset)','kWh','Price / kWh'],d.peaks.map(r=>[r.start.replace('T',' '),fmt(r.kwh,3),fmt(r.price,4)]));
  const qa=[['Saved range',`${d.coverage.first??'—'} to ${d.coverage.last??'—'}`],['Timezone',d.timezone],['Saved hourly intervals',fmt(d.coverage.saved_hours,0)],['Missing intervals between records',d.coverage.gap_hours],['Selected matched hours',s.matched_price_hours],['Last API refresh',status.last_refresh??'Not refreshed'],['Max applied vs series price gap',fmt(s.max_price_rounding_difference,6)+' / kWh']];
  $('quality').innerHTML=qa.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('coverage').textContent=`${d.coverage.first??'No history'} – ${d.coverage.last??'—'} · ${fmt(d.coverage.saved_hours,0)} saved hours · ${d.timezone}`;
}
async function loadShifting(){
  if(!data || !status)return;
  const rid=++shiftRequestId;
  $('shift-share-label').textContent=$('shift-share').value+'%';
  $('shift-results').innerHTML='';$('shift-chart').innerHTML='';$('shift-table').innerHTML='';
  if(!$('shift-through').value){$('shift-coverage').textContent='Choose the last trusted consumption date to estimate scenarios.';return;}
  $('shift-coverage').textContent='Calculating historical scenarios…';
  try{
    const params=new URLSearchParams({year:$('year').value,month:$('month').value,daytype:$('daytype').value,fraction:Number($('shift-share').value)/100,window:$('shift-window').value,through:$('shift-through').value});
    const result=await request('/api/evening?'+params);
    if(rid!==shiftRequestId)return;
    const names=['Timer 13:00–15:00','Cheapest daytime 2h','Previous-weekend preparation'],colors=['#397de0','#19a59d','#927cc0'],ss=result.scenarios;
    $('shift-coverage').textContent=`${result.first_day??'No eligible dates'} – ${result.last_day??'—'} · ${result.eligible_days} eligible source days · ${result.excluded_days} incomplete days excluded · ${ss[2].unavailable_target_days} days without a previous-weekend target. Assumed movable excess: ${fmt(ss[0].candidate_kwh,1)} kWh. Date limit: ${result.through}.`;
    $('shift-results').innerHTML=ss.map((s,i)=>`<article class="card"><h3>${names[i]}</h3><div class="value">${fmt(s.saving)} ${esc(data.currency)}</div><p>Modeled saving · ${fmt(s.shifted_kwh,1)} kWh moved</p></article>`).join('');
    const daily=$('month').value!=='all',key=daily?'day':'month',rr=ss[0][daily?'daily':'monthly'];
    const labels=rr.map(r=>daily?($('year').value==='all'?r.day:r.day.slice(8)):r.month);
    plot('shift-chart',labels,ss.map((s,i)=>({name:names[i],color:colors[i],values:rr.map(r=>s[daily?'daily':'monthly'].find(v=>v[key]===r[key])?.saving??null)})),{bars:true,digits:2});
    table('shift-table',['Scenario','Moved · kWh',`Modeled cost · ${data.currency}`,'Max added kWh / hour'],ss.map((s,i)=>[names[i],fmt(s.shifted_kwh,1),fmt(s.modeled_cost),fmt(s.max_added_target_hour_kwh,2)]));
  }catch(e){if(rid===shiftRequestId)$('shift-coverage').textContent=e.message;}
}
async function load(){try{
  const currentRequest=++requestId;
  const params=new URLSearchParams({year:$('year').value,month:$('month').value,daytype:$('daytype').value});
  const result=await request('/api/analysis?'+params);
  if(currentRequest!==requestId)return;
  data=result;
  if(!initialized&&data.years.length){$('year').innerHTML='<option value="all">All years</option>'+data.years.map(y=>`<option>${esc(y)}</option>`).join('');$('year').value=data.years.includes('2025')?'2025':data.years.at(-1);initialized=true;return load();}
  render();
  await loadShifting();
}catch(e){error(e);}}
async function poll(){try{
  status=await request('/api/status');busy=status.running;
  if(!cutoffInitialized){$('shift-through').value=status.research_through||'';cutoffInitialized=true;}
  $('mode').textContent=status.demo?'SYNTHETIC DEMO · no household data':'Private local history';
  $('status').textContent=status.error||status.message; $('status').className=status.error?'error':'';
  $('refresh').disabled=busy||status.demo; $('full-refresh').disabled=busy||status.demo;
  $('interval').value=String(status.refresh_hours);$('start').value=status.start;
  if(!status.configured&&!status.demo)$('setup').hidden=false;
  const signature=JSON.stringify([status.last_refresh,busy,status.error]);
  if(lastSignature&&signature!==lastSignature&&!busy)await load();lastSignature=signature;
}catch(e){error(e);}}
$('month').innerHTML+=[...months].map((m,i)=>`<option value="${String(i+1).padStart(2,'0')}">${m}</option>`).join('');
['year','month','daytype'].forEach(id=>$(id).addEventListener('change',load));
document.querySelectorAll('[data-page]').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b===button));
  $('cards').hidden=button.dataset.page==='shifting';
  ['history','patterns','shifting','quality'].forEach(p=>$(p+'-page').hidden=p!==button.dataset.page);
  const copy={shifting:['What if evening consumption moves to daytime?','Conditional historical scenarios; unchanged energy, different timing'],history:['What does the timing of consumption cost?','Recorded API costs and transparent tariff scenarios'],patterns:['How does your household use electricity?','Historical patterns first; feasible load shifting comes next'],quality:['What is included in this comparison?','Coverage, update settings and analytical boundaries']}[button.dataset.page];$('page-title').textContent=copy[0];$('subtitle').textContent=copy[1];
}));
['shift-window','shift-share','shift-through'].forEach(id=>$(id).addEventListener('change',loadShifting));
$('shift-share').addEventListener('input',()=>{$('shift-share-label').textContent=$('shift-share').value+'%';});
$('connection').addEventListener('click',()=>$('setup').hidden=!$('setup').hidden);
$('refresh').addEventListener('click',()=>action('/api/refresh',{}));
$('full-refresh').addEventListener('click',()=>action('/api/refresh',{full:true}));
$('interval').addEventListener('change',()=>action('/api/settings',{hours:Number($('interval').value)}));
$('connect-form').addEventListener('submit',async e=>{e.preventDefault();try{const body=$('token').value?{token:$('token').value}:{};$('token').value='';const result=await request('/api/connect',body);$('home').innerHTML=result.homes.map(h=>`<option value="${h.index}">${esc(h.label)} · ${esc(h.timezone)}</option>`).join('');$('home-form').hidden=false;$('status').textContent='Connected. Choose a home and history start date.';}catch(e){error(e);}});
$('home-form').addEventListener('submit',async e=>{e.preventDefault();await action('/api/setup',{home:Number($('home').value),start:$('start').value});if(!status?.error)$('setup').hidden=true;});
$('rate-form').addEventListener('submit',e=>{e.preventDefault();action('/api/rate',{month:$('rate-month').value,rate:$('rate').value});});
(async()=>{await poll();await load();setInterval(poll,3000);})();
