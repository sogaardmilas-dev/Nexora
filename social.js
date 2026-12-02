export function initSocial({ supabase, state, toast, safe, initials }) {
  const dialog = document.getElementById('socialDialog');
  const close = document.getElementById('socialClose');
  const addFriend = document.getElementById('sendFriendRequest');
  const usernameInput = document.getElementById('friendUsername');
  const friendList = document.getElementById('socialFriends');
  const incomingList = document.getElementById('incomingRequests');
  const outgoingList = document.getElementById('outgoingRequests');
  const dmTitle = document.getElementById('dmTitle');
  const dmMessages = document.getElementById('dmMessages');
  const dmForm = document.getElementById('dmForm');
  const dmInput = document.getElementById('dmInput');
  const dmArea = document.getElementById('dmArea');
  let activeConversation = null;
  let activeFriend = null;
  let dmRealtime = null;
  let cachedFriends = [];

  const escape = safe || (value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const initialsFor = initials || (value => (String(value || 'U').trim()[0] || 'U').toUpperCase());
  const currentUserId = () => state.user?.id;

  function open() {
    if (!state.user) return;
    dialog.showModal();
    dmArea.classList.add('hidden');
    loadSocial();
  }
  function closeDm() {
    if (dmRealtime) supabase.removeChannel(dmRealtime);
    dmRealtime = null;
    activeConversation = null;
    activeFriend = null;
    dmArea.classList.add('hidden');
  }
  close.addEventListener('click', () => { closeDm(); dialog.close(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) { closeDm(); dialog.close(); } });
  document.getElementById('newDm').addEventListener('click', open);

  async function loadSocial() {
    const uid = currentUserId();
    if (!uid) return;
    friendList.textContent = 'Loading friends…';
    incomingList.textContent = 'Loading…';
    outgoingList.textContent = 'Loading…';
    const [friendResult, incomingResult, outgoingResult] = await Promise.all([
      supabase.from('friendships').select('user_id,friend_id').or('user_id.eq.' + uid + ',friend_id.eq.' + uid),
      supabase.from('friend_requests').select('id,sender_id,created_at').eq('receiver_id', uid).eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('friend_requests').select('id,receiver_id,created_at').eq('sender_id', uid).eq('status', 'pending').order('created_at', { ascending: false })
    ]);
    if (friendResult.error) friendList.textContent = friendResult.error.message;
    const ids = [...new Set((friendResult.data || []).map(row => row.user_id === uid ? row.friend_id : row.user_id))];
    cachedFriends = [];
    if (ids.length) {
      const profiles = await supabase.from('profiles').select('id,username').in('id', ids).order('username');
      if (profiles.error) friendList.textContent = profiles.error.message;
      cachedFriends = profiles.data || [];
    }
    friendList.innerHTML = cachedFriends.length ? cachedFriends.map(friend =>
      '<div class="social-person"><span class="social-avatar">' + escape(initialsFor(friend.username)) + '</span><span class="social-person-name">' + escape(friend.username) + '</span><button class="small-primary" data-dm="' + escape(friend.id) + '">Message</button></div>'
    ).join('') : '<p class="social-empty">No friends yet. Add someone by username.</p>';

    const incoming = incomingResult.data || [];
    const outgoing = outgoingResult.data || [];
    const requestIds = [...new Set([...incoming.map(x => x.sender_id), ...outgoing.map(x => x.receiver_id)])];
    const requestProfiles = requestIds.length ? await supabase.from('profiles').select('id,username').in('id', requestIds) : { data: [] };
    const names = Object.fromEntries((requestProfiles.data || []).map(p => [p.id, p.username]));
    incomingList.innerHTML = incoming.length ? incoming.map(req =>
      '<div class="request-row"><span>' + escape(names[req.sender_id] || 'User') + '</span><div><button class="small-primary" data-accept="' + escape(req.id) + '">Accept</button> <button class="small-muted" data-decline="' + escape(req.id) + '">Decline</button></div></div>'
    ).join('') : '<p class="social-empty">No incoming requests.</p>';
    outgoingList.innerHTML = outgoing.length ? outgoing.map(req =>
      '<div class="request-row"><span>' + escape(names[req.receiver_id] || 'User') + '</span><small>Pending</small></div>'
    ).join('') : '<p class="social-empty">No sent requests.</p>';

    friendList.querySelectorAll('[data-dm]').forEach(button => button.addEventListener('click', () => openDm(button.dataset.dm)));
    incomingList.querySelectorAll('[data-accept]').forEach(button => button.addEventListener('click', () => respondToRequest(button.dataset.accept, true)));
    incomingList.querySelectorAll('[data-decline]').forEach(button => button.addEventListener('click', () => respondToRequest(button.dataset.decline, false)));
  }

  addFriend.addEventListener('click', async () => {
    const username = usernameInput.value.trim();
    if (!username) return;
    addFriend.disabled = true;
    try {
      const { data: profile, error: profileError } = await supabase.from('profiles').select('id,username').eq('username', username).maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new Error('No user found with that username.');
      if (profile.id === currentUserId()) throw new Error('You cannot add yourself.');
      if (cachedFriends.some(friend => friend.id === profile.id)) throw new Error('You are already friends.');
      const { error } = await supabase.from('friend_requests').insert({ sender_id: currentUserId(), receiver_id: profile.id, status: 'pending' });
      if (error) throw error;
      usernameInput.value = '';
      toast('Friend request sent to ' + profile.username);
      await loadSocial();
    } catch (error) { toast(error.message || 'Could not send request.'); }
    finally { addFriend.disabled = false; }
  });

  async function respondToRequest(id, accepted) {
    try {
      const { data: request, error: readError } = await supabase.from('friend_requests').select('id,sender_id,receiver_id').eq('id', id).eq('receiver_id', currentUserId()).single();
      if (readError) throw readError;
      const { error } = await supabase.from('friend_requests').update({ status: accepted ? 'accepted' : 'declined' }).eq('id', id).eq('receiver_id', currentUserId());
      if (error) throw error;
      if (accepted) {
        const { error: friendshipError } = await supabase.from('friendships').insert({ user_id: currentUserId(), friend_id: request.sender_id });
        if (friendshipError && friendshipError.code !== '23505') throw friendshipError;
        toast('Friend added.');
      } else toast('Request declined.');
      await loadSocial();
    } catch (error) { toast(error.message || 'Could not update request.'); }
  }

  async function openDm(friendId) {
    const friend = cachedFriends.find(item => item.id === friendId);
    if (!friend) return;
    try {
      const { data: conversationId, error } = await supabase.rpc('create_dm_conversation', { p_friend_id: friendId });
      if (error) throw error;
      if (dmRealtime) await supabase.removeChannel(dmRealtime);
      activeConversation = conversationId;
      activeFriend = friend;
      dmArea.classList.remove('hidden');
      dmTitle.textContent = 'Message ' + friend.username;
      await loadDmMessages();
      dmRealtime = supabase.channel('dm-' + conversationId)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dm_messages', filter: 'conversation_id=eq.' + conversationId }, payload => {
          if (!document.querySelector('[data-dm-message="' + payload.new.id + '"]')) appendDmMessage(payload.new);
        }).subscribe();
    } catch (error) { toast(error.message || 'Could not open direct message.'); }
  }

  async function loadDmMessages() {
    const { data, error } = await supabase.from('dm_messages').select('id,sender_id,content,created_at').eq('conversation_id', activeConversation).order('created_at').limit(100);
    if (error) { toast(error.message); return; }
    dmMessages.innerHTML = '';
    (data || []).forEach(appendDmMessage);
    dmMessages.scrollTop = dmMessages.scrollHeight;
  }
  function appendDmMessage(message) {
    const mine = message.sender_id === currentUserId();
    const row = document.createElement('div');
    row.className = 'dm-message' + (mine ? ' mine' : '');
    row.dataset.dmMessage = message.id;
    const time = new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    row.innerHTML = '<div class="dm-message-meta">' + escape(mine ? 'You' : activeFriend?.username || 'Friend') + ' · ' + escape(time) + '</div><div class="dm-message-text">' + escape(message.content) + '</div>';
    dmMessages.appendChild(row);
    dmMessages.scrollTop = dmMessages.scrollHeight;
  }
  dmForm.addEventListener('submit', async event => {
    event.preventDefault();
    const content = dmInput.value.trim();
    if (!content || !activeConversation) return;
    dmInput.value = '';
    const { error } = await supabase.from('dm_messages').insert({ conversation_id: activeConversation, sender_id: currentUserId(), content });
    if (error) { dmInput.value = content; toast(error.message); }
  });

  window.nexoraSocial = { open, load: loadSocial, closeDm };
}
