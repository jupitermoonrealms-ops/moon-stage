'use strict';

// Validate the exact host and video path, never an arbitrary URL substring.
function youtubeID(input) {
  const text = input.trim(), id = /^[A-Za-z0-9_-]{11}$/;
  if (id.test(text)) return text;
  if (/[\s\\]/.test(text)) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://'+text);
    if (url.username || url.password || url.port) return '';
    const host = url.hostname.replace(/^www\./,'');
    const path = url.pathname.replace(/\/$/,'');
    let value = '';
    if (host==='youtu.be') value = path.slice(1);
    else if (['youtube.com','m.youtube.com','music.youtube.com','youtube-nocookie.com'].includes(host)) {
      if (path==='/watch' && url.searchParams.getAll('v').length===1) value=url.searchParams.get('v');
      else value=path.match(/^\/(?:embed|shorts|live|v)\/([^/]+)$/)?.[1] || '';
    }
    return id.test(value) ? value : '';
  } catch { return ''; }
}

const sceneSubmissions = (() => {
  const get = id => document.getElementById(id);
  const modal=get('sceneDialog'), form=get('sceneForm'), fields=get('sceneFields');
  const video=get('sceneVideo'), start=get('sceneStart'), duration=get('sceneDuration');
  const close=get('closeScene'), status=get('sceneStatus'), vault=get('vaultScenes');
  let db, uid, publish, version=0, busy=false, loginPending=false;
  function say(text, bad=false) {
    status.textContent=text;
    status.classList.toggle('error',bad);
    if (text && modal.open) status.scrollIntoView({block:'nearest'});
  }
  function lock(value) { busy=fields.disabled=close.disabled=value; }
  function reset() {
    version++;
    lock(false);
    form.reset();
    form.hidden=vault.hidden=get('sceneProfile').hidden=get('sceneDone').hidden=get('retryScene').hidden=true;
    vault.open=false;
    get('vaultList').replaceChildren();
    say('');
    sync();
  }
  function sync() {
    const isPublic=form.elements.visibility.value==='public_arena';
    get('visibilityHint').textContent=isPublic
      ? 'Visible to everyone immediately. Blind duels begin when two scores are available.'
      : 'Visible to you and Moon Stage admins only. YouTube privacy settings are unchanged.';
    get('saveScene').textContent=isPublic?'Publish to Public Arena':'Save to Private Vault';
    const required=get('sceneLicense').value==='CC-BY 4.0';
    get('sceneAttribution').required=required;
    get('creditLabel').textContent=required?'Attribution (required)':'Attribution (optional)';
    const id=youtubeID(video.value);
    const hint=get('idHint');
    hint.classList.toggle('error',!!video.value && !id);
    hint.textContent=id ? 'Video ID: '+id+' · Timing uses the fields below.'
      : video.value ? 'Enter a YouTube URL or an 11-character video ID.' : 'Choose a video that allows embedding.';
    video.setCustomValidity(id || !video.value ? '' : 'Check the video ID or link.');
    duration.setCustomValidity(Number(start.value)+Number(duration.value)>2147483647?'Choose a shorter time range.':'');
    for (const key of ['sceneTitle','sceneDirector','sceneAttribution']) {
      const field=get(key);
      field.setCustomValidity(field.required && !field.value.trim() ? 'Enter a value.' : '');
    }
  }
  form.oninput=sync;
  form.onchange=sync;
  async function open() {
    reset();
    const ticket=version;
    if (!modal.open) modal.showModal();
    say('Loading profile…');
    try {
      const {data,error}=await db.from('profiles').select('display_name,role').eq('id',uid)
        .abortSignal(AbortSignal.timeout(12000)).single();
      if (ticket!==version) return;
      if (error || !data) throw Error();
      vault.hidden=false;
      if (!['filmmaker','both'].includes(data.role)) {
        say('Choose Filmmaker or Both in your profile before submitting a scene.');
        get('sceneProfile').hidden=false;
        return;
      }
      get('sceneDirector').value=data.display_name;
      sync();
      say('');
      form.hidden=false;
      modal.scrollTop=0;
      get('sceneTitle').focus({preventScroll:true});
    } catch {
      if (ticket!==version) return;
      say('Unable to load your profile. Check your connection.',true);
      get('retryScene').hidden=false;
    }
  }
  vault.ontoggle=async () => {
    if (!uid || !vault.open) return;
    const ticket=version, list=get('vaultList');
    list.textContent='Loading…';
    try {
      const {data,error}=await db.from('scenes').select('title,start_seconds,duration_seconds')
        .eq('filmmaker_id',uid).eq('visibility','private_vault').order('created_at',{ascending:false})
        .abortSignal(AbortSignal.timeout(12000));
      if (ticket!==version) return;
      if (error) throw Error();
      list.replaceChildren();
      if (!data.length) list.textContent='No private scenes saved yet.';
      for (const row of data) {
        const item=document.createElement('li');
        item.textContent=row.title+' · '+row.duration_seconds+'s from '+row.start_seconds+'s';
        list.append(item);
      }
    } catch { if(ticket===version) list.textContent='Could not load your private scenes.'; }
  };
  get('submitScene').onclick=()=>{
    if (uid && db) return open();
    loginPending=!!db;
    get('enter').click();
    if (db) get('notice').textContent='Sign in as a filmmaker to submit a scene.';
  };
  get('accountDialog').addEventListener('close',()=>{loginPending=false;});
  function identify(id) {
    if (uid===id) return;
    uid=id;
    if (modal.open) { modal.close(); reset(); }
    if (uid && loginPending) {
      loginPending=false;
      setTimeout(()=>{if(uid===id && !modal.open) open();},0);
    }
  }
  close.onclick=get('sceneDone').onclick=()=>modal.close();
  modal.oncancel=e=>{if(busy)e.preventDefault();};
  modal.onclose=reset;
  get('sceneProfile').onclick=()=>{ modal.close(); get('editProfile').click(); };
  get('retryScene').onclick=open;

  form.onsubmit=async event=>{
    event.preventDefault();
    sync();
    if (!uid || busy || !form.reportValidity()) return;
    const ticket=version;
    const row={
      filmmaker_id:uid, title:get('sceneTitle').value.trim(),
      director_name:get('sceneDirector').value.trim(),
      youtube_video_id:youtubeID(video.value),
      duration_seconds:Number(duration.value), start_seconds:Number(start.value || 0),
      mood_notes:get('sceneNotes').value.trim() || null,
      license_type:get('sceneLicense').value,
      attribution_text:get('sceneAttribution').value.trim() || null,
      visibility:form.elements.visibility.value
    };
    lock(true);
    say('Saving scene…');
    try {
      const {data,error}=await db.from('scenes').insert(row).select('id').abortSignal(AbortSignal.timeout(20000)).single();
      if (ticket!==version) return;
      if (error || !data?.id) throw error;
      form.hidden=true;
      get('sceneDone').hidden=false;
      vault.open=false;
      get('vaultList').replaceChildren();
      if (row.visibility==='public_arena') {
        say('“'+row.title+'” is public and ready for score submissions.');
        publish({...row,id:data.id,pitch_access:'all',pool:[]});
      } else say('“'+row.title+'” was saved to your Private Vault.');
    } catch (err) {
      if (ticket!==version) return;
      if (form.hidden) say('Saved. Refresh the page to update navigation.');
      else say(err?.code==='42501' ? 'Check your profile role and Step 11 database policies.'
        : ['PGRST204','42703'].includes(err?.code) ? 'Run step11_scenes.sql in your Supabase project.'
        : 'Could not confirm the save. Check your vault or the arena before trying again.',true);
    } finally { if (ticket===version) lock(false); }
  };
  return {identify,connect(client,onPublished){db=client;publish=onPublished;}};
})();
