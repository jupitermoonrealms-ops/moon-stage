'use strict';

// One client is shared with the player. No service key or profile insert is needed.
const account = (() => {
  const el = id => document.getElementById(id);
  const modal = el('accountDialog'), auth = el('authForm'), profile = el('profileForm');
  const menu = el('userMenu'), toggle = el('userButton');
  const columns = 'id,display_name,role,bio,verified_credits_url,is_verified_credit';
  let client, current = null, signup = false, revision = 0, request = 0;
  el('newRole').replaceChildren(...Array.from(el('profileRole').options, o => o.cloneNode(true)));

  function notice(text='', error=false) {
    el('notice').textContent = text;
    el('notice').classList.toggle('error',error);
  }
  function showMenu(open) {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded',String(open));
  }
  toggle.onclick = () => showMenu(menu.hidden);
  document.addEventListener('click', e => {
    if (!e.target.closest('.account')) showMenu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key==='Escape' && !menu.hidden) { showMenu(false); toggle.focus(); }
  });
  el('dismiss').onclick = () => modal.close();
  modal.onclose = () => {
    revision++;
    auth.reset();
    profile.reset();
    el('verified').hidden = true;
    notice();
  };
  function panel(title, drawer=false) {
    revision++;
    showMenu(false);
    modal.classList.toggle('drawer',drawer);
    el('accountHeading').textContent = title;
    el('reloadProfile').hidden = profile.hidden = auth.hidden = true;
    notice();
    if (!modal.open) modal.showModal();
  }
  function mode(create) {
    signup = create;
    panel(create ? 'Create account' : 'Sign in');
    auth.hidden = false;
    el('signupFields').disabled = el('signupFields').hidden = !create;
    el('authAction').textContent = create ? 'Sign up' : 'Sign in';
    el('changeMode').textContent = create ? 'Already registered? Sign in' : 'Create an account';
    el('password').autocomplete = create ? 'new-password' : 'current-password';
    el('password').value = '';
    el(create?'newName':'email').focus();
  }
  el('enter').onclick = () => {
    if (client) return mode(false);
    panel('Sign in');
    notice('For accounts, use the launcher with your configured Supabase project. You can still listen to the local preview.');
  };
  el('changeMode').onclick = () => mode(!signup);
  function validName(field) {
    if (field.value.trim()) return true;
    notice('Enter a display name.',true);
    field.focus();
    return false;
  }
  function explain(error) {
    if (error?.status===429) return 'Too many requests. Please wait before trying again.';
    return ({
      invalid_credentials:'Check your email and password and try again.',
      email_not_confirmed:'Confirm your email before signing in.',
      weak_password:'Choose a stronger password that meets the project requirements.',
      signup_disabled:'New account registration is currently disabled.',
      email_address_invalid:'Enter a valid email address.',
      user_already_exists:'Try signing in with this email address.'
    })[error?.code] || 'Could not complete that request. Check your connection and try again.';
  }
  auth.onsubmit = async event => {
    event.preventDefault();
    if (el('authAction').disabled || (signup && !validName(el('newName')))) return;
    const v = revision;
    const credentials = {email:el('email').value.trim(),password:el('password').value};
    el('changeMode').disabled = el('authAction').disabled = true;
    notice(signup?'Creating your account…':'Signing in…');
    try {
      const {data,error} = signup ? await client.auth.signUp({
        ...credentials,
        options:{
          emailRedirectTo:location.origin+location.pathname,
          data:{display_name:el('newName').value.trim(),role:el('newRole').value}
        }
      }) : await client.auth.signInWithPassword(credentials);
      if (v!==revision) return;
      if (error) throw error;
      if (data.session) modal.close();
      else {
        mode(false);
        notice('Check your inbox for a confirmation link. After confirming, sign in here if needed.');
      }
    } catch (err) {
      if (v===revision) notice(explain(err),true);
    } finally {
      el('changeMode').disabled = el('authAction').disabled = false;
    }
  };
  el('leave').onclick = async () => {
    showMenu(false);
    el('leave').disabled = true;
    try {
      const {error} = await client.auth.signOut({scope:'local'});
      if (error) throw error;
    } catch {
      panel('Sign out');
      notice('Could not confirm sign-out. Check your connection and try again.',true);
    } finally { el('leave').disabled = false; }
  };
  function populate(row) {
    el('display').textContent = row.display_name;
    el('profileName').value = row.display_name;
    el('profileRole').value = row.role;
    el('bio').value = row.bio || '';
    el('creditsURL').value = row.verified_credits_url || '';
    el('verified').hidden = el('reviewNote').hidden = row.is_verified_credit !== true;
  }
  async function readProfile(drawer=false) {
    const uid = current, serial = ++request, v = revision;
    if (!uid) return;
    try {
      const {data,error} = await client.from('profiles').select(columns).eq('id',uid)
        .abortSignal(AbortSignal.timeout(12000)).single();
      if (current!==uid || serial!==request) return;
      if (error || !data) throw error;
      el('display').textContent = data.display_name;
      if (drawer && modal.open && v===revision) {
        populate(data);
        profile.hidden = false;
        notice();
      }
    } catch {
      if (drawer && v===revision && serial===request) {
        el('reloadProfile').hidden = false;
        notice('Could not load your profile. Your changes have not been saved.',true);
      }
    }
  }
  el('editProfile').onclick = el('reloadProfile').onclick = () => {
    panel('Your profile',true);
    notice('Loading profile…');
    readProfile(true);
  };
  profile.onsubmit = async event => {
    event.preventDefault();
    if (!current || el('saveProfile').disabled || !validName(el('profileName'))) return;
    const url = el('creditsURL').value.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      notice('Use a film credits link beginning with https:// or http://.',true);
      return;
    }
    const uid = current, v = revision;
    // Explicit allowlist. Verification is always read back from PostgreSQL.
    const edits = {display_name:el('profileName').value.trim(),role:el('profileRole').value,
      bio:el('bio').value.trim() || null,verified_credits_url:url || null};
    el('saveProfile').disabled = true;
    notice('Saving…');
    try {
      const {data,error} = await client.from('profiles').update(edits).eq('id',uid)
        .select(columns).abortSignal(AbortSignal.timeout(12000)).single();
      if (current!==uid) return;
      if (error || !data) throw error;
      el('display').textContent = data.display_name;
      if (v===revision) { populate(data); notice('Profile saved.'); }
    } catch {
      if (v===revision) notice('Could not confirm the save. Check your connection and try again.',true);
    } finally { el('saveProfile').disabled = false; }
  };
  function connect(db, changed) {
    client=db;
    db.auth.onAuthStateChange((event,session) => {
      const uid = session?.user?.is_anonymous ? null : session?.user?.id || null;
      if (uid===current) return;
      current = uid;
      request++;
      showMenu(false);
      if (modal.open) modal.close();
      el('enter').hidden = !!uid;
      toggle.hidden = !uid;
      el('display').textContent = uid ? 'Member' : '';
      // Leave the auth callback before making any other Supabase requests.
      changed(uid);
      if (uid) setTimeout(() => { if (uid===current) readProfile(); },0);
    });
  }
  return {connect};
})();
