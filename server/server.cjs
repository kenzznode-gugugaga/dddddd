// Meridian City multiplayer relay + account API.
// Run:  npm run server        (requires the "ws" package, already a dependency)
// Deploy free on Render / Fly.io / Railway: set the start command to
//   npm install && node server/server.cjs
// then point the game at it via VITE_MP_SERVER / VITE_AUTH_SERVER, e.g.
//   VITE_MP_SERVER=wss://your-service.onrender.com
//   VITE_AUTH_SERVER=https://your-service.onrender.com
//
// Protocol (JSON over WebSocket):
//   client -> {t:'create', name}            server -> {t:'created', code, you, peers}
//   client -> {t:'join', code, name}        server -> {t:'joined', code, you, peers}
//   client -> {t:'state', state}            server -> {t:'peer-state', id, name, state} (to others)
//   client -> {t:'leave'}                   server -> {t:'peer-leave', id}
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 8;

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function hashPassword(password) {
  return crypto.createHash('sha256').update('meridian::' + password).digest('hex');
}

// ------- accounts (in-memory; swap for a real DB in production) -------
const users = new Map(); // username(lower) -> {display, hash, token}

function handleApi(req, res) {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 8192) req.destroy(); });
  req.on('end', () => {
    let data = {};
    try { data = JSON.parse(body || '{}'); } catch (e) { /* ignore */ }
    const username = String(data.username || '').trim();
    const password = String(data.password || '');
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      return res.end();
    }
    if (req.url === '/api/register' && req.method === 'POST') {
      if (username.length < 3) return send(400, { ok: false, msg: 'Username needs at least 3 characters.' });
      if (password.length < 6) return send(400, { ok: false, msg: 'Password needs at least 6 characters.' });
      const key = username.toLowerCase();
      if (users.has(key)) return send(400, { ok: false, msg: 'That username is taken.' });
      const token = crypto.randomBytes(16).toString('hex');
      users.set(key, { display: username, hash: hashPassword(password), token });
      return send(200, { ok: true, token });
    }
    if (req.url === '/api/login' && req.method === 'POST') {
      const user = users.get(username.toLowerCase());
      if (!user || user.hash !== hashPassword(password)) return send(401, { ok: false, msg: 'Invalid credentials.' });
      return send(200, { ok: true, token: user.token });
    }
    if (req.url === '/health') return send(200, { ok: true, rooms: rooms.size, users: users.size });
    return send(404, { ok: false, msg: 'Not found' });
  });
}

const server = http.createServer(handleApi);
const wss = new WebSocketServer({ server });

const rooms = new Map(); // code -> Map(id -> {ws, name})
let nextId = 1;

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function peerList(room) {
  return [...room.entries()].map(([id, p]) => ({ id, name: p.name }));
}

function broadcast(room, exceptId, obj) {
  for (const [id, p] of room) if (id !== exceptId) send(p.ws, obj);
}

wss.on('connection', (ws) => {
  const id = 'p' + nextId++;
  let roomCode = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }

    if (msg.t === 'create') {
      if (roomCode) return;
      let code = makeCode();
      while (rooms.has(code)) code = makeCode();
      const room = new Map();
      room.set(id, { ws, name: String(msg.name || 'Player').slice(0, 16) });
      rooms.set(code, room);
      roomCode = code;
      send(ws, { t: 'created', code, you: id, peers: [] });
      return;
    }

    if (msg.t === 'join') {
      const code = String(msg.code || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return send(ws, { t: 'error', msg: 'Room not found. Check the code.' });
      if (room.size >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'That room is full (8 players max).' });
      room.set(id, { ws, name: String(msg.name || 'Player').slice(0, 16) });
      roomCode = code;
      send(ws, { t: 'joined', code, you: id, peers: peerList(room) });
      broadcast(room, id, { t: 'peer-join', id, name: room.get(id).name });
      return;
    }

    if (msg.t === 'state' && roomCode) {
      const room = rooms.get(roomCode);
      const me = room && room.get(id);
      if (!me) return;
      if (msg.state && typeof msg.state.name === 'string') me.name = msg.state.name.slice(0, 16);
      broadcast(room, id, { t: 'peer-state', id, name: me.name, state: msg.state });
      return;
    }

    if (msg.t === 'leave') {
      leaveRoom();
    }
  });

  function leaveRoom() {
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (room) {
      room.delete(id);
      broadcast(room, null, { t: 'peer-leave', id });
      if (room.size === 0) rooms.delete(roomCode);
    }
    roomCode = null;
  }

  ws.on('close', leaveRoom);
  ws.on('error', leaveRoom);
});

server.listen(PORT, () => {
  console.log(`Meridian City server listening on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}  (use wss:// behind HTTPS)`);
});
