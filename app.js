import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getDatabase, ref, onValue, runTransaction } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';
import { START, WIN, GARAGE, CLASSES, CARS, PROBLEMS, TUNES, CLIENTS } from './data.js';
import { carArt, FACES, EVENTS } from './extras.js';
import * as social from './social.js';
const TURN = 90000, BID = 30000;
let skew = 0;
const now = () => Date.now() + skew;
const ev = r => EVENTS[r.event || 0];
const repairCost = (r, c) => Math.round(PROBLEMS[c.pr][1] * (ev(r).rep || 1));

const app = document.getElementById('app');
let auth, db, user, room, unsub;
let code = new URLSearchParams(location.search).get('room')?.toUpperCase();

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const toast = t => { const m = document.getElementById('msg'); m.textContent = t; setTimeout(() => m.textContent = '', 3500); };
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const money = v => v.toLocaleString('ru') + ' т.₽';
const btn = (label, act, arg = '', off = false) => `<button data-a="${act}" data-x="${arg}" ${off ? 'disabled' : ''}>${label}</button>`;
// логин (в т.ч. русский) превращаем в технический e-mail
const email = l => [...new TextEncoder().encode(l.toLowerCase())].map(b => b.toString(16).padStart(2, '0')).join('') + '@perekup.game';

// Firebase не хранит пустые массивы — восстанавливаем
function fix(r) {
  r.order ||= []; r.log ||= []; r.deck ||= []; r.market ||= []; r.clients ||= [];
  for (const p of Object.values(r.players || {})) p.garage ||= [];
  for (const c of Object.values(r.players || {}).flatMap(p => p.garage)) c.tunes ||= [];
  return r;
}
const value = c => CARS[c.id].p + c.tunes.reduce((s, t) => s + TUNES[t][2], 0);
const fits = (c, cl) => cl.c.includes(CARS[c.id].c) && (!cl.clean || !c.pr || c.fixed) && (!cl.tune || c.tunes.length > 0);
const price = (c, cl, disc = 0) => {
  const e = ev(room || {}), m = e.sale && (!e.cls || e.cls === CARS[c.id].c) ? e.sale : 1;
  return Math.round((value(c) * cl.k * m - (c.fixed ? 0 : PROBLEMS[c.pr][1] * 2)) * (1 - disc / 100));
};
const note = (r, t) => { r.log.unshift(t); r.log.length = Math.min(r.log.length, 12); };
const draw = r => {
  if (!r.deck.length) {
    const used = [...r.market, ...Object.values(r.players).flatMap(p => p.garage.map(c => c.id))];
    r.deck = shuffle(CARS.map((_, i) => i).filter(i => !used.includes(i)));
  }
  return r.deck.pop();
};
const pickClient = r => { let i; do i = rnd(CLIENTS.length); while (r.clients.includes(i)); return i; };

function nextTurn(r) {
  r.offer = null; r.bought = false; r.deadline = now() + TURN;
  r.turn = (r.turn + 1) % r.order.length;
  if (r.turn === 0) { r.round++; r.clients.shift(); r.clients.push(pickClient(r));
    r.event = rnd(EVENTS.length); note(r, `Событие: ${ev(r).n}`);
    for (const p of Object.values(r.players)) p.money = Math.max(0, p.money - (ev(r).fine || 0) * p.garage.filter(c => !c.fixed).length);
  }
}
function sell(r, uid, gid, clientIdx, disc) {
  room = r;
  const p = r.players[uid], car = p.garage.find(c => c.g === gid), cl = CLIENTS[r.clients[clientIdx]];
  const sum = price(car, cl, disc);
  p.money += sum; p.garage = p.garage.filter(c => c !== car); p.sold = (p.sold || 0) + 1;
  note(r, `${p.name}: ${CARS[car.id].n} → ${cl.n} за ${money(sum)}${disc ? ` (скидка ${disc}%)` : ''}`);
  r.clients[clientIdx] = pickClient(r);
  if (p.money >= WIN) { r.status = 'end'; r.winner = uid; r.offer = null; } else nextTurn(r);
}

// Все ходы — транзакции, чтобы игроки не мешали друг другу
const actions = {
  start(r) {
    if (r.host !== user.uid || r.status !== 'lobby') return;
    r.status = 'play'; r.event = 0; r.deadline = now() + TURN; r.turn = 0; r.round = 1; r.deck = []; r.market = [];
    for (let i = 0; i < Math.min(8, 3 + r.order.length); i++) r.market.push(draw(r));
    for (let i = 0; i < 4; i++) r.clients.push(pickClient(r));
  },
  buy(r, i, p) {
    const id = r.market[i], car = CARS[id];
    if (r.bought || !car || p.garage.length >= GARAGE || p.money < car.p) return;
    const pr = rnd(PROBLEMS.length);
    p.money -= car.p; p.garage.push({ g: Date.now(), id, pr, fixed: pr < 2, tunes: [] });
    r.market.splice(i, 1); r.market.push(draw(r)); r.bought = true;
    note(r, `${p.name} купил ${car.n}. Сюрприз: ${PROBLEMS[pr][0]}`);
  },
  repair(r, g, p) {
    const c = p.garage.find(c => c.g === +g), cost = c && repairCost(r, c);
    if (!c || c.fixed || p.money < cost) return;
    p.money -= cost; c.fixed = true; note(r, `${p.name}: ремонт в сервисе`);
  },
  garage(r, g, p) { // дёшево, но с риском
    const c = p.garage.find(c => c.g === +g), cost = c && Math.ceil(repairCost(r, c) / 2);
    if (!c || c.fixed || c.tried === r.round || p.money < cost) return;
    const d = 1 + rnd(6); p.money -= cost; c.tried = r.round; c.fixed = d >= 4;
    note(r, `${p.name}: ремонт в гараже, кубик ${d} — ${c.fixed ? 'получилось' : 'деньги на ветер'}`);
  },
  tune(r, arg, p) {
    const [g, t] = arg.split(':').map(Number), c = p.garage.find(c => c.g === g);
    if (!c || !TUNES[t] || c.tunes.includes(t) || c.tunes.length >= 2 || p.money < TUNES[t][1]) return;
    p.money -= TUNES[t][1]; c.tunes.push(t);
  },
  scrap(r, g, p) {
    const c = p.garage.find(c => c.g === +g); if (!c) return;
    p.money += Math.round(CARS[c.id].p * .7); p.garage = p.garage.filter(x => x !== c);
    note(r, `${p.name} сдал ${CARS[c.id].n} скупщикам`);
  },
  offer(r, arg, p) {
    const [g, i] = arg.split(':').map(Number), c = p.garage.find(c => c.g === g);
    if (!c || !fits(c, CLIENTS[r.clients[i]])) return;
    const uid = r.order[r.turn];
    r.offer = { uid, g, i, bids: {} }; r.deadline = now() + BID;
    const rivals = r.order.some(u => u !== uid && r.players[u].garage.some(x => fits(x, CLIENTS[r.clients[i]])));
    if (!rivals) sell(r, uid, g, i, 0);
  }
};
function turnAct(name, arg) {
  return tx(r => {
    if (r.status !== 'play' || r.order[r.turn] !== user.uid || r.offer) return false;
    actions[name](r, arg, r.players[user.uid]);
  });
}
const otherActs = {
  start: () => tx(r => actions.start(r)),
  end: () => tx(r => { if (r.status === 'play' && r.order[r.turn] === user.uid && !r.offer) nextTurn(r); }),
  skip: () => tx(r => { if (r.host === user.uid && r.status === 'play') nextTurn(r); }),
  bid: arg => tx(r => { // перебить скидкой или пас
    const o = r.offer; if (!o || o.uid === user.uid) return false;
    const [g, d] = arg.split(':').map(Number);
    o.bids ||= {}; o.bids[user.uid] = { g, d };
  }),
  close: () => tx(r => {
    const o = r.offer; if (!o || (o.uid !== user.uid && r.host !== user.uid)) return false;
    settle(r);
  }),
  addbot: () => tx(r => {
    if (r.host !== user.uid || r.status !== 'lobby' || r.order.length >= 13) return false;
    const id = 'bot_' + r.order.length;
    r.players[id] = { name: '🤖 ' + ['Михалыч','Толян','Ашот','Семёныч','Жора','Палыч'][r.order.length % 6] + ' ' + r.order.length, money: START, bot: true };
    r.order.push(id);
  })
};
function settle(r) {
    const o = r.offer;
    let best = { uid: o.uid, g: o.g, d: 0 };
    for (const [uid, b] of Object.entries(o.bids || {})) {
      const car = r.players[uid].garage.find(c => c.g === b.g);
      if (car && b.d > best.d && fits(car, CLIENTS[r.clients[o.i]])) best = { uid, ...b };
    }
    sell(r, best.uid, best.g, o.i, best.d);
}
function botTurn(r) {
  const uid = r.order[r.turn], p = r.players[uid];
  for (const c of p.garage) if (!c.fixed && p.money >= repairCost(r, c)) { p.money -= repairCost(r, c); c.fixed = true; }
  if (p.garage.length < GARAGE) {
    const good = r.market.map((id, i) => [i, id]).filter(([, id]) => CARS[id].p <= p.money && r.clients.some(k => CLIENTS[k].c.includes(CARS[id].c)))
      .sort((x, y) => CARS[y[1]].p - CARS[x[1]].p)[0];
    if (good) actions.buy(r, good[0], p);
  }
  let best;
  for (const c of p.garage) r.clients.forEach((k, i) => {
    if (fits(c, CLIENTS[k])) { const gain = price(c, CLIENTS[k]) - CARS[c.id].p; if (!best || gain > best.gain) best = { c, i, gain }; }
  });
  if (best && (best.gain > 0 || p.garage.length >= GARAGE)) return actions.offer(r, best.c.g + ':' + best.i, p);
  if (p.garage.length >= GARAGE || (!p.garage.length && p.money < Math.min(...r.market.map(id => CARS[id].p)))) {
    if (p.garage[0]) actions.scrap(r, p.garage[0].g, p); else p.money += 100; // подработка, чтобы не застрять
  }
  nextTurn(r);
}
let ticking = false, botAt = 0;
setInterval(async () => {
  const r = room, el = document.getElementById('timer');
  if (!user || !code || !r || r.status !== 'play') return;
  const left = Math.max(0, Math.ceil((r.deadline - now()) / 1000));
  if (el) el.textContent = `⏱ ${left} с`;
  const host = r.host === user.uid;
  const rivals = r.offer ? r.order.filter(u => u !== r.offer.uid && r.players[u].garage.some(c => fits(c, CLIENTS[r.clients[r.offer.i]]))) : [];
  const botsDue = host && r.offer && rivals.some(u => r.players[u].bot && !r.offer.bids?.[u]);
  const allDone = host && r.offer && rivals.every(u => r.offer.bids?.[u]);
  const botMove = host && !r.offer && r.players[r.order[r.turn]].bot && Date.now() > botAt;
  if (ticking || !(botsDue || allDone || botMove || !left)) return;
  ticking = true; botAt = Date.now() + 2500;
  await tx(x => {
    if (x.status !== 'play') return false;
    if (x.offer) {
      x.offer.bids ||= {};
      if (botsDue) for (const u of x.order) {
        const car = x.players[u].bot && u !== x.offer.uid && x.players[u].garage.find(c => fits(c, CLIENTS[x.clients[x.offer.i]]));
        if (car) x.offer.bids[u] ||= { g: car.g, d: [0, 10, 20][rnd(3)] };
      }
      if (allDone || now() >= x.deadline) settle(x);
    } else if (now() >= x.deadline) nextTurn(x);
    else if (botMove && x.players[x.order[x.turn]].bot) botTurn(x);
    else return false;
  });
  ticking = false;
}, 1000);
function saveRecord(r) {
  if (r.winner !== user.uid) return;
  runTransaction(ref(db, 'records/' + user.uid), v => {
    if (v?.last === code + r.round) return;
    return { name: user.name, wins: (v?.wins || 0) + 1, best: Math.min(v?.best || r.round, r.round), last: code + r.round };
  });
}

async function tx(fn) {
  try {
    await runTransaction(ref(db, 'rooms/' + code), r => {
      if (!r) return r;
      fix(r); return fn(r) === false ? undefined : r;
    });
  } catch (e) { toast('Ошибка связи: ' + e.message); }
}

function open(c) {
  code = c; history.replaceState(0, '', '?room=' + c);
  unsub?.();
  let joining = false;
  unsub = onValue(ref(db, 'rooms/' + c), async s => {
    room = s.val() && fix(s.val());
    if (!room) return home('Комната не найдена');
    if (!room.players[user.uid] && room.status === 'lobby' && room.order.length < 13 && !joining) {
      joining = true;
      await tx(r => {
        if (r.players[user.uid]) return;
        if (r.status !== 'lobby' || r.order.length >= 13) return false;
        r.players[user.uid] = { name: user.name, money: START }; r.order.push(user.uid);
      });
    }
    social.enter(db, c, user);
    render();
  }, e => toast(e.message));
}
function home(err) {
  social.leave(); room = null; unsub?.(); code = null; history.replaceState(0, '', location.pathname);
  if (err) toast(err);
  app.innerHTML = `<div class="col"><p>Привет, ${esc(user.name)}!</p>${btn('Создать игру', 'create')}
    <input id="code" placeholder="Код комнаты" maxlength="6">${btn('Войти по коду', 'join')}${btn('🏆 Рекорды', 'records')}${btn('Выйти', 'logout')}<div id="rec"></div></div>`;
}
function login() {
  social.leave();
  app.innerHTML = `<div class="col"><p>${code ? 'Вас пригласили в игру. ' : ''}Войдите или зарегистрируйтесь.</p>
    <input id="l" placeholder="Логин (3–16 символов)" maxlength="16" autocomplete="username">
    <input id="p" type="password" placeholder="Пароль (от 6 символов)" autocomplete="current-password">
    ${btn('Войти', 'login')}${btn('Зарегистрироваться', 'register')}</div>`;
}

const carCard = (c, extra = '') => `<div class="card">${carArt(CARS[c.id].c, c.id)}<span>${CLASSES[CARS[c.id].c]}</span><b>${CARS[c.id].n}</b>
  <span class="${c.fixed ? 'good' : 'bad'}">${PROBLEMS[c.pr][0]}${c.pr > 1 && c.fixed ? ' (исправлено)' : ''}</span>
  <span>${c.tunes.map(t => TUNES[t][0]).join(', ')}</span><span class="plate">${money(value(c))}</span>${extra}</div>`;

function render() {
  const r = room, me = r.players[user.uid];
  if (!me) return home(r.status === 'lobby' ? 'В комнате уже 13 игроков' : 'Игра уже началась');
  const players = r.order.map((u, i) => `<div class="${r.status === 'play' && i === r.turn ? 'turn' : ''}">${esc(r.players[u].name)}: ${money(r.players[u].money)}, продано ${r.players[u].sold || 0}</div>`).join('');
  const invite = `<div class="row">Комната <b>${code}</b> ${btn('Пригласить друга', 'invite')} ${btn('В меню', 'home')}</div>`;
  if (r.status === 'lobby') {
    app.innerHTML = invite + `<h2>Игроки ${r.order.length} из 13</h2>${players}<p>${r.host === user.uid ? btn('Начать игру', 'start') + ' ' + btn('Добавить бота', 'addbot') : 'Ждём, пока создатель начнёт игру.'}</p>`;
    return;
  }
  if (r.status === 'end') {
    saveRecord(r);
    app.innerHTML = `<h2>Перекуп года: ${esc(r.players[r.winner].name)} 🏆</h2>${players}<p>Раундов: ${r.round}</p>${btn('В меню', 'home')}`;
    return;
  }
  const mine = r.order[r.turn] === user.uid && !r.offer;
  let offer = '';
  if (r.offer) {
    const o = r.offer, cl = CLIENTS[r.clients[o.i]], seller = r.players[o.uid];
    const car = seller.garage.find(c => c.g === o.g);
    const bids = Object.entries(o.bids || {}).map(([u, b]) => `<div>${esc(r.players[u].name)}: ${b.d ? 'скидка ' + b.d + '%' : 'пас'}</div>`).join('');
    const rivals = o.uid === user.uid ? '' : me.garage.filter(c => fits(c, cl)).map(c =>
      `<div class="row">${CARS[c.id].n}: ${[10, 20, 50].map(d => btn(`−${d}% (${money(price(c, cl, d))})`, 'bid', c.g + ':' + d)).join('')}</div>`).join('') + btn('Пас', 'bid', '0:0');
    offer = `<h2>Торг за клиента «${cl.n}»</h2><p>${esc(seller.name)} предлагает ${CARS[car.id].n} за ${money(price(car, cl))}. Выигрывает самая большая скидка.</p>${bids}${rivals}
      ${o.uid === user.uid || r.host === user.uid ? btn('Закрыть сделку', 'close') : ''}`;
  }
  const garage = me.garage.map(c => {
    if (!mine) return carCard(c);
    const cost = repairCost(r, c);
    const sells = r.clients.map((id, i) => fits(c, CLIENTS[id]) ? btn(`${CLIENTS[id].n}: ${money(price(c, CLIENTS[id]))}`, 'offer', c.g + ':' + i) : '').join('');
    const tunes = c.tunes.length < 2 ? `<select data-tune="${c.g}"><option value="">Тюнинг…</option>${TUNES.map((t, i) => c.tunes.includes(i) ? '' : `<option value="${i}">${t[0]} −${t[1]}, +${t[2]}</option>`).join('')}</select>` : '';
    return carCard(c, (c.fixed ? '' : btn(`Сервис ${cost}`, 'repair', c.g) + btn(`Гараж ${Math.ceil(cost / 2)} (кубик 4+)`, 'garage', c.g, c.tried === r.round)) + tunes + sells + btn(`Скупщикам ${Math.round(CARS[c.id].p * .7)}`, 'scrap', c.g));
  }).join('');
  app.innerHTML = invite + `<h2>Раунд ${r.round}, ходит ${esc(r.players[r.order[r.turn]].name)}</h2><div id="timer"></div><p><b>${ev(r).n}.</b> ${ev(r).d}</p>
    <div class="row">${mine ? btn('Закончить ход', 'end') : ''}${r.host === user.uid && !mine ? btn('Пропустить ход игрока', 'skip') : ''}</div>${offer}
    <h2>Мой гараж (${me.garage.length} из ${GARAGE}), ${money(me.money)}</h2><div class="grid">${garage || 'Пусто. Купите машину на рынке.'}</div>
    <h2>Клиенты</h2><div class="grid">${r.clients.map(i => { const c = CLIENTS[i]; return `<div class="card"><span class="face">${FACES[i]}</span><b>${c.n}</b><span>${c.c.length > 5 ? 'Любая машина' : c.c.map(k => CLASSES[k]).join(', ')}</span><span>${c.clean ? 'Только без проблем. ' : ''}${c.tune ? 'Нужен тюнинг.' : ''}</span><span class="plate">×${c.k}</span></div>`; }).join('')}</div>
    <h2>Рынок (одна покупка за ход)</h2><div class="grid">${r.market.map((id, i) => `<div class="card">${carArt(CARS[id].c, id)}<span>${CLASSES[CARS[id].c]}</span><b>${CARS[id].n}</b><span class="plate">${money(CARS[id].p)}</span>${btn('Купить', 'buy', i, !mine || r.bought || me.money < CARS[id].p || me.garage.length >= GARAGE)}</div>`).join('')}</div>
    <h2>Игроки</h2>${players}<h2>События</h2>${r.log.map(t => `<div>${esc(t)}</div>`).join('')}`;
}

app.addEventListener('change', e => {
  if (e.target.dataset.tune && e.target.value) turnAct('tune', e.target.dataset.tune + ':' + e.target.value);
});
app.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const { a, x } = b.dataset;
  if (a === 'login' || a === 'register') {
    const l = document.getElementById('l').value.trim(), p = document.getElementById('p').value;
    if (l.length < 3 || p.length < 6) return toast('Логин от 3 символов, пароль от 6');
    try {
      await (a === 'login' ? signInWithEmailAndPassword : createUserWithEmailAndPassword)(auth, email(l), p);
    } catch (err) {
      toast(err.code === 'auth/email-already-in-use' ? 'Такой логин уже занят' : err.code === 'auth/invalid-credential' ? 'Неверный логин или пароль' : 'Ошибка: ' + err.code);
    }
  } else if (a === 'logout') signOut(auth);
  else if (a === 'records') {
    onValue(ref(db, 'records'), s => {
      const list = Object.values(s.val() || {}).sort((p, q) => q.wins - p.wins || p.best - q.best).slice(0, 10);
      const el = document.getElementById('rec');
      if (el) el.innerHTML = list.map((v, i) => `<p>${i + 1}. ${esc(v.name)}: побед ${v.wins}, рекорд ${v.best} раундов</p>`).join('') || 'Пока нет побед.';
    }, { onlyOnce: true });
  }
  else if (a === 'home') home();
  else if (a === 'create') {
    const c = Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[rnd(31)]).join('');
    try {
      await runTransaction(ref(db, 'rooms/' + c), old => old ? undefined : { host: user.uid, status: 'lobby', order: [user.uid], players: { [user.uid]: { name: user.name, money: START } } });
      open(c);
    } catch (err) { toast('Не удалось создать: ' + err.message); }
  } else if (a === 'join') {
    const c = document.getElementById('code').value.trim().toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(c)) open(c); else toast('Код состоит из 6 символов');
  } else if (a === 'invite') {
    const url = location.origin + location.pathname + '?room=' + code;
    if (navigator.share) navigator.share({ title: 'ПЕРЕКУП', text: 'Заходи играть!', url }).catch(() => {});
    else navigator.clipboard.writeText(url).then(() => toast('Ссылка скопирована'));
  } else if (otherActs[a]) otherActs[a](x);
  else turnAct(a, x);
});

if (!firebaseConfig.apiKey) app.textContent = 'Заполните firebase-config.js по инструкции из README.md.';
else {
  const fb = initializeApp(firebaseConfig);
  auth = getAuth(fb); db = getDatabase(fb);
  onValue(ref(db, '.info/serverTimeOffset'), s => skew = s.val() || 0);
  onAuthStateChanged(auth, u => {
    unsub?.();
    if (!u) return login();
    // логин восстанавливаем из технического e-mail
    const hex = u.email.split('@')[0];
    user = { uid: u.uid, name: new TextDecoder().decode(new Uint8Array(hex.match(/../g).map(h => parseInt(h, 16)))) };
    code ? open(code) : home();
  });
}
