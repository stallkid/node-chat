import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {ChatRoom, validateMember} from './worker.mjs';

class TestSocket {
  constructor(member) {
    this.member = member;
    this.readyState = 1;
    this.messages = [];
  }

  deserializeAttachment() {
    return this.member;
  }

  send(message) {
    this.messages.push(JSON.parse(message));
  }
}

const createRoom = () => {
  const rows = [];
  let nextId = 1;
  const sockets = [];
  const ctx = {
    storage: {
      sql: {
        exec(query, ...bindings) {
          const sql = query.trim();
          if (sql.startsWith('CREATE TABLE')) {
            return {toArray: () => []};
          }
          if (sql.startsWith('INSERT INTO messages')) {
            const [sender, text, url, createdAt] = bindings;
            rows.push({id: nextId++, sender, text, url, created_at: createdAt});
          } else if (sql.startsWith('DELETE FROM messages')) {
            rows.splice(0, Math.max(0, rows.length - bindings[0]));
          } else {
            throw new Error(`Unexpected SQL in test: ${sql}`);
          }
          return {toArray: () => []};
        }
      }
    },
    getWebSockets: () => sockets
  };
  const room = new ChatRoom(ctx);
  const sender = new TestSocket({name: 'Mike', userId: 'mike-user-id'});
  const recipient = new TestSocket({name: 'Jen', userId: 'jen-user-id'});
  sockets.push(sender, recipient);
  return {room, sender, recipient, rows};
};

test('validateMember normalizes valid data and rejects invalid fields', () => {
  const member = validateMember(new URLSearchParams({
    name: ' Mike ',
    room: ' Team Chat ',
    userId: 'mike-user-id'
  }));
  assert.deepEqual(member, {name: 'Mike', room: 'Team Chat', userId: 'mike-user-id'});

  assert.equal(validateMember(new URLSearchParams({
    name: ' ',
    room: 'Team Chat',
    userId: 'mike-user-id'
  })), null);
});

test('ChatRoom stores and broadcasts valid messages', async () => {
  const {room, sender, recipient, rows} = createRoom();

  await room.webSocketMessage(sender, JSON.stringify({
    event: 'createMessage',
    data: {text: '  hello room  '}
  }));

  assert.equal(rows.length, 1);
  assert.equal(rows[0].sender, 'Mike');
  assert.equal(rows[0].text, 'hello room');
  assert.equal(recipient.messages[0].event, 'newMessage');
  assert.equal(recipient.messages[0].data.text, 'hello room');
});

test('ChatRoom rejects oversized messages without storing them', async () => {
  const {room, sender, recipient, rows} = createRoom();

  await room.webSocketMessage(sender, JSON.stringify({
    event: 'createMessage',
    data: {text: 'x'.repeat(1001)}
  }));

  assert.equal(rows.length, 0);
  assert.equal(sender.messages[0].event, 'error');
  assert.equal(recipient.messages.length, 0);
});

test('Worker exposes a health response and rejects non-upgrade chat requests', async (t) => {
  await t.test('health check', async () => {
    const response = await worker.fetch(new Request('https://chat.example/api/health'), {});
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {ok: true});
  });

  await t.test('chat requires a WebSocket upgrade', async () => {
    const response = await worker.fetch(new Request(
      'https://chat.example/api/chat?name=Mike&room=Team&userId=mike-user-id'
    ), {});
    assert.equal(response.status, 426);
  });
});
