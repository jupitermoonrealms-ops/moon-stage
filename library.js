'use strict';

// Only public scene fields and the size of the playable pool go into the browser.
const sceneBrowser = (() => {
  const get=id=>document.getElementById(id);
  const dialog=get('libraryDialog'), films=get('films'), search=get('sceneSearch');
  const filter=get('sceneFilter'), browse=get('browseScenes'), share=get('copyScene');
  const feedback=get('copyFeedback'), manual=get('manualLink');
  let selected='', entries=[], timer, revision=0;
  const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const duration=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  function direct(id) {
    const url=new URL(location.href);
    url.search='';
    url.hash='';
    url.searchParams.set('scene',id);
    return url.href;
  }
  function label(text,cls) {
    const node=document.createElement('span');
    node.textContent=text;
    node.className=cls;
    return node;
  }
  function apply() {
    const words=normalize(search.value.trim()).split(/\s+/);
    let count=0;
    for(const entry of entries) {
      const show=(!filter.value || filter.value===entry.status) && words.every(w=>entry.index.includes(w));
      entry.node.hidden=!show;
      if(show) count++;
    }
    get('libraryCount').textContent=count+' of '+entries.length+(entries.length===1?' scene':' scenes');
    get('libraryEmpty').hidden=!!count;
    get('resetFilters').disabled=!filter.value && !search.value;
    films.scrollTop=0;
  }
  function resetShare() {
    revision++;
    clearTimeout(timer);
    feedback.textContent='';
    manual.hidden=true;
    manual.value='';
    share.disabled=false;
  }
  function select(id) {
    resetShare();
    selected=id || '';
    share.hidden=!selected;
    get('linkWarning').hidden=true;
  }
  function render(current,scenes,onPick) {
    browse.hidden=!scenes.length;
    if(!scenes.length && dialog.open) dialog.close();
    const fragment=document.createDocumentFragment();
    entries=scenes.map(scene=>{
      const {title,director_name,mood_notes,duration_seconds,id}=scene;
      const count=scene.pool.length, ready=count>=2;
      const a=document.createElement('a');
      a.className='sceneEntry';
      a.href=direct(id);
      if(current?.id===id) a.setAttribute('aria-current','page');
      const top=label('','entryTop');
      top.append(label(title,'entryTitle'),label(duration(duration_seconds),'entryDuration'));
      const bottom=label('','entryBottom');
      bottom.append(label(ready?'Ready for duels':'Needs scores',ready?'duelReady':'needsMusic'),
        label(count+(count===1?' active score':' active scores'),'entryCount'));
      if(current?.id===id) bottom.append(label('Selected','selectedEntry'));
      const mood=(mood_notes || '').trim().replace(/\s+/g,' ');
      const snippet=Array.from(mood).slice(0,140).join('');
      a.append(top,label('Directed by '+(director_name || 'Uncredited'),'entryDirector'),
        label(mood ? snippet+(snippet.length<mood.length?'…':'') : 'No mood notes yet.','entryMood'),bottom);
      a.onclick=e=>{
        if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        dialog.close();
        onPick(scene);
      };
      fragment.append(a);
      return {node:a,status:ready?'ready':'needs',index:normalize([title,scene.film_title,director_name,mood].join(' '))};
    });
    films.replaceChildren(fragment);
    films.hidden=false;
    apply();
  }
  search.oninput=filter.onchange=apply;
  get('resetFilters').onclick=()=>{
    search.value=filter.value='';
    apply();
    search.focus();
  };
  browse.onclick=()=>{
    dialog.showModal();
    if(matchMedia('(min-width: 45rem)').matches) search.focus();
  };
  get('closeLibrary').onclick=()=>dialog.close();
  share.onclick=async()=>{
    if(!selected) return;
    resetShare();
    const url=direct(selected), token=revision;
    share.disabled=true;
    try {
      await navigator.clipboard.writeText(url);
      if(token!==revision) return;
      feedback.textContent='Link copied';
      timer=setTimeout(resetShare,2300);
    } catch {
      if(token!==revision) return;
      feedback.textContent='Copy this link manually';
      manual.hidden=false;
      manual.value=url;
      manual.focus();
      manual.select();
    } finally { if(token===revision) share.disabled=false; }
  };
  return {render,select};
})();
