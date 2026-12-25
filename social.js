// Чат, реакции и голосовая связь (WebRTC, каждый с каждым)
import { ref, push, set, get, remove, onValue, onChildAdded, onDisconnect, serverTimestamp, query, limitToLast } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';

const $ = id => document.getElementById(id);
let db, code, me, offs = [], voice = null;

export function enter(database, room, user) {
  if (code === room) return;
  leave(); db = database; code = room; me = user;
  $('social').hidden = false; $('chat').textContent = '';
  offs.push(onChildAdded(query(ref(db, `chats/${code}`), limitToLast(50)), s => {
    const m = s.val(), d = document.createElement('div');
    d.textContent = `${m.name}: ${m.text}`;
    $('chat').append(d); $('chat').scrollTop = 1e9;
  }));
}
export function leave() {
  hangUp(); offs.forEach(f => f()); offs = []; code = null; $('social').hidden = true;
}
const send = text => text && code && push(ref(db, `chats/${code}`), { name: me.name, text: text.slice(0, 200) });

async function talk() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { return alert('Нет доступа к микрофону. Разрешите его в настройках браузера.'); }
  const base = `voice/${code}`, mine = ref(db, `${base}/peers/${me.uid}`), inbox = ref(db, `${base}/in/${me.uid}`);
  const v = voice = { stream, peers: {}, offs: [], mine, inbox, sid: 0 };
  const signal = (to, data) => push(ref(db, `${base}/in/${to}`), { from: me.uid, sid: v.sid, ...data });
  const close = id => { v.peers[id]?.pc.close(); v.peers[id]?.audio.remove(); delete v.peers[id]; };
  const peer = (id, sid) => {
    if (v.peers[id]?.sid === sid) return v.peers[id];
    close(id);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const audio = document.body.appendChild(new Audio()); audio.autoplay = true;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
    pc.onicecandidate = e => e.candidate && signal(id, { ice: JSON.stringify(e.candidate) });
    return v.peers[id] = { pc, audio, sid, ice: [] };
  };
  await remove(inbox);
  await set(mine, { name: me.name, sid: serverTimestamp() });
  v.sid = (await get(mine)).val().sid;
  onDisconnect(mine).remove();
  let queue = Promise.resolve();
  v.offs.push(onChildAdded(inbox, snap => {
    const m = snap.val(); remove(snap.ref);
    queue = queue.then(async () => {
      if (voice !== v) return;
      const p = peer(m.from, m.sid);
      if (m.ice) {
        const c = JSON.parse(m.ice);
        return p.pc.remoteDescription ? p.pc.addIceCandidate(c) : p.ice.push(c);
      }
      await p.pc.setRemoteDescription(JSON.parse(m.sdp));
      for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c);
      if (p.pc.remoteDescription.type === 'offer') {
        await p.pc.setLocalDescription();
        signal(m.from, { sdp: JSON.stringify(p.pc.localDescription) });
      }
    }).catch(console.warn);
  }));
  // новичок сам звонит тем, кто подключился раньше
  const others = (await get(ref(db, `${base}/peers`))).val() || {};
  for (const [id, o] of Object.entries(others)) {
    if (id === me.uid || o.sid > v.sid) continue;
    const p = peer(id, o.sid);
    await p.pc.setLocalDescription();
    signal(id, { sdp: JSON.stringify(p.pc.localDescription) });
  }
  v.offs.push(onValue(ref(db, `${base}/peers`), s => {
    const list = s.val() || {};
    Object.keys(v.peers).forEach(id => { if (!list[id]) close(id); });
    $('who').textContent = 'За столом говорят: ' + Object.values(list).map(o => o.name).join(', ');
  }));
  v.close = () => Object.keys(v.peers).forEach(close);
  $('talk').textContent = 'Выйти из разговора'; $('mute').hidden = false;
}
function hangUp() {
  if (!voice) return;
  voice.offs.forEach(f => f()); voice.close?.(); voice.stream.getTracks().forEach(t => t.stop());
  remove(voice.mine); remove(voice.inbox); voice = null;
  $('talk').textContent = '🎙️ Сесть за стол (голос)'; $('mute').hidden = true; $('who').textContent = '';
}
let busy = false;
$('talk').onclick = async () => {
  if (busy) return; busy = true;
  try { voice ? hangUp() : await talk(); } finally { busy = false; }
};
$('mute').onclick = () => {
  const t = voice.stream.getAudioTracks()[0]; t.enabled = !t.enabled;
  $('mute').textContent = t.enabled ? 'Выключить микрофон' : 'Включить микрофон';
};
$('send').onclick = () => { send($('text').value.trim()); $('text').value = ''; };
$('text').onkeydown = e => { if (e.key === 'Enter') $('send').click(); };
$('react').onclick = e => { if (e.target.tagName === 'BUTTON') send(e.target.textContent); };
