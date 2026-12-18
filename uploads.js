'use strict';

// The original file name never enters an object key, multipart field or score row.
const uploads = (() => {
  const by = id => document.getElementById(id);
  const dialog = by('scoreDialog'), form = by('scoreForm'), fields = by('scoreFields');
  const scene = by('scoreScene'), status = by('scoreStatus'), progress = by('scoreProgress');
  const file = by('scoreFile'), close = by('closeScore');
  const types = {mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav'};
  const limit = 10 * 1024 * 1024;
  let client, uid, selectedScene, onPublished, revision = 0;
  let busy = false, awaitingLogin = false, pending = null, transport = null;
  function tell(message, error=false) {
    status.textContent = message;
    status.classList.toggle('error',error);
    if (dialog.open) status.scrollIntoView({block:'nearest'});
  }
  function lock(value) {
    busy = close.disabled = fields.disabled = value;
    if (!value) progress.hidden = true;
  }
  function reset() {
    revision++;
    lock(false);
    pending=null;
    form.reset();
    scene.replaceChildren();
    by('scoreProfile').hidden = by('retryScore').hidden = by('scoreDone').hidden = form.hidden = true;
    tell('');
  }
  function identify(id) {
    if (uid===id) return;
    uid=id;
    if (dialog.open) {
      transport?.abort();
      dialog.close();
      reset();
    }
    if (uid && awaitingLogin) {
      awaitingLogin=false;
      setTimeout(()=>{ if(uid===id && !dialog.open) open(); },0);
    }
  }
  function connect(db,getScene,refresh) {
    client=db;
    selectedScene=getScene;
    onPublished=refresh;
  }
  by('submitScore').onclick = () => {
    if (uid && client) return open();
    awaitingLogin=!!client;
    by('enter').click();
    if (client) by('notice').textContent='Sign in as a composer to submit a score.';
  };
  by('accountDialog').addEventListener('close',()=>{awaitingLogin=false;});
  by('scoreProfile').onclick=()=>{dialog.close();by('editProfile').click();};
  by('retryScore').onclick=()=>open();
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=reset;
  close.onclick=by('scoreDone').onclick=()=>dialog.close();

  async function open() {
    reset();
    const ticket=revision;
    if (!dialog.open) dialog.showModal();
    tell('Loading your profile and scenes…');
    try {
      const signal=AbortSignal.timeout(15000);
      const [who,films]=await Promise.all([
        client.from('profiles').select('display_name,role,is_verified_credit').eq('id',uid).abortSignal(signal).single(),
        client.from('scenes').select('id,title,duration_seconds,pitch_access,start_seconds')
          .eq('visibility','public_arena').order('title').abortSignal(signal)
      ]);
      if (revision!==ticket) return;
      if (who.error || films.error || !who.data) throw Error();
      if (!['composer','both'].includes(who.data.role)) {
        tell('Choose Composer or Both in your profile before submitting music.');
        by('scoreProfile').hidden=false;
        return;
      }
      by('scoreArtist').value=who.data.display_name;
      for (const film of films.data) {
        const reason = film.pitch_access==='invite_only' ? 'Invitation required'
          : film.pitch_access==='verified_only' && !who.data.is_verified_credit ? 'Verified credit required' : '';
        const option = new Option(film.title+' · '+film.duration_seconds+'s'+(film.start_seconds?' from '+film.start_seconds+'s':'')+(reason?' · '+reason:''),film.id);
        option.disabled=!!reason;
        scene.add(option);
      }
      const eligible = [...scene.options].filter(o=>!o.disabled);
      if (!eligible.length) {
        tell('No public scenes currently accept submissions from this profile.');
        by('retryScore').hidden=false;
        return;
      }
      scene.value=(eligible.find(o=>o.value===selectedScene())||eligible[0]).value;
      tell('');
      form.hidden=false;
      dialog.scrollTop=0;
      scene.focus({preventScroll:true});
    } catch {
      if (ticket!==revision) return;
      tell('Could not load your profile or scenes. Check your connection.',true);
      by('retryScore').hidden=false;
    }
  }

  // The SDK supplies authentication and constructs the upload request. Use
  // XHR for this binary POST only so progress represents actual bytes sent.
  function fetchWithProgress(input,init={}) {
    if (!pending || String(input)!==pending.endpoint || init.method!=='POST') return fetch(input,init);
    return new Promise((resolve,reject)=>{
      const xhr=transport=new XMLHttpRequest();
      xhr.open('POST',String(input));
      xhr.timeout=120000;
      new Headers(init.headers).forEach((v,k)=>xhr.setRequestHeader(k,v));
      xhr.upload.onprogress=e=>{
        if (!e.lengthComputable || transport!==xhr) return;
        progress.value=Math.floor(100*e.loaded/e.total);
        tell(progress.value===100?'Confirming upload…':'Uploading audio · '+progress.value+'%');
      };
      xhr.onload=()=>resolve(new Response(xhr.responseText,{status:xhr.status,statusText:xhr.statusText,
          headers:{'content-type':xhr.getResponseHeader('content-type')||'application/json'}}));
      xhr.onerror=xhr.onabort=xhr.ontimeout=()=>reject(Error('Upload interrupted'));
      xhr.onloadend=()=>{ if(transport===xhr)transport=null; };
      xhr.send(init.body);
    });
  }
  class AudioCheckError extends Error {}
  function audioMessage(error) {
    return error instanceof AudioCheckError ? error.message : 'Unable to check the audio. Try another file in a secure browser window.';
  }
  function validate(f) {
    const ext=f?.name.split('.').pop().toLowerCase();
    if (!f || !/\.(mp3|ogg|wav)$/i.test(f.name)) throw new AudioCheckError('Choose an MP3, OGG or WAV file.');
    if (!f.size || f.size>limit) throw new AudioCheckError('Choose a nonempty file of 10 MB or less.');
    const mime=f.type.toLowerCase();
    if (mime && ![types[ext],'application/octet-stream',
        ...({mp3:['audio/mp3'],wav:['audio/x-wav','audio/wave','audio/vnd.wave'],ogg:['application/ogg','audio/x-ogg']})[ext]].includes(mime))
      throw new AudioCheckError('The audio type does not match its file extension.');
    return ext;
  }
  file.onchange=()=>{
    tell('');
    if (file.files.length) {
      try { validate(file.files[0]); } catch(e) { file.value=''; tell(audioMessage(e),true); }
    }
  };
  async function audioBytes(f,ext) {
    const bytes=await f.arrayBuffer(), h=new Uint8Array(bytes);
    const tag=String.fromCharCode(...h.slice(0,12));
    const valid=ext==='wav'?tag.startsWith('RIFF') && tag.slice(8)==='WAVE'
      :ext==='ogg'?tag.startsWith('OggS')
      :tag.startsWith('ID3') || (h[0]===255 && (h[1]&0xe6)===0xe2);
    if (!valid) throw new AudioCheckError('The file header does not match this audio format.');
    const probe=new Audio(), url=URL.createObjectURL(f);
    try {
      await new Promise((resolve,reject)=>{
        const fail=()=>reject(new AudioCheckError('This browser could not play the file. Try a different export.'));
        const timer=setTimeout(fail,12000);
        probe.onloadedmetadata=()=>{clearTimeout(timer); if(probe.duration>=1)resolve();else fail();};
        probe.onerror=()=>{clearTimeout(timer);fail();};
        probe.preload='metadata';
        probe.src=url;
      });
    } finally { probe.removeAttribute('src'); URL.revokeObjectURL(url); }
    return bytes;
  }
  async function lookup(job) {
    const {data,error}=await client.from('scores').select('id,scene_id,audio_url,is_active')
      .eq('audio_url',job.row.audio_url).limit(1).abortSignal(AbortSignal.timeout(10000));
    if(error) throw Error('Unable to check publication.');
    return data[0];
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if (!uid || busy || !form.reportValidity()) return;
    const ticket=revision, user=uid;
    const artist=by('scoreArtist').value.trim(), title=by('scoreTitle').value.trim();
    const kind=form.elements.creation.value;
    if (!artist || !title || !kind) return tell('Enter a title, composer name and creation type.',true);
    const f=file.files[0];
    let job, bucket, step='check';
    try {
      const ext=validate(f);
      lock(true);
      tell('Checking audio…');
      const bytes=await audioBytes(f,ext);
      if (revision!==ticket) return;
      const name=crypto.randomUUID()+'.'+ext;
      bucket=client.storage.from('scores');
      const url=bucket.getPublicUrl(name).data.publicUrl;
      job=pending={name,endpoint:url.replace('/object/public/','/object/'),row:{
        scene_id:scene.value,composer_id:user,composer_display_name:artist,title,
        audio_url:url,creation_type:kind,license_type:by('scoreLicense').value,
        attribution_text:by('scoreCredit').value.trim()||null,is_active:true
      }};
      step='upload';
      progress.hidden=false;
      progress.removeAttribute('value');
      tell('Uploading audio…');
      const stored=await bucket.upload(name,bytes,{contentType:types[ext],upsert:false,cacheControl:'3600'});
      if (revision!==ticket) return;
      if (stored.error) throw stored.error;
      step='save';
      progress.value=100;
      tell('Saving score…');
      const {error}=await client.from('scores').insert(job.row).abortSignal(AbortSignal.timeout(20000));
      if (error) throw error;
      step='saved';
      if (revision!==ticket) return;
      complete(job);
    } catch(error) {
      if (revision!==ticket) return;
      if (step==='check') return tell(audioMessage(error),true);
      if (step==='saved') return tell('Score saved. Refresh the arena to hear it.');
      if (step==='upload' && error?.statusCode) {
        return tell('Upload rejected. Check the scores bucket, your profile role and the Step 10 policies.',true);
      }
      // A timeout can occur after commit. Never delete a file referenced by a score.
      tell('Checking whether the score was saved…');
      try {
        const existing=await lookup(job);
        if (revision!==ticket) return;
        if (existing) return complete(job);
        const removed=await bucket.remove([job.name]);
        if (removed.error || !removed.data?.length) throw Error();
        if (revision===ticket) tell('The score was not saved. The unused upload was removed. Check the scene permissions and try again.',true);
      } catch {
        if (revision===ticket) tell('Could not confirm publication. Check Storage and scores before retrying. File: '+job.name,true);
      }
    } finally {
      if (revision===ticket) { pending=null;lock(false); }
    }
  };
  function complete(job) {
    const title=job.row.title;
    form.hidden=true;
    form.reset();
    by('scoreDone').hidden=false;
    tell('“'+title+'” was saved and is now active. Your current duel has not changed.');
    onPublished();
  }
  function addScene(film) {
    if (![...scene.options].some(o=>o.value===film.id))
      scene.add(new Option(film.title+' · '+film.duration_seconds+'s',film.id));
  }
  return {connect,identify,fetchWithProgress,addScene};
})();
