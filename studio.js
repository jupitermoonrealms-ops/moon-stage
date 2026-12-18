'use strict';

const studio = (() => {
  const get = id => document.getElementById(id);
  const modal=get('studioDialog'), list=get('studioList'), tabs=get('studioTabs');
  const notice=get('studioStatus'), admin=get('adminButton'), pager=get('studioPager');
  const titles={vault:'Private Vault',mine:'My Scores',credits:'Users / Credits',media:'Scenes & Scores',notes:'Critiques'};
  const empty={vault:'No private scenes yet. Choose Submit a Scene to save a draft.',
    mine:'No scores submitted yet.',credits:'No credit links submitted.',media:'No scenes or scores.',notes:'No critiques yet.'};
  let client, refresh, uid, section, offset=0, revision=0, busy=false, checkId=0;
  function node(tag,text,cls) {
    const n=document.createElement(tag);
    n.textContent=text;
    if (cls) n.className=cls;
    return n;
  }
  function button(label,handler) {
    const b=node('button',label);
    b.type='button';
    b.onclick=handler;
    return b;
  }
  async function rpc(name,args={}) {
    const {data,error}=await client.rpc(name,args).abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data;
  }
  async function privileges() {
    if (!uid) return;
    const id=++checkId;
    let allowed=false;
    try { allowed=(await rpc('is_admin'))===true; } catch {}
    if(id!==checkId) return;
    admin.hidden=!allowed;
    if(!allowed && modal.open && ['credits','media','notes'].includes(section)) modal.close();
  }
  function clear() {
    revision++;
    busy=false;
    list.replaceChildren();
    notice.textContent='';
    pager.hidden=true;
    get('studioClose').disabled=false;
  }
  function identify(id) {
    uid=id;
    checkId++;
    admin.hidden=true;
    get('myStudio').hidden=!id;
    if(modal.open) modal.close();
    clear();
    if(id) setTimeout(privileges,0);
  }
  function reference(parent,label,url,local=false) {
    if(!url) return;
    try {
      const u=new URL(url,location.href);
      if(!/^https?:/.test(u.protocol) || (!local && !/^https?:\/\//i.test(url))) return;
      const a=node('a',label+' ↗');
      a.href=u.href;
      a.target='_blank';
      a.rel='noopener noreferrer';
      parent.append(a);
    } catch {}
  }
  const date=value=>new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  function card(row) {
    const item=node('article','','studioItem'), info=node('div','','studioInfo'), actions=node('div','','studioActions');
    item.append(info,actions);
    function heading(label,title,meta) {
      info.append(node('small',label,'studioLabel'),node('h3',title),node('p',meta));
    }
    function action(label,name,value=true,question='') {
      const b=button(label,()=>{
        if(busy || (question && !confirm(question))) return;
        save(row,name,value);
      });
      if(name==='delete_draft') b.className='removeDraft';
      actions.append(b);
      return b;
    }
    if(section==='vault') {
      heading(row.is_active?'Private draft':'Hidden by moderator',row.title,
        row.duration_seconds+'s · Starts at '+row.start_seconds+'s · '+date(row.created_at));
      reference(info,'Watch on YouTube','https://www.youtube.com/watch?v='+row.youtube_video_id+'&t='+row.start_seconds+'s');
      if(row.is_active) action('Publish','publish',true,'Publish “'+row.title+'” to the Public Arena? Anyone can view it. This cannot be reversed here.');
      action('Delete draft','delete_draft',true,'Permanently delete “'+row.title+'” from your vault? This cannot be undone.');
    } else if(section==='mine') {
      heading(!row.is_active?'Score hidden':row.available?'Active':'Scene unavailable',row.title,
        (row.scene || 'Unavailable scene')+' · '+date(row.created_at));
    } else if(section==='credits') {
      heading(row.is_verified_credit?'Verified Credit':'Unverified',row.display_name,row.role+' · '+row.verified_credits_url);
      reference(info,'Review credits',row.verified_credits_url);
      action(row.is_verified_credit?'Revoke':'Verify','credit',!row.is_verified_credit);
    } else if(section==='media') {
      const film=row.kind==='scene';
      heading([film?'Scene':'Score',row.visibility==='private_vault'?'Private Vault':'Public Arena',
        !row.is_active?'Hidden':!row.available?'Parent scene hidden':'Active'].join(' · '),
        row.title,[row.scene,row.artist,date(row.created_at)].filter(Boolean).join(' · '));
      if(film) reference(info,'YouTube','https://www.youtube.com/watch?v='+row.video);
      else reference(info,'Listen',row.audio,true);
      action(row.is_active?'Hide':'Restore',row.kind,!row.is_active);
    } else {
      heading((row.is_hidden?'Hidden · ':'')+date(row.created_at),row.display_name,row.scene+' · '+row.title);
      info.append(node('p',row.body,'studioQuote'));
      action(row.is_hidden?'Restore':'Hide','critique',!row.is_hidden);
    }
    return item;
  }
  function failure(error) {
    if(error?.code==='42501') {
      admin.hidden=true;
      list.replaceChildren();
      pager.hidden=true;
      return 'Access denied. Check your account permissions.';
    }
    if(error?.code==='P0002') return 'This item changed or is unavailable. Publishing requires Filmmaker or Both. Refresh to check.';
    if(error?.code==='PGRST202') return 'Run step12_admin.sql in your Supabase project.';
    return 'Request could not be confirmed. Refresh before trying again.';
  }
  async function load(key=section,start=0,message='') {
    if(!uid || busy || !modal.open) return;
    const token=++revision;
    section=key;
    offset=start;
    tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.key===key)));
    list.replaceChildren();
    pager.hidden=true;
    notice.textContent='Loading…';
    try {
      const rows=await rpc('moon_studio',{section:key,skip_rows:start});
      if(token!==revision) return;
      if(!rows.length && start) return load(key,start-25,message);
      list.replaceChildren(...rows.slice(0,25).map(card));
      notice.textContent=[message,!rows.length?empty[key]:''].filter(Boolean).join(' ');
      pager.hidden=!start && rows.length<=25;
      get('studioPrev').disabled=!start;
      get('studioNext').disabled=rows.length<=25;
      get('studioPage').textContent='Page '+(1+start/25);
      if(!message) list.scrollTop=0;
    } catch(error) { if(token===revision) notice.textContent=failure(error); }
  }
  async function save(row,name,value) {
    const token=++revision;
    busy=true;
    const buttons=[...modal.querySelectorAll('button:enabled')];
    buttons.forEach(b=>b.disabled=true);
    notice.textContent='Saving…';
    let message;
    try {
      await rpc('moon_manage',{action_name:name,item_id:row.id,desired:value,reviewed_url:row.verified_credits_url||null});
      if(token!==revision) return;
      message=({publish:'Published to the Public Arena.',delete_draft:'Draft deleted.',credit:value?'Credit verified.':'Verification removed.',
        critique:value?'Critique hidden.':'Critique restored.'})[name] || (value?'Restored.':'Hidden.');
      if(['publish','scene','score'].includes(name)) {
        try { await refresh(); } catch { message+=' Reload to refresh the arena.'; }
      } else if(['critique','credit'].includes(name) && !get('critiques').hidden) get('refreshNotes').click();
    } catch(error) { if(token===revision) notice.textContent=failure(error); }
    finally {
      if(token===revision) {
        busy=false;
        buttons.forEach(b=>b.disabled=false);
        if(message) load(section,offset,message);
      }
    }
  }
  function open(moderate) {
    if(!uid || (moderate && admin.hidden)) return;
    get('userMenu').hidden=true;
    get('userButton').setAttribute('aria-expanded','false');
    get('studioTitle').textContent=moderate?'Admin':'My Studio';
    const keys=moderate?['credits','media','notes']:['vault','mine'];
    tabs.replaceChildren(...keys.map(key=>{
      const b=button(titles[key],()=>load(key));
      b.dataset.key=key;
      return b;
    }));
    modal.showModal();
    load(keys[0]);
  }
  modal.oncancel=e=>{if(busy)e.preventDefault();};
  modal.onclose=clear;
  get('studioClose').onclick=()=>modal.close();
  get('myStudio').onclick=()=>open(false);
  admin.onclick=()=>open(true);
  get('studioPrev').onclick=()=>load(section,offset-25);
  get('studioNext').onclick=()=>load(section,offset+25);
  get('studioRefresh').onclick=()=>load(section,offset);
  get('userButton').addEventListener('click',()=>{if(!get('userMenu').hidden) privileges();});
  return {identify,connect(db,onChange){client=db;refresh=onChange;}};
})();
