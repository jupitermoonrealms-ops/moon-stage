'use strict';

// Each reveal owns its requests, draft and pagination cursor.
const critiques = (() => {
  const get = id => document.getElementById(id);
  const panel = get('critiques'), form = get('noteForm'), body = get('noteBody');
  const list = get('notes'), more = get('olderNotes'), refresh = get('refreshNotes');
  const submit = get('postNote'), status = get('notesStatus'), message = get('postStatus');
  const buttons = [...get('noteTarget').querySelectorAll('button')];
  const roles = {listener:'Listener', composer:'Composer', filmmaker:'Filmmaker', both:'Composer + Filmmaker'};
  const dates = new Intl.DateTimeFormat(undefined,{dateStyle:'medium', timeStyle:'short'});
  let state = null;

  function node(tag, text, cls) {
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function item(row, args) {
    const isA = row.score_id === args.p_a;
    const li = document.createElement('li');
    const meta = node('div','','byline');
    meta.append(node('span',isA?'Score A':'Score B','badge scoreTag'+(isA?'':' b')),
      node('strong',row.display_name),node('span',roles[row.role] || 'Member','badge role'));
    if (row.is_verified_credit === true) meta.append(node('span','Verified Credit','badge raw'));
    const stamp = node('time',dates.format(new Date(row.created_at)));
    stamp.dateTime = row.created_at;
    meta.append(stamp);
    li.append(meta,node('p',row.body));
    return li;
  }
  function reset() {
    state = null;
    panel.hidden = form.hidden = get('guestNote').hidden = more.hidden = true;
    list.replaceChildren();
    body.value = status.textContent = message.textContent = '';
    get('noteCount').textContent = '0 / 600';
  }
  function controls() {
    if (!state) return;
    const s = state;
    // PostgreSQL char_length counts Unicode code points rather than UTF-16 units.
    const chars = Array.from(body.value);
    if (chars.length > 600) body.value = chars.slice(0,600).join('');
    get('noteCount').textContent = Math.min(600,chars.length) + ' / 600';
    refresh.disabled = more.disabled = s.loading || s.posting;
    body.readOnly = s.posting;
    buttons.forEach((button,i) => {
      button.disabled = s.posting;
      button.setAttribute('aria-pressed',String(i===s.target));
    });
    submit.disabled = !s.canWrite || !body.value.trim() || s.posting || s.loading;
    submit.textContent = s.posting ? 'Posting…' : 'Post critique';
  }
  async function load(s, older=false) {
    if (state!==s || s.loading || s.posting) return;
    s.loading = true;
    controls();
    status.textContent = 'Loading critiques…';
    const args = {...s.args};
    if (older && s.cursor) {
      args.p_before = s.cursor.created_at;
      args.p_before_id = s.cursor.id;
    }
    try {
      const {data,error} = await s.db.rpc('moon_critiques',args).abortSignal(AbortSignal.timeout(12000));
      if (s!==state) return;
      if (error) throw error;
      const page = data.slice(0,20);
      const fragment = document.createDocumentFragment();
      for (const row of page) fragment.append(item(row,s.args));
      if (!older) list.replaceChildren();
      list.append(fragment);
      s.cursor = page.at(-1);
      more.hidden = data.length <= 20;
      status.textContent = list.childElementCount ? '' : 'No critiques yet for either score.';
      s.canWrite = !!s.uid;
    } catch (error) {
      if (s!==state) return;
      status.textContent = error?.code==='PGRST202' ? 'Run step9_critiques.sql in Supabase to enable critiques.'
        : 'Could not load critiques. Use Refresh to try again.';
    } finally {
      if (s===state) { s.loading=false; controls(); }
    }
  }
  function open(db,args,uid) {
    reset();
    const s = state = {db,args,uid,target:0,loading:false,posting:false,canWrite:false};
    panel.hidden = false;
    form.hidden = !uid;
    get('guestNote').hidden = !!uid;
    controls();
    // Avoid issuing requests from within Supabase's auth callback.
    setTimeout(()=>load(s),0);
  }
  function changeUser(uid) {
    if (state) open(state.db,state.args,uid);
  }
  get('noteSignIn').onclick = () => get('enter').click();
  buttons.forEach((button,i) => button.onclick = () => {
    if (!state || state.posting) return;
    state.target=i;
    controls();
  });
  body.oninput = () => { message.textContent=''; controls(); };
  refresh.onclick = () => load(state);
  more.onclick = () => load(state,true);
  form.onsubmit = async event => {
    event.preventDefault();
    const s = state;
    if (!s || !s.uid || !s.canWrite || s.posting || s.loading) return;
    controls();
    if (submit.disabled) return;
    s.posting=true;
    controls();
    message.textContent='';
    try {
      const {error} = await s.db.from('written_critiques').insert({
        scene_id:s.args.p_scene, score_id:s.target===0?s.args.p_a:s.args.p_b,
        author_id:s.uid, body:body.value.trim()
      }).abortSignal(AbortSignal.timeout(15000));
      if (state!==s) return;
      if (error) throw error;
      body.value='';
      message.textContent='Critique posted.';
      s.posting=false;
      await load(s);
    } catch (error) {
      if (s!==state) return;
      message.textContent=error?.code==='42501' ? 'Posting requires an active account and a revealed score. Refresh to try again.'
        : 'Could not confirm your post. Refresh the list before trying again.';
    } finally {
      if (s===state) { s.posting=false; controls(); }
    }
  };
  return {open,reset,changeUser};
})();
