import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { initSocial } from './social.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

const $ = id => document.getElementById(id);
const state = { user: null, profile: null, servers: [], server: null, channels: [], channel: null, messages: [], realtime: null, profileNames: {}, signup: false };
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials = value => (String(value || 'U').trim()[0] || 'U').toUpperCase();

function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('visible'), 2800);
}
initSocial({ supabase, state, toast, safe, initials });

function showAuth(message = '') {
  $('authView').classList.remove('hidden');
  $('appView').classList.add('hidden');
  $('authMessage').textContent = message;
}
function showApp() {
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
}
function setAuthMode(signup) {
  state.signup = signup;
  $('loginTab').classList.toggle('active', !signup);
  $('signupTab').classList.toggle('active', signup);
  $('authSubmit').textContent = signup ? 'Create account' : 'Log in';
  $('authMessage').textContent = '';
}

$('loginTab').addEventListener('click', () => setAuthMode(false));
$('signupTab').addEventListener('click', () => setAuthMode(true));

$('authForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = $('email').value.trim();
  const password = $('password').value;
  $('authSubmit').disabled = true;
  $('authMessage').textContent = state.signup ? 'Creating account…' : 'Logging in…';
  try {
    const result = state.signup
      ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: 'nexora://auth/callback' } })
      : await supabase.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (state.signup && !result.data.session) {
      $('authMessage').textContent = 'Account created. Check your email to confirm it, then return here and log in.';
      return;
    }
    await startApp(result.data.user);
  } catch (error) {
    $('authMessage').textContent = error.message || 'Something went wrong.';
  } finally {
    $('authSubmit').disabled = false;
  }
});

async function startApp(user) {
  state.user = user;
  showApp();
  await ensureProfile();
  await loadServers();
}
async function ensureProfile() {
  const name = userLabel(state.user);
  const { data, error } = await supabase.from('profiles').upsert({ id: state.user.id, username: name }, { onConflict: 'id' }).select().single();
  if (error) console.warn('Profile:', error.message);
  state.profile = data || { username: name };
  $('myName').textContent = state.profile.username || name;
  $('myAvatar').textContent = initials(state.profile.username || name);
}
function userLabel(user) {
  const meta = user?.user_metadata || {};
  return meta.username || user?.email?.split('@')[0] || 'User';
}
async function loadServers() {
  const { data, error } = await supabase.from('server_members').select('server_id, servers(id,name,owner_id)').eq('user_id', state.user.id);
  if (error) { toast('Could not load servers: ' + error.message); return; }
  state.servers = (data || []).map(row => row.servers).filter(Boolean);
  if (!state.servers.length) {
    const { data: created, error: createError } = await supabase.from('servers').insert({ name: 'My Nexora Server', owner_id: state.user.id }).select().single();
    if (createError) { toast('Could not create your first server: ' + createError.message); return; }
    await supabase.from('server_members').insert({ server_id: created.id, user_id: state.user.id, role: 'owner' });
    await supabase.from('channels').insert({ server_id: created.id, name: 'general', type: 'text' });
    state.servers = [created];
  }
  renderServers();
  await selectServer(state.servers[0]);
}
function renderServers() {
  $('serverList').innerHTML = state.servers.map(server => '<button class="server-icon ' + (state.server?.id === server.id ? 'active' : '') + '" data-server="' + safe(server.id) + '" title="' + safe(server.name) + '">' + safe(initials(server.name)) + '</button>').join('');
  $('serverList').querySelectorAll('[data-server]').forEach(button => button.addEventListener('click', () => selectServer(state.servers.find(s => s.id === button.dataset.server))));
}
async function selectServer(server) {
  if (!server) return;
  state.server = server;
  $('serverName').textContent = server.name;
  renderServers();
  const { data, error } = await supabase.from('channels').select('*').eq('server_id', server.id).order('created_at');
  if (error) { toast('Could not load channels: ' + error.message); return; }
  state.channels = data || [];
  if (!state.channels.length) {
    const { data: created, error: createError } = await supabase.from('channels').insert({ server_id: server.id, name: 'general', type: 'text' }).select().single();
    if (createError) { toast(createError.message); return; }
    state.channels = [created];
  }
  renderChannels();
  await loadServerMembers(server.id);
  await selectChannel(state.channels[0]);
}
async function loadServerMembers(serverId) {
  const target = $('memberList');
  target.innerHTML = '<p class="social-empty">Loading members…</p>';
  const { data, error } = await supabase.from('server_members').select('user_id,role').eq('server_id', serverId);
  if (error) { target.textContent = error.message; return; }
  const ids = [...new Set((data || []).map(row => row.user_id))];
  if (!ids.length) { target.innerHTML = '<p class="social-empty">No members yet.</p>'; return; }
  const profiles = await supabase.from('profiles').select('id,username').in('id', ids);
  if (profiles.error) { target.textContent = profiles.error.message; return; }
  const names = Object.fromEntries((profiles.data || []).map(profile => [profile.id, profile.username]));
  target.innerHTML = (data || []).map(member => {
    const name = names[member.user_id] || 'Member';
    return '<div class="member-row"><div class="avatar">' + safe(initials(name)) + '</div><span>' + safe(name) + '</span></div>';
  }).join('');
}
function renderChannels() {
  $('channelList').innerHTML = state.channels.map(channel => '<button class="channel-row ' + (state.channel?.id === channel.id ? 'active' : '') + '" data-channel="' + safe(channel.id) + '"><span>#</span>' + safe(channel.name) + '</button>').join('');
  $('channelList').querySelectorAll('[data-channel]').forEach(button => button.addEventListener('click', () => selectChannel(state.channels.find(c => c.id === button.dataset.channel))));
}
async function selectChannel(channel) {
  if (!channel) return;
  state.channel = channel;
  $('channelName').textContent = channel.name;
  $('channelSymbol').textContent = channel.type === 'voice' ? '◖' : '#';
  $('messageInput').placeholder = 'Message #' + channel.name;
  renderChannels();
  if (state.realtime) await supabase.removeChannel(state.realtime);
  const { data, error } = await supabase.from('messages').select('id,user_id,content,created_at').eq('channel_id', channel.id).order('created_at', { ascending: true }).limit(100);
  if (error) { toast('Could not load messages: ' + error.message); return; }
  state.messages = data || [];
  const userIds = [...new Set(state.messages.map(message => message.user_id).filter(Boolean))];
  if (userIds.length) {
    const profiles = await supabase.from('profiles').select('id,username').in('id', userIds);
    state.profileNames = Object.fromEntries((profiles.data || []).map(profile => [profile.id, profile.username]));
  } else {
    state.profileNames = {};
  }
  renderMessages();
  state.realtime = supabase.channel('channel-' + channel.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'channel_id=eq.' + channel.id }, payload => {
      if (!state.messages.some(m => m.id === payload.new.id)) {
        state.messages.push(payload.new);
        renderMessages();
      }
    }).subscribe();
}
function renderMessages() {
  $('welcome').classList.toggle('hidden', state.messages.length > 0);
  $('messageList').innerHTML = state.messages.map(message => {
    const name = state.profileNames[message.user_id] || (message.user_id === state.user.id ? state.profile?.username : 'Member') || 'Member';
    const date = new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return '<article class="message"><div class="message-avatar">' + safe(initials(name)) + '</div><div class="message-body"><div class="message-meta"><strong>' + safe(name) + '</strong><time>' + safe(date) + '</time></div><p>' + safe(message.content) + '</p></div></article>';
  }).join('');
  $('messages').scrollTop = $('messages').scrollHeight;
}
$('messageForm').addEventListener('submit', async event => {
  event.preventDefault();
  const content = $('messageInput').value.trim();
  if (!content || !state.channel) return;
  $('messageInput').value = '';
  const { error } = await supabase.from('messages').insert({ channel_id: state.channel.id, user_id: state.user.id, content });
  if (error) { $('messageInput').value = content; toast('Message not sent: ' + error.message); }
});
$('addServer').addEventListener('click', async () => {
  const name = prompt('Name your new server:');
  if (!name?.trim()) return;
  const { data, error } = await supabase.from('servers').insert({ name: name.trim().slice(0, 60), owner_id: state.user.id }).select().single();
  if (error) { toast(error.message); return; }
  const member = await supabase.from('server_members').insert({ server_id: data.id, user_id: state.user.id, role: 'owner' });
  if (member.error) { toast(member.error.message); return; }
  const channel = await supabase.from('channels').insert({ server_id: data.id, name: 'general', type: 'text' });
  if (channel.error) toast(channel.error.message);
  state.servers.push(data);
  renderServers();
  await selectServer(data);
});
$('addChannel').addEventListener('click', async () => {
  if (!state.server) return;
  const name = prompt('Channel name:');
  if (!name?.trim()) return;
  const { data, error } = await supabase.from('channels').insert({ server_id: state.server.id, name: name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40), type: 'text' }).select().single();
  if (error) { toast(error.message); return; }
  state.channels.push(data);
  renderChannels();
  await selectChannel(data);
});
$('logout').addEventListener('click', async () => {
  if (state.realtime) await supabase.removeChannel(state.realtime);
  await supabase.auth.signOut();
  state.user = null; state.server = null; state.channel = null;
  showAuth();
});
$('profileButton').addEventListener('click', async () => {
  const current = state.profile?.username || userLabel(state.user);
  const next = prompt('Choose a display name:', current);
  if (!next?.trim()) return;
  const { data, error } = await supabase.from('profiles').update({ username: next.trim().slice(0, 32) }).eq('id', state.user.id).select().single();
  if (error) { toast(error.message); return; }
  state.profile = data;
  $('myName').textContent = data.username;
  $('myAvatar').textContent = initials(data.username);
  toast('Profile updated');
});
$('membersToggle').addEventListener('click', () => $('membersPanel').classList.toggle('collapsed'));
$('searchButton').addEventListener('click', () => toast('Message search is coming in a later module.'));
$('serverMenu').addEventListener('click', () => toast('Server settings are coming in a later module.'));
$('railProfile').addEventListener('click', () => $('profileButton').click());
$('attachButton').addEventListener('click', () => toast('File sharing is coming in a later module.'));

async function completeAuthDeepLink(url) {
  try {
    const parsed = new URL(url);
    const params = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if (!access_token || !refresh_token) {
      toast('The confirmation link is incomplete. Request a new email and try again.');
      return;
    }
    const { data, error } = await supabase.auth.setSession({ access_token, refresh_token });
    if (error) throw error;
    if (data.user) await startApp(data.user);
  } catch (error) {
    toast('Could not confirm sign-in: ' + (error.message || 'Invalid link'));
  }
}

if (window.nexoraDesktop) {
  window.nexoraDesktop.onAuthCallback(url => completeAuthDeepLink(url));
  $('updateButton').addEventListener('click', async () => {
    $('updateButton').disabled = true;
    $('updateButton').textContent = 'Checking…';
    const result = await window.nexoraDesktop.checkForUpdates();
    if (!result?.ok) toast(result?.error || 'Update check failed');
  });
  window.nexoraDesktop.onUpdateStatus(({ status, detail }) => {
    if (status === 'checking') $('updateButton').textContent = 'Checking…';
    else if (status === 'available') $('updateButton').textContent = 'Downloading update…';
    else if (status === 'downloading') $('updateButton').textContent = 'Downloading ' + detail;
    else if (status === 'downloaded') {
      $('updateButton').disabled = false;
      $('updateButton').textContent = 'Install update';
      $('updateButton').onclick = () => window.nexoraDesktop.installUpdate();
      toast('Update downloaded. Restart to install.');
    } else {
      $('updateButton').disabled = false;
      $('updateButton').textContent = 'Check updates';
      if (status === 'current') toast('Nexora is up to date.');
      if (status === 'error') toast('Updater: ' + detail);
    }
  });
}

supabase.auth.getSession().then(({ data, error }) => {
  if (error) showAuth(error.message);
  else if (data.session?.user) startApp(data.session.user);
});
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user && !state.user) startApp(session.user);
  if (!session && state.user) { state.user = null; showAuth(); }
});