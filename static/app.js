const $ = (s) => document.querySelector(s);
const bind = (selector, event, handler, options) => {
  const el = $(selector);
  if (el) el.addEventListener(event, handler, options);
  return el;
};
const click = (selector, handler) => {
  const el = $(selector);
  if (el) el.onclick = handler;
  return el;
};
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const ratingMarkup = () => ['Taste','Value','Presentation','Adventure'].map(name =>
  `<div class="rating-control"><label>${name}<select name="${name.toLowerCase()}" required>${[5,4,3,2,1].map(number => `<option value="${number}">${number} ★</option>`).join('')}</select></label></div>`
).join('');
let state = { countries: [], experiences: [], activeQuest: null };
let worldData = null;
let rotation = -20, tilt = -5, dragging = false, lastX = 0, lastY = 0, dragDistance = 0, autoRotate = true;
let globeProjection = null, globePath = null, hoveredCode = null;
let zoom = 1;
const canvas = $('#globe'), ctx = canvas.getContext('2d');

async function api(path, options = {}) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went sideways.');
  return data;
}

function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

async function loadState() {
  const requests = [api('/api/state')];
  if (!worldData) requests.push(fetch('/countries.geojson').then(response => response.json()));
  const [nextState, mapData] = await Promise.all(requests);
  state = nextState;
  if (mapData) worldData = mapData;
  render();
}

function render() {
  const tried = state.countries.filter(c => c.tried).length;
  $('#triedCount').textContent = tried; $('#countryCount').textContent = state.countries.length;
  $('#dishCount').textContent = state.experiences.length;
  $('#progressBar').style.width = `${state.countries.length ? tried / state.countries.length * 100 : 0}%`;
  $('#avgRating').textContent = state.experiences.length ? (state.experiences.reduce((a,e) => a + e.rating, 0) / state.experiences.length).toFixed(1) : '—';
  renderQuest(); renderExperiences(); drawGlobe();
}

function renderQuest() {
  $('#questEmpty').classList.toggle('hidden', !!state.activeQuest);
  $('#questActive').classList.toggle('hidden', !state.activeQuest);
  if (!state.activeQuest) return;
  const c = state.activeQuest.country;
  $('#questActive').innerHTML = `<span class="tiny-label">ACTIVE QUEST · ${escapeHTML(c.continent.toUpperCase())}</span><div class="quest-country">${escapeHTML(c.name)}</div><p>Three dishes to put on your radar:</p><div class="dish-list">${c.dishes.map((d,i)=>`<div class="dish-item"><b>0${i+1} · ${escapeHTML(d.name)}</b><span>${escapeHTML(d.description)}</span></div>`).join('')}</div><div class="quest-actions"><button class="secondary" id="completeBtn">Log the feast</button><button class="ghost" id="rerollBtn">Reroll</button></div>`;
  $('#completeBtn').onclick = openComplete;
  $('#rerollBtn').onclick = async () => { try { await api('/api/quest/reroll',{method:'POST'}); await loadState(); toast('The globe chose again.'); } catch(e){toast(e.message)} };
}

function renderExperiences() {
  const cards = state.experiences.map(cardsFor).join('');
  const empty = `<div class="empty-state">Your journal is waiting for its first delicious mess.<br>Start a quest and go find a plate.</div>`;
  $('#recentExperiences').innerHTML = cards ? state.experiences.slice(0,3).map((_,i)=>cardsFor(state.experiences[i])).join('') : empty;
  $('#allExperiences').innerHTML = cards || empty;
}
function cardsFor(e){
  const detail = e.favorite_dish ? `Favorite: ${e.favorite_dish}` : e.restaurant || 'A new discovery';
  return `<article class="experience-card ${e.photo?'has-photo':''}" ${e.photo?`style="background-image:url('${encodeURI(e.photo)}')"`:''}><div><span class="tiny-label">${escapeHTML(e.visit_date)} · ${escapeHTML(e.code)}</span><h3>${escapeHTML(e.country)}</h3><p>${escapeHTML(detail)}</p><span class="rating-pill">★ ${escapeHTML(e.rating)}</span></div></article>`;
}

async function startQuest() {
  if (state.activeQuest) { document.querySelector('#questCard').scrollIntoView({behavior:'smooth'}); toast('You already have a quest in motion.'); return; }
  try { await api('/api/quest', {method:'POST'}); await loadState(); document.querySelector('#questCard').scrollIntoView({behavior:'smooth'}); toast('A new quest has landed!'); } catch(e){toast(e.message)}
}

async function startCountryQuest(countryCode) {
  try {
    await api('/api/quest', {method:'POST', body:JSON.stringify({countryCode})});
    $('#countryDialog').close();
    await loadState();
    document.querySelector('#questCard').scrollIntoView({behavior:'smooth'});
    toast('Your chosen quest is in motion!');
  } catch(e) { toast(e.message); }
}

async function openCountryPreview(countryCode) {
  try {
    const country = await api(`/api/countries/${countryCode}`);
    const statusLabel = country.questStatus === 'active' ? 'Active quest' : country.questStatus === 'tried' ? 'Explored' : 'Not yet tasted';
    const history = country.experiences.length ? `<section class="preview-history"><span class="tiny-label">YOUR FIELD NOTES</span>${country.experiences.map(visit => `<div class="preview-visit"><div><b>${escapeHTML(visit.favorite_dish || visit.restaurant || 'Culinary visit')}</b><small>${escapeHTML(visit.visit_date)}${visit.restaurant ? ` · ${escapeHTML(visit.restaurant)}` : ''}</small></div><span class="rating-pill">★ ${escapeHTML(visit.rating)}</span></div>`).join('')}</section>` : '';
    let action = '';
    if (country.questStatus === 'active') action = `<button class="secondary" id="previewActiveBtn">View active quest</button>`;
    else if (country.canStartQuest) action = `<button class="primary" id="previewStartBtn">Choose this quest <span>↗</span></button>`;
    else if (country.questStatus === 'tried') action = `<span class="preview-hint">Already in your atlas. Your visits are collected below.</span>`;
    else action = `<span class="preview-hint">Finish your current quest before choosing this one.</span>`;
    $('#countryPreview').innerHTML = `<div class="country-preview"><div class="country-preview-head"><div><span class="eyebrow">${escapeHTML(country.continent.toUpperCase())} · COUNTRY PREVIEW</span><h2>${escapeHTML(country.name)}</h2></div><span class="status-chip ${country.questStatus}">${statusLabel}</span></div><div class="preview-dishes">${country.dishes.map((dish,index)=>`<div class="preview-dish"><span class="tiny-label">TRY 0${index+1}</span><b>${escapeHTML(dish.name)}</b><span>${escapeHTML(dish.description)}</span></div>`).join('')}</div><div class="preview-actions">${action}</div>${history}</div>`;
    $('#countryDialog').showModal();
    const start = $('#previewStartBtn'); if (start) start.onclick = () => startCountryQuest(country.code);
    const active = $('#previewActiveBtn'); if (active) active.onclick = () => { $('#countryDialog').close(); document.querySelector('#questCard').scrollIntoView({behavior:'smooth'}); };
  } catch(e) { toast(e.message); }
}

function openComplete() {
  const c = state.activeQuest.country;
  $('#dialogCountry').textContent = `${c.name} · ${c.continent}`;
  $('#favoriteDish').innerHTML = `<option value="">Choose one</option>${c.dishes.map(d=>`<option value="${d.id}">${escapeHTML(d.name)}</option>`).join('')}`;
  $('#ratings').innerHTML = ratingMarkup();
  $('#completeForm').visitDate.value = new Date().toISOString().slice(0,10);
  $('#completeDialog').showModal();
}

async function readPhotos(input) {
  const files = [...input.files];
  if (files.length > 6) throw new Error('Choose no more than 6 photos.');
  if (files.some(file => file.size > 5 * 1024 * 1024)) throw new Error('Each photo must be 5 MB or smaller.');
  if (files.some(file => !['image/jpeg', 'image/png'].includes(file.type))) throw new Error('Photos must be JPEG or PNG images.');
  return Promise.all(files.map(file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('A photo could not be read.'));
    reader.readAsDataURL(file);
  })));
}

bind('#completeForm', 'submit', async e => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
  try { payload.photos = await readPhotos($('#photos')); } catch (error) { toast(error.message); return; }
  try { await api('/api/quest/complete',{method:'POST',body:JSON.stringify(payload)}); $('#completeDialog').close(); e.currentTarget.reset(); await loadState(); toast('Quest complete. Passport stamped!'); } catch(err){toast(err.message)}
});
const photosInput = $('#photos'); if (photosInput) photosInput.onchange = e => $('#photoStatus').textContent = `${Math.min(e.target.files.length,6)} photo${e.target.files.length===1?'':'s'} ready`;
click('#closeDialog', () => $('#completeDialog').close());

function openManualLog() {
  $('#manualCountry').innerHTML = `<option value="">Choose a country</option>${state.countries.map(country => `<option value="${escapeHTML(country.code)}">${escapeHTML(country.name)}</option>`).join('')}`;
  $('#manualFavoriteDish').innerHTML = '<option value="">Choose a country first</option>';
  $('#manualFavoriteDish').disabled = true;
  $('#manualRatings').innerHTML = ratingMarkup();
  $('#manualForm').visitDate.value = new Date().toISOString().slice(0,10);
  $('#manualDialog').showModal();
}

bind('#manualCountry', 'change', async event => {
  const dishSelect = $('#manualFavoriteDish');
  if (!event.target.value) {
    dishSelect.innerHTML = '<option value="">Choose a country first</option>';
    dishSelect.disabled = true;
    return;
  }
  try {
    const country = await api(`/api/countries/${encodeURIComponent(event.target.value)}`);
    dishSelect.innerHTML = `<option value="">No favorite selected</option>${country.dishes.map(dish => `<option value="${dish.id}">${escapeHTML(dish.name)}</option>`).join('')}`;
    dishSelect.disabled = false;
  } catch (error) { toast(error.message); }
});

bind('#manualForm', 'submit', async event => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    payload.photos = await readPhotos($('#manualPhotos'));
    await api('/api/experiences', {method:'POST', body:JSON.stringify(payload)});
    $('#manualDialog').close();
    event.currentTarget.reset();
    await loadState();
    toast('Meal added to your atlas!');
  } catch (error) { toast(error.message); }
});
const manualPhotos = $('#manualPhotos'); if (manualPhotos) manualPhotos.onchange = event => $('#manualPhotoStatus').textContent = `${event.target.files.length} photo${event.target.files.length===1?'':'s'} ready`;
click('#closeManualDialog', () => $('#manualDialog').close());

function spherePoint(lat, lon, radius, cx, cy) {
  const la=lat*Math.PI/180, lo=(lon+rotation)*Math.PI/180, ti=tilt*Math.PI/180;
  let x=Math.cos(la)*Math.sin(lo), y=-Math.sin(la), z=Math.cos(la)*Math.cos(lo);
  const y2=y*Math.cos(ti)-z*Math.sin(ti), z2=y*Math.sin(ti)+z*Math.cos(ti);
  return {x:cx+x*radius,y:cy+y2*radius,z:z2};
}

function countryFeatureCode(feature) {
  const rawCode = feature.properties.ISO_A2_EH || feature.properties.ISO_A2;
  return rawCode && rawCode !== '-99' ? rawCode : feature.properties.ADM0_A3;
}

function drawCountries(radius, cx, cy) {
  if (!worldData) return;
  const countryStates = new Map(state.countries.map(country => [country.code, country]));
  const activeCode = state.activeQuest?.country_code;
  const projection = d3.geoOrthographic()
    .translate([cx, cy])
    .scale(radius)
    .rotate([rotation, -tilt])
    .clipAngle(90)
    .precision(0.4);
  globeProjection = projection;
  const path = d3.geoPath(projection, ctx);
  globePath = path;

  worldData.features.forEach(feature => {
    if (!feature.geometry) return;
    const code = countryFeatureCode(feature);
    const appCountry = countryStates.get(code);
    const paletteIndex = Math.abs(Number(feature.properties.MAPCOLOR7 || 1)) % 4;
    const palette = ['#527064', '#49675b', '#5c786b', '#426055'];
    const fill = code === hoveredCode ? '#f3a36f' : code === activeCode ? '#e76f36' : appCountry?.tried ? '#c9f36b' : appCountry ? '#6f8d79' : palette[paletteIndex];
    ctx.beginPath();
    path(feature);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = code === hoveredCode ? '#fff8ef' : code === activeCode ? '#ffbb92' : '#d7e0d72e';
    ctx.lineWidth = code === hoveredCode ? 2.2 : code === activeCode ? 1.7 : 0.7;
    ctx.stroke();
  });
}

function drawGlobe() {
  const dpr=window.devicePixelRatio||1, rect=canvas.getBoundingClientRect(); canvas.width=rect.width*dpr; canvas.height=rect.height*dpr; ctx.setTransform(dpr,0,0,dpr,0,0);
  const w=rect.width,h=rect.height,r=Math.min(w,h)*.39*zoom,cx=w*.49,cy=h*.51; ctx.clearRect(0,0,w,h);
  const g=ctx.createRadialGradient(cx-r*.32,cy-r*.35,r*.05,cx,cy,r);g.addColorStop(0,'#466356');g.addColorStop(.65,'#263c31');g.addColorStop(1,'#14251d');ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
  ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();ctx.strokeStyle='#ffffff18';ctx.lineWidth=.8;
  for(let lat=-60;lat<=60;lat+=30){ctx.beginPath();let started=false;for(let lon=-180;lon<=180;lon+=3){const p=spherePoint(lat,lon,r,cx,cy);if(p.z>0){if(!started){ctx.moveTo(p.x,p.y);started=true}else ctx.lineTo(p.x,p.y)}else started=false}ctx.stroke()}
  for(let lon=-180;lon<180;lon+=30){ctx.beginPath();let started=false;for(let lat=-89;lat<=89;lat+=3){const p=spherePoint(lat,lon,r,cx,cy);if(p.z>0){if(!started){ctx.moveTo(p.x,p.y);started=true}else ctx.lineTo(p.x,p.y)}else started=false}ctx.stroke()}ctx.restore();
  ctx.save();ctx.beginPath();ctx.arc(cx,cy,r-1,0,Math.PI*2);ctx.clip();drawCountries(r,cx,cy);ctx.restore();
  ctx.strokeStyle='#ffffff25';ctx.lineWidth=2;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();
}

function countryAtCanvasPoint(x, y) {
  if (!globePath || !worldData) return null;
  const feature = worldData.features.find(item => {
    ctx.beginPath();
    globePath(item);
    return ctx.isPointInPath(x, y);
  });
  if (!feature) return null;
  const code = countryFeatureCode(feature);
  const country = state.countries.find(item => item.code === code);
  return country ? {country, feature} : null;
}
canvas.onpointerdown=e=>{dragging=true;lastX=e.clientX;lastY=e.clientY;dragDistance=0;canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing'};
canvas.onpointermove=e=>{const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;const tip=$('#countryTooltip');if(dragging){const dx=e.clientX-lastX,dy=e.clientY-lastY;rotation+=dx*.35/zoom;tilt=Math.max(-85,Math.min(85,tilt+dy*.32/zoom));dragDistance+=Math.hypot(dx,dy);lastX=e.clientX;lastY=e.clientY;hoveredCode=null;tip.classList.add('hidden');drawGlobe();return}const hit=countryAtCanvasPoint(x,y);const nextCode=hit?.country.code||null;if(nextCode!==hoveredCode){hoveredCode=nextCode;drawGlobe()}if(hit){const c=hit.country;tip.innerHTML=`<b>${c.name}</b>${c.tried?'Tried · ★ '+c.rating:state.activeQuest?.country_code===c.code?'Active quest':'Not yet tasted'}<small>Click to preview</small>`;tip.style.left=`${x+18}px`;tip.style.top=`${y+70}px`;tip.classList.remove('hidden');canvas.style.cursor='pointer'}else{tip.classList.add('hidden');canvas.style.cursor='grab'}};
canvas.onpointerup=e=>{const rect=canvas.getBoundingClientRect(),hit=countryAtCanvasPoint(e.clientX-rect.left,e.clientY-rect.top);dragging=false;canvas.style.cursor=hit?'pointer':'grab';if(dragDistance<6&&hit)openCountryPreview(hit.country.code)};canvas.onpointerleave=()=>{hoveredCode=null;$('#countryTooltip').classList.add('hidden');canvas.style.cursor='grab';drawGlobe()};
function animate(){if(autoRotate&&!dragging&&!hoveredCode){rotation+=.025;drawGlobe()}requestAnimationFrame(animate)}

function setZoom(nextZoom) {
  zoom = Math.min(2.8, Math.max(.7, Math.round(nextZoom * 20) / 20));
  hoveredCode = null;
  $('#countryTooltip').classList.add('hidden');
  $('#zoomLevel').textContent = `${Math.round(zoom * 100)}%`;
  drawGlobe();
}

if (canvas) canvas.addEventListener('wheel', event => {
  event.preventDefault();
  setZoom(zoom * (event.deltaY < 0 ? 1.12 : .89));
}, {passive:false});

document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const view=b.dataset.view;$('#atlasView').classList.toggle('hidden',view!=='atlas');$('#journalView').classList.toggle('hidden',view!=='journal');document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.view===view));window.scrollTo({top:0,behavior:'smooth'})});
click('#startQuestBtn', startQuest);click('#cardStartBtn', startQuest);click('#logMealBtn', openManualLog);click('#soundBtn',()=>{autoRotate=!autoRotate;toast(autoRotate?'Globe motion on':'Globe motion paused')});window.onresize=drawGlobe;
click('#closeCountryDialog',()=>$('#countryDialog').close());
click('#zoomInBtn',()=>setZoom(zoom+.25));click('#zoomOutBtn',()=>setZoom(zoom-.25));click('#zoomResetBtn',()=>setZoom(1));
loadState().then(animate).catch(e=>toast(e.message));
