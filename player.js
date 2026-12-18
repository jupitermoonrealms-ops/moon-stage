'use strict';
// Missing or incomplete config must still leave the timing demo usable.
const projectURL = typeof SUPABASE_URL === 'string' ? SUPABASE_URL.trim().replace(/\/$/,'') : '';
const publicKey = typeof SUPABASE_PUBLISHABLE_KEY === 'string' ? SUPABASE_PUBLISHABLE_KEY.trim() : '';
const $ = id => document.getElementById(id);
const local = $('local');
const tracks = [...document.querySelectorAll('audio')];
const choices = [...document.querySelectorAll('.choices button')];
const play = $('play'), seek = $('seek');
let limit = 60, offset = 0, preview = false;
const tolerance = 0.15;
const fromDisk = location.protocol === 'file:';
let yt, online = !fromDisk, ready = false, loadingTimer;
let selected = 0, wanted = false, running = false, finished = false;
let dragging = false, pending = null, epoch = 0;
let message = '';
const clock = () => Math.max(0, Math.min(limit,
  (online ? yt.getCurrentTime() - offset : local.currentTime) || 0));

function show(text) { $('status').textContent = text; }
function format(t) {
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}
function paint(time) {
  const t = Math.floor(time);
  seek.value = time;
  $('time').textContent = format(t) + ' / ' + format(limit);
  seek.setAttribute('aria-valuetext', $('time').textContent);
}
function transport(value) {
  wanted = value;
  document.querySelector('.frame').classList.toggle('sync-lock', online && value);
  play.textContent = value ? 'Pause' : finished ? 'Replay' : 'Play';
  play.classList.toggle('playing', value);
}
function mix() {
  tracks.forEach((a,i) => { a.muted = preview || !running || i !== selected; });
  choices.forEach((b,i) => b.setAttribute('aria-pressed', String(i === selected)));
}
choices.forEach((b,i) => b.onclick = () => { selected = i; mix(); });
mix();

function align(t, force = true) {
  if (preview) return;
  for (const audio of tracks) {
    if (force || Math.abs(audio.currentTime - t) > tolerance) audio.currentTime = t;
  }
}
function silence() {
  epoch++;
  running = false;
  mix();
  tracks.forEach(a => a.pause());
}
function pauseScene() {
  if (online) yt.pauseVideo();
  else local.pause();
}
function stop(end = false) {
  finished = end;
  pending = null;
  transport(false);
  silence();
  pauseScene();
  const t = end ? limit : clock();
  align(t);
  paint(t);
  show(end ? 'Scene complete. Replay to compare scores.' : message);
}
function blocked() {
  stop();
  show('Playback blocked. Allow sound for this page, then press Play.');
}

// Start both media elements under the user gesture, silently until video advances.
function startAudio() {
  if (preview) return;
  const token = ++epoch;
  for (const a of tracks) {
    a.play().catch(error => {
      if (token === epoch && wanted && error.name !== 'AbortError') blocked();
    });
  }
}
function start() {
  if (finished || (online && offset && yt.getCurrentTime()<offset-.15)) jump(0);
  transport(true);
  startAudio();
  show('Starting scene…');
  if (online) { yt.mute(); yt.playVideo(); }
  else local.play().catch(() => { if (wanted) blocked(); });
}
play.onclick = () => wanted ? stop() : start();

function buffering() {
  if (!wanted) return;
  silence();
  show('Synchronizing…');
}
function onPlaying() {
  if (dragging || !ready) return;
  if (pending && !wanted) { pauseScene(); return; }
  if (!wanted) transport(true); // Play was clicked inside the YouTube frame.
  if (pending || running) return;
  // Wait for the clip boundary if YouTube lands on an earlier keyframe.
  if (online && offset && yt.getCurrentTime()<offset-.05) return;
  if (clock() >= limit) { stop(true); return; }
  align(clock());
  running = true;
  startAudio();
  mix();
  show(message);
}
function onPause() {
  if (!ready || dragging || pending || finished) return;
  if (running) { transport(false); silence(); }
  if (!wanted) { align(clock()); paint(clock()); }
}

// Preview while dragging. Commit a single remote seek on release.
seek.oninput = () => {
  if (!dragging) {
    dragging = true;
    silence();
    pauseScene();
  }
  paint(Number(seek.value));
};
function jump(t) {
  dragging = false;
  finished = false;
  if (t >= limit) {
    stop(true);
    if (online) { yt.seekTo(offset+limit, true); yt.pauseVideo(); }
    else local.currentTime = limit;
    return;
  }
  silence();
  pending = { t, since: performance.now() };
  align(t);
  paint(t);
  transport(wanted);
  if (online) {
    yt.seekTo(offset+t, true);
    if (wanted) yt.playVideo();
    else yt.pauseVideo();
  } else {
    local.currentTime = t;
    if (wanted) local.play().catch(() => { if (wanted) blocked(); });
  }
}
seek.onchange = () => jump(Number(seek.value));
seek.onblur = () => { if (dragging) jump(Number(seek.value)); };
seek.onpointercancel = seek.onblur;

function tick() {
  if (!ready || dragging || finished) return;
  const t = clock();
  if (pending) {
    // YouTube can land on a nearby keyframe. Follow the actual video clock.
    const age = performance.now() - pending.since;
    if (online ? age < 100 || (Math.abs(t-pending.t) > .35 && age < 1500) : local.seeking) return;
    pending = null;
    align(t);
    if (!wanted) pauseScene();
  }
  if (t >= limit) { stop(true); return; }
  const playing = online ? yt.getPlayerState() === 1 : !local.paused && local.readyState >= 3 && !local.seeking;
  if (wanted && playing && !running) onPlaying();
  if (running && !playing) {
    if (online && yt.getPlayerState() === 2) onPause();
    else buffering();
  }
  paint(t);
}
setInterval(tick, 50);
setInterval(() => {
  if (running && !dragging && !pending) {
    align(clock(), false);
    if (!preview && tracks.some(a => a.paused && !a.ended)) startAudio();
    if (online && !yt.isMuted()) yt.mute();
  }
}, 1000);

function enable() {
  if (!initialized || ready) return;
  if ((!preview && tracks.some(a => !a.readyState)) || (!online && !local.readyState) || (online && !ytReady)) return;
  const shortest = preview ? Infinity : Math.min(...tracks.map(a => a.duration), online ? Infinity : local.duration);
  if (Number.isFinite(shortest)) limit = Math.min(limit, Math.floor(shortest));
  if (limit < 1) return show('Track too short for this scene.');
  seek.max = limit;
  paint(0);
  ready = true;
  play.disabled = seek.disabled = false;
  show(message);
  openBallot();
}
let ytReady = false, initialized = false;
for (const a of tracks) {
  a.onloadedmetadata = enable;
  a.onerror = () => {
    if (preview) return;
    if (initialized && activeScene) useLocal('Score unavailable', true);
    else show('Missing audio. Extract all files together.');
  };
}
local.onloadedmetadata = enable;
local.onplaying = () => { if (!online) onPlaying(); };
local.onpause = () => { if (!online) onPause(); };
local.onwaiting = () => { if (!online) buffering(); };
local.onended = () => { if (!online) stop(true); };

// Step 5 intentionally grants only the playback fields on scores.
const localPair = ['score-a.wav', 'score-b.wav'];
let activeScene = null;
const link = (label, url) => {
  const item = document.createElement('a');
  item.textContent = label;
  item.href = url;
  item.rel = 'noopener noreferrer';
  return item;
};
function license(name) {
  const urls = {
    'CC-BY 4.0':'https://creativecommons.org/licenses/by/4.0/',
    'CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/'
  };
  return Object.hasOwn(urls, name) ? link(name, urls[name]) : document.createTextNode(name);
}
function musicCredits(pool) {
  // Only a receipt-checked reveal may supply credit text.
  $('music').replaceChildren();
  for (const track of [...pool].sort((a,b) =>
    (a.attribution_text || '').localeCompare(b.attribution_text || ''))) {
    const item = document.createElement('li');
    const text = track.attribution_text || [track.title, track.composer].filter(Boolean).join(' — ') || 'Original recording';
    for (const piece of text.split(/(https:\/\/[^\s]+)/g)) {
      item.append(piece.startsWith('https://') ? link('Source',piece) : piece);
    }
    item.append(' · ',license(track.license_type));
    $('music').append(item);
  }
}
function loadTracks(paths) {
  paths.forEach((path,i) => {
    const a = tracks[i];
    if (a.getAttribute('src') !== path || a.error) {
      a.src = path;
      a.load();
    }
  });
}
function useLocal(reason, reset = false) {
  sceneBrowser.select(null);
  if (preview) reset=true;
  offset=0;
  preview=false;
  document.querySelector('.choices').hidden=false;
  document.querySelector('.heading .label').textContent='Blind arena';
  clearRound();
  clearTimeout(loadingTimer);
  online = ready = finished = dragging = false;
  play.disabled = seek.disabled = true;
  pending = null;
  transport(false);
  silence();
  if (yt && yt.destroy) yt.destroy();
  yt = null;
  $('youtube')?.remove();
  if (!local.hasAttribute('src')) {
    local.preload='auto';
    local.src='eclipse.webm';
    local.load();
  }
  local.hidden = false;
  local.currentTime = 0;
  $('fallback').hidden = true;
  $('retry').hidden = fromDisk || !projectURL;
  if (reset || !activeScene) {
    activeScene = null;
    loadTracks(localPair);
    limit = 60;
    $('director').hidden = $('credit').hidden = true;
    $('title').textContent = 'Eclipse';
    $('mood').textContent = 'Match each pulse of light to the beat of the score.';

  } else {
    $('title').textContent = 'Eclipse';
    $('director').textContent = 'Local video · Music selected for ' + activeScene.title;
    $('credit').hidden = true;
    $('mood').textContent = 'The local timing clip is playing in place of the film.';
    limit = Math.min(60, limit);
  }
  message = reason + ' · Local sync clip';
  show(message);
  initialized = true;
  paint(0);
  enable();
}
$('fallback').onclick = () => useLocal('Offline video');
function loadSDK() {
  return new Promise((resolve,reject) => {
    const src = $('sdk').content.querySelector('script');
    const script = document.createElement('script');
    script.crossOrigin = src.crossOrigin;
    script.integrity = src.integrity;
    script.src = src.src;
    script.onload = resolve;
    script.onerror = () => reject(Error('SDK unavailable'));
    document.head.append(script);
  });
}
function playable(track) {
  if (!track.is_active) return false;
  if (/^score-[abc]\.wav$/.test(track.audio_url)) return true;
  // Only the project's public scores bucket and neutral Step 10 object names.
  const prefix=projectURL+'/storage/v1/object/public/scores/';
  return typeof track.audio_url==='string' && track.audio_url.startsWith(prefix) &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(mp3|ogg|wav)$/i.test(track.audio_url.slice(prefix.length));
}
function shuffled(items) {
  const copy = [...items];
  for (let i=copy.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [copy[i],copy[j]] = [copy[j],copy[i]];
  }
  return copy;
}
async function arena(signal) {
  await loadSDK();
  db = window.supabase.createClient(projectURL, publicKey, {
    global:{fetch:uploads.fetchWithProgress},
    auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:true}
  });
  uploads.connect(db,()=>activeScene?.id,refreshArena);
  sceneSubmissions.connect(db, addPublicScene);
  studio.connect(db, reconcileStudio);
  account.connect(db, identityChanged);
  return readArena(signal);
}
// Refresh without interrupting an unaffected blind duel.
async function reconcileStudio() {
  const scenes=await readArena(AbortSignal.timeout(12000));
  library=scenes;
  $('scoreScene').replaceChildren();
  scenes.forEach(s=>uploads.addScene(s));
  if(!scenes.length) {
    $('films').replaceChildren();
    renderFilms(null,[]);
    useLocal('No public scenes available',true);
    return;
  }
  const current=scenes.find(s=>s.id===activeScene?.id);
  if(!current || pair.some(t=>!current.pool.some(a=>a.id===t.id)) ||
      (preview && current.pool.length>=2)) {
    switchScene(current || scenes.find(s=>s.pool.length>=2) || scenes[0]);
  } else {
    activeScene=current;
    renderFilms(current,scenes);
  }
}
async function refreshArena() {
  try {
    const scenes = await readArena(AbortSignal.timeout(12000));
    if (!scenes.length) return;
    library = scenes;
    if (activeScene) renderFilms(activeScene,scenes);
    else if (!online && !running) {
      local.pause();
      clearRound();
      silence();
      online=true;
      ready=ytReady=initialized=dragging=finished=false;
      pending=null;
      transport(false);
      play.disabled=seek.disabled=true;
      if (!$('youtube')) {
        const mount=document.createElement('div');
        mount.id='youtube';
        local.before(mount);
      }
      displayScene(scenes[0],scenes);
      connectVideo();
    }
  } catch { /* The save is committed. A later visit loads the updated pool. */ }
}
async function arenaRows(table,columns,signal) {
  const rows=[];
  const size=500;
  for(let start=0;;) {
    let query=db.from(table).select(columns,{count:'exact'}).eq('is_active',true);
    if(table==='scenes') query=query.eq('visibility','public_arena').order('title');
    const {data,count,error}=await query.order('id').range(start,start+size-1).abortSignal(signal);
    if(error) throw error;
    rows.push(...data);
    start+=data.length;
    if(!data.length || (count==null ? data.length<size : start>=count)) return rows;
  }
}
async function readArena(signal) {
  const scenes=await arenaRows('scenes',
    'id,title,film_title,director_name,mood_notes,youtube_video_id,duration_seconds,start_seconds,license_type,attribution_text',signal);
  if(!scenes.length) return [];
  // Step 12 RLS limits readable scores to active public scenes. Omit all identity columns.
  const tracks=await arenaRows('scores','id,scene_id,audio_url,is_active',signal);
  const pools=new Map(scenes.map(s=>[s.id,new Map()]));
  for(const track of tracks) {
    if(playable(track)) pools.get(track.scene_id)?.set(track.audio_url,track);
  }
  return scenes.filter(s=>/^[a-zA-Z0-9_-]{11}$/.test(s.youtube_video_id))
    .map(s=>({...s,pool:[...pools.get(s.id).values()]}));
}
function addPublicScene(scene) {
  library = [...library.filter(item=>item.id!==scene.id),scene].sort((a,b)=>a.title.localeCompare(b.title));
  uploads.addScene(scene);
  renderFilms(activeScene,library);
}
function renderFilms(scene,scenes) {
  sceneBrowser.render(scene,scenes,film=>switchScene(film));
}
function displayScene(scene, scenes, nextPair) {
  activeScene = scene;
  sceneBrowser.select(scene.id);
  limit = scene.duration_seconds;
  offset = scene.start_seconds || 0;
  preview = scene.pool.length < 2;
  document.querySelector('.choices').hidden=preview;
  document.querySelector('.heading .label').textContent=preview ? 'Scene preview' : 'Blind arena';
  $('title').textContent = scene.title;
  $('director').textContent = 'Directed by ' + (scene.director_name || 'Uncredited');
  $('mood').textContent = scene.mood_notes || '';
  $('director').hidden = $('films').hidden = false;
  renderFilms(scene,scenes);
  $('credit').replaceChildren(link(scene.film_title || scene.title,
    'https://www.youtube.com/watch?v='+scene.youtube_video_id+(offset?'&t='+offset+'s':'')),
    scene.attribution_text ? ' · '+scene.attribution_text : '', ' · ',license(scene.license_type));
  pair = nextPair || pickPair(scene,true) || [];
  loadTracks(pair.map(t => t.audio_url));
  initialized = true;
  paint(0);
}
async function boot() {
  if (fromDisk) return useLocal('Open Start-Moon-Stage.bat for online scenes');
  if (!projectURL && !publicKey) return useLocal('Demo mode · Configure config.js for live scenes');
  if (!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(projectURL) ||
      !/^sb_publishable_[\w-]+$/.test(publicKey))
    return useLocal('Check the project URL and publishable key in config.js');
  show('Loading the arena…');
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_,reject) => {
      timer = setTimeout(() => {controller.abort(); reject(Error('Timeout'));},12000);
    });
    const scenes = await Promise.race([arena(controller.signal),deadline]);
    if (!scenes.length) return useLocal('No active public scenes available',true);
    library = scenes;
    const chosen = new URLSearchParams(location.search).get('scene');
    const exact=scenes.find(s=>s.id===chosen);
    displayScene(exact || shuffled(scenes).find(s=>s.pool.length>=2) || scenes[0],scenes);
    $('linkWarning').hidden=!chosen || !!exact;
    connectVideo();
  } catch (error) {
    useLocal('Check your connection and config.js',true);
  } finally { clearTimeout(timer); }
}
let videoGeneration = 0;
function connectVideo() {

  local.hidden = true;
  $('youtube').hidden = $('credit').hidden = $('fallback').hidden = false;
  $('credit').hidden = false;
  show('Connecting to YouTube…');
  message = preview ? 'Muted preview · Two active scores are needed for a duel.' : 'YouTube · Original sound muted';
  loadingTimer = setTimeout(() => useLocal('YouTube timed out'), 15000);
  const generation = ++videoGeneration;
  window.onYouTubeIframeAPIReady = () => {
    if (!online || generation!==videoGeneration || yt) return;
    yt = new YT.Player('youtube', {
      width:'100%', height:'100%', videoId:activeScene.youtube_video_id,
      playerVars:{cc_load_policy: 0, controls:0, modestbranding:1, rel:0, disablekb:1, playsinline:1,
                  origin:location.origin, start:offset, end:offset+limit, mute:1},
      events:{
        onReady(e) {
          if (generation!==videoGeneration || !online) return;
          clearTimeout(loadingTimer);
          e.target.mute();
          const duration = e.target.getDuration();
          if (duration > 0 && duration-offset<1) return useLocal('Less than one second remains at this start time',true);
          if (duration > 0) limit = Math.min(limit, Math.floor(duration-offset));
          ytReady = true;
          enable();
        },
        onStateChange(e) {
          if (generation!==videoGeneration || !online || !ytReady) return;
          if (e.data === 1) { e.target.mute(); onPlaying(); }
          if (e.data === 2) onPause();
          if (e.data === 3) buffering();
          if (e.data === 0) stop(true);
        },
        onAutoplayBlocked() { if (generation===videoGeneration && online && wanted) blocked(); },
        onError(e) { if (generation===videoGeneration && online) useLocal('YouTube error ' + e.data); }
      }
    });
  };
  if (window.YT?.Player) return window.onYouTubeIframeAPIReady();
  const api = document.createElement('script');
  api.src = 'https://www.youtube.com/iframe_api';
  api.onerror = () => { if (generation===videoGeneration && online) useLocal('YouTube unavailable'); };
  document.head.append(api);
}

// Keep the same anonymous session across reloads. The unique indexes in
// Postgres are authoritative. Local history only helps choose unseen pairs.
let db, library = [], pair = [], winner = -1, rating = 0, sending = false;
let poll, round = 0, revealed = false;
let viewer = 'guest', guestReveal = false, receiptClient;
function guestReader() {
  // Guest receipts must still be polled anonymously after signing in.
  return receiptClient ||= window.supabase.createClient(projectURL, publicKey, {
    auth:{storageKey:'moon-stage-receipts',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
}
function identityChanged(uid) {
  studio.identify(uid);
  uploads.identify(uid);
  sceneSubmissions.identify(uid);
  viewer = uid || 'guest';
  if (revealed && guestReveal) {
    critiques.changeUser(uid);
    return;
  }
  // Discard previous account results without touching the running video clock.
  if (pair.length && (revealed || sending || seen(pair))) {
    clearRound();
    setTimeout(openBallot,0);
  }
}
const winners = [...document.querySelectorAll('.winners button')];
const say = text => { $('feedback').textContent = text; };
function fingerprint() {
  const key = 'moon-stage.session.v1';
  let value = localStorage.getItem(key);
  if (!/^[a-f0-9]{32}$/.test(value || '')) {
    value = [...crypto.getRandomValues(new Uint8Array(16))]
      .map(b => b.toString(16).padStart(2,'0')).join('');
    localStorage.setItem(key,value);
  }
  return value;
}
function historyKey(p) {
  return 'moon-stage.voted.' + projectURL + '.' + p.map(t=>t.id).sort().join('.');
}
function receiptOwner(p) {
  try {
    const receipt = localStorage.getItem(historyKey(p));
    return receipt==='1' ? 'guest' : receipt;
  } catch { return null; }
}
function seen(p) { return !!receiptOwner(p); }
// Try random pairs lazily. A 1,000-score scene used to allocate 499,500 pairs.
function pickPair(scene,allowReplay=false) {
  const pool=shuffled(scene.pool);
  let fallback;
  for(let i=0;i<pool.length-1;i++) {
    for(let j=i+1;j<pool.length;j++) {
      const candidate=[pool[i],pool[j]];
      fallback ||= candidate;
      if(!seen(candidate)) return candidate;
    }
  }
  return allowReplay ? fallback : null;
}
function element(tag, text, cls) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
for (let i=1; i<=5; i++) {
  const star = element('button','☆');
  star.setAttribute('aria-label', i + (i===1?' star':' stars'));
  star.onclick = () => { rating = rating===i ? 0 : i; updateBallot(); };
  $('stars').append(star);
}
winners.forEach((button,i) => button.onclick = () => {
  winner = i;
  updateBallot();
});
function updateBallot() {
  winners.forEach((button,i) => {
    button.disabled = sending;
    button.setAttribute('aria-pressed',String(winner===i));
  });
  [...$('stars').children].forEach((button,i) => {
    button.disabled = sending;
    button.textContent = i<rating ? '★' : '☆';
    button.classList.toggle('lit',i<rating);
    button.setAttribute('aria-pressed',String(rating===i+1));
  });
  $('ratingLabel').textContent = rating ? 'Winner rating · '+rating+'/5 · Tap again to clear' : 'Rate the winner (optional)';
  $('submitVote').disabled = sending || winner<0 || !ready || !online;
  $('submitVote').textContent = sending ? 'Saving…' : 'Submit vote';
}
function clearRound() {
  guestReveal = false;
  critiques.reset();
  round++;
  clearInterval(poll);
  winner=-1; rating=0; sending=revealed=false;
  $('savedResult').hidden = $('skipVoted').hidden = $('ballot').hidden = $('result').hidden = $('credits').hidden = true;
  $('credits').open = false;
  for (const id of ['music','identities','leftPct','rightPct','total']) $(id).replaceChildren();
  $('share').style.width = '0%';
  say('');
  updateBallot();
}
function openBallot() {
  if (preview || !online || !activeScene || !ready || revealed) return;
  const voted=seen(pair);
  $('savedResult').hidden=!voted || receiptOwner(pair)!==viewer;
  if (voted) {
    $('ballot').hidden = true;
    $('skipVoted').hidden = false;
    say('This browser has already voted on this pair.');
    return;
  }
  $('ballot').hidden = false;
  updateBallot();

}
function tally(counts) {
  const total = counts.a + counts.b;
  const a = Math.round(100 * counts.a / total);
  $('leftPct').textContent = 'Score A · '+a+'%';
  $('rightPct').textContent = 'Score B · '+(100-a)+'%';
  $('share').style.width = a+'%';
  $('total').textContent = 'Community split · '+total+(total===1?' vote':' votes');
}
function reveal(data, args) {
  const current = round;
  $('savedResult').hidden=$('skipVoted').hidden=true;
  revealed = true;
  guestReveal = viewer==='guest';
  $('ballot').hidden = true;
  $('identities').replaceChildren();
  data.scores.forEach((score,i) => {
    const picked = score.id===data.winner;
    const card = element('article','','identity'+(picked?' pick':''));
    const raw = score.kind==='raw';
    card.append(element('div','Score '+('AB'[i])+(picked?' · Your pick':''),'label'),
      element('h2',score.title),element('p',score.composer),
      element('span',raw?'HUMAN · RAW':'AI-ASSISTED','badge '+(raw?'raw':'ai')));
    $('identities').append(card);
  });
  musicCredits(data.scores);
  $('credits').hidden = false;
  $('result').hidden = false;
  tally(data.counts);
  say(!data.saved ? 'You already voted on this pair. Your original vote stands.'
    : rating && !data.rated ? 'Vote saved. Your previous rating for this score was kept.'
    : data.rated ? 'Vote and rating saved.' : 'Vote saved.');
  $('result').focus({preventScroll:true});
  $('result').scrollIntoView({block:'nearest'});
  critiques.open(db,args,guestReveal ? null : viewer);
  // Refresh only after voting. The server checks the receipt on every read.
  poll = setInterval(async () => {
    if (document.hidden || current!==round) return;
    try {
      const reader = guestReveal && viewer!=='guest' ? guestReader() : db;
      const {data:latest,error} = await reader.rpc('moon_duel',args).abortSignal(AbortSignal.timeout(9000));
      if (current!==round) return;
      if (!error && latest) tally(latest.counts);
      else $('total').textContent = 'Last confirmed split · Refresh pending';
    } catch { /* Retain the last confirmed split. */ }
  },15000);
}
async function submit(refresh=false) {
  if (preview || sending || revealed || !ready || !online || !activeScene || (!refresh && winner<0)) return;
  let session;
  try { session = fingerprint(); }
  catch { say('Allow site storage in this browser to vote.'); return; }
  const current = round;
  const args = {p_scene:activeScene.id,p_a:pair[0].id,p_b:pair[1].id,p_session:session};
  sending = true;
  updateBallot();
  say(refresh?'Checking your saved vote…':'Saving your vote…');
  try {
    const payload = refresh ? args : {...args,p_winner:pair[winner].id,p_stars:rating||null};
    const {data,error} = await db.rpc('moon_duel',payload).abortSignal(AbortSignal.timeout(15000));
    if (current!==round) return;
    if (error) throw error;
    if (data?.scores?.length!==2 || data.scores.some((t,i)=>t.id!==pair[i].id)) throw Error('Unexpected result');
    try { localStorage.setItem(historyKey(pair),viewer); } catch { /* Server already saved it. */ }
    reveal(data,args);
  } catch (error) {
    if (current!==round) return;
    say(error?.code==='PGRST202' ? 'Run step7_duels.sql in Supabase before voting.'
      : error?.code==='42501' ? 'No vote confirmed. This pair may require sign-in or be unavailable.'
      : 'Could not confirm the vote. Check your connection and retry safely.');
  } finally {
    if (current===round) { sending=false; updateBallot(); }
  }
}
$('savedResult').onclick = () => submit(true);
$('submitVote').onclick = () => submit();
$('skipVoted').onclick = $('next').onclick = () => {
  const alternatives=shuffled(library.filter(scene=>scene.id!==activeScene.id));
  for(const scene of [...alternatives,activeScene]) {
    const fresh=pickPair(scene);
    if(fresh) return switchScene(scene,fresh);
  }
  say('You have voted on all available pairs. Check back for new scenes.');
};
function switchScene(scene, nextPair) {
  clearTimeout(loadingTimer);
  local.pause();
  local.hidden=true;
  $('retry').hidden=true;
  clearRound();
  online = ready = ytReady = initialized = dragging = finished = false;
  pending = null;
  transport(false);
  silence();
  if (yt?.destroy) yt.destroy();
  yt=null;
  document.querySelector('.frame iframe')?.remove();
  $('youtube')?.remove();
  const mount = document.createElement('div');
  mount.id='youtube';
  local.before(mount);
  online=true;
  play.disabled = seek.disabled = true;
  selected=0; mix();
  $('films').replaceChildren();
  displayScene(scene, library, nextPair);
  history.replaceState(null,'','?scene='+scene.id);
  connectVideo();
  $('title').scrollIntoView({block:'start'});
};

boot();

