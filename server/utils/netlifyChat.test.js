const test = require('node:test');
const assert = require('node:assert/strict');

const {handleAction} = require('../../netlify/functions/chat');

const createStore = () => {
  const entries = new Map();
  return {
    getJSON: async (key) => entries.get(key) || null,
    setJSON: async (key, value) => entries.set(key, value),
    list: async ({prefix}) => ({
      blobs: Array.from(entries.keys())
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({key}))
    }),
    delete: async (key) => entries.delete(key)
  };
};

test('polling cannot use a client-supplied cursor to read previous room messages', async () => {
  const store = createStore();
  const firstUser = {name: 'Mike', room: 'Private Room', userId: 'mike-user-id'};
  const secondUser = {name: 'Jen', room: 'Private Room', userId: 'jen-user-id'};

  await handleAction(store, {action: 'join', ...firstUser});
  await handleAction(store, {
    action: 'message',
    ...firstUser,
    text: 'message sent before the second user joined'
  });
  await handleAction(store, {action: 'join', ...secondUser});

  const response = await handleAction(store, {
    action: 'poll',
    ...secondUser,
    cursor: null
  });
  const result = JSON.parse(response.body);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(result.messages, []);
});
