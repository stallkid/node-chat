const MAX_MESSAGES = 100;
const MAX_NAME_LENGTH = 40;
const MAX_ROOM_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 1000;

const jsonResponse = (status, data) => new Response(JSON.stringify(data), {
  status,
  headers: {'Content-Type': 'application/json; charset=utf-8'}
});

export const validateMember = (params) => {
  const name = params.get('name');
  const room = params.get('room');
  const userId = params.get('userId');

  if (!name || !room || !name.trim() || !room.trim() ||
      name.trim().length > MAX_NAME_LENGTH ||
      room.trim().length > MAX_ROOM_LENGTH ||
      !/^[A-Za-z0-9_-]{8,80}$/.test(userId || '')) {
    return null;
  }

  return {name: name.trim(), room: room.trim(), userId};
};

const makeMessage = (from, text) => ({
  from,
  text,
  createdAt: Date.now()
});

const makeLocationMessage = (from, latitude, longitude) => ({
  from,
  url: `https://www.google.com/maps?q=${latitude},${longitude}`,
  createdAt: Date.now()
});

export class ChatRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender TEXT NOT NULL,
        text TEXT,
        url TEXT,
        created_at INTEGER NOT NULL
      )
    `);
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse(426, {error: 'WebSocket upgrade required.'});
    }

    const member = validateMember(new URL(request.url).searchParams);
    if (!member) {
      return jsonResponse(400, {error: 'Enter a valid name, room, and user ID.'});
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(member);
    server.send(JSON.stringify({
      event: 'newMessage',
      data: makeMessage('Admin', 'Welcome to the chat app')
    }));

    this.broadcast('newMessage', makeMessage('Admin', `${member.name} has joined.`), server);
    this.broadcast('updateUserList', this.getUserList());

    return new Response(null, {status: 101, webSocket: client});
  }

  async webSocketMessage(socket, rawMessage) {
    const member = socket.deserializeAttachment();
    if (!member) {
      this.send(socket, 'error', 'Chat session is no longer available.');
      return;
    }

    if (typeof rawMessage !== 'string') {
      this.send(socket, 'error', 'Chat messages must be text.');
      return;
    }

    let packet;
    try {
      packet = JSON.parse(rawMessage);
    } catch (error) {
      this.send(socket, 'error', 'Invalid message format.');
      return;
    }

    if (!packet || typeof packet.event !== 'string') {
      this.send(socket, 'error', 'A chat event is required.');
      return;
    }

    if (packet.event === 'createMessage') {
      const text = packet.data && packet.data.text;
      if (typeof text !== 'string' || !text.trim() ||
          text.trim().length > MAX_MESSAGE_LENGTH) {
        this.send(socket, 'error', 'Messages must contain between 1 and 1000 characters.');
        return;
      }

      this.saveMessage(makeMessage(member.name, text.trim()));
      return;
    }

    if (packet.event === 'createLocationMessage') {
      const coords = packet.data || {};
      if (typeof coords.latitude !== 'number' || typeof coords.longitude !== 'number' ||
          !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude) ||
          coords.latitude < -90 || coords.latitude > 90 ||
          coords.longitude < -180 || coords.longitude > 180) {
        this.send(socket, 'error', 'Valid latitude and longitude are required.');
        return;
      }

      this.saveMessage(makeLocationMessage(member.name, coords.latitude, coords.longitude));
      return;
    }

    this.send(socket, 'error', 'Unknown chat event.');
  }

  webSocketClose(socket, code, reason) {
    const member = socket.deserializeAttachment();
    if (!member) {
      return;
    }

    this.broadcast('updateUserList', this.getUserList());
    this.broadcast('newMessage', makeMessage('Admin', `${member.name} has left.`));
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      socket.close(code, reason);
    } else {
      socket.close();
    }
  }

  getUserList() {
    return this.ctx.getWebSockets()
      .filter((socket) => socket.readyState === 1)
      .map((socket) => socket.deserializeAttachment())
      .filter((member) => member && member.name)
      .map((member) => member.name);
  }

  saveMessage(message) {
    this.ctx.storage.sql.exec(
      'INSERT INTO messages (sender, text, url, created_at) VALUES (?, ?, ?, ?)',
      message.from,
      message.text || null,
      message.url || null,
      message.createdAt
    );
    this.ctx.storage.sql.exec(
      'DELETE FROM messages WHERE id NOT IN (SELECT id FROM messages ORDER BY id DESC LIMIT ?)',
      MAX_MESSAGES
    );
    this.broadcast(message.url ? 'newLocationMessage' : 'newMessage', message);
  }

  send(socket, event, data) {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify({event, data}));
    }
  }

  broadcast(event, data, excludedSocket) {
    const packet = JSON.stringify({event, data});
    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== excludedSocket && socket.readyState === 1) {
        socket.send(packet);
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse(200, {ok: true});
    }

    if (url.pathname === '/api/chat') {
      if (request.method !== 'GET') {
        return jsonResponse(405, {error: 'Method not allowed.'});
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse(426, {error: 'WebSocket upgrade required.'});
      }

      const member = validateMember(url.searchParams);
      if (!member) {
        return jsonResponse(400, {error: 'Enter a valid name, room, and user ID.'});
      }

      const id = env.CHAT_ROOMS.idFromName(member.room);
      return env.CHAT_ROOMS.get(id).fetch(request);
    }

    return env.ASSETS.fetch(request);
  }
};
