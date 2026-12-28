const crypto = require('crypto');
const {getStore} = require('@netlify/blobs');
const {generateMessage, generateLocationMessage} = require('../../server/utils/message');
const {isRealString} = require('../../server/utils/validation');

const STORE_NAME = 'node-chat';
const MAX_MESSAGES = 100;
const USER_TTL_MS = 60000;
const HEARTBEAT_INTERVAL_MS = 15000;

const response = (statusCode, data) => ({
  statusCode,
  headers: {'Content-Type': 'application/json; charset=utf-8'},
  body: JSON.stringify(data)
});

const getRoomPrefix = (room) => {
  const roomId = crypto.createHash('sha256').update(room).digest('hex');
  return `rooms/${roomId}`;
};

const validateRoomAndUser = (data) => {
  if (!isRealString(data.name) || data.name.trim().length > 40 ||
      !isRealString(data.room) || data.room.trim().length > 80 ||
      typeof data.userId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(data.userId)) {
    return null;
  }

  return {
    name: data.name.trim(),
    room: data.room.trim(),
    userId: data.userId
  };
};

const listKeys = async (store, prefix) => {
  const result = await store.list({prefix});
  return result.blobs.map((blob) => blob.key).sort();
};

const writeMessage = async (store, prefix, message) => {
  const messagePrefix = `${prefix}/messages/`;
  const key = `${messagePrefix}${String(message.createdAt).padStart(13, '0')}-${crypto.randomBytes(8).toString('hex')}`;
  await store.setJSON(key, message);

  const messageKeys = await listKeys(store, messagePrefix);
  const expiredKeys = messageKeys.slice(0, Math.max(0, messageKeys.length - MAX_MESSAGES));
  await Promise.all(expiredKeys.map((expiredKey) => store.delete(expiredKey)));
};

const getRoomUsers = async (store, prefix, now) => {
  const usersPrefix = `${prefix}/users/`;
  const userKeys = await listKeys(store, usersPrefix);
  const users = [];

  for (const key of userKeys) {
    const user = await store.getJSON(key);
    if (!user || now - user.lastSeen > USER_TTL_MS) {
      await store.delete(key);
    } else {
      users.push(user);
    }
  }

  return users;
};

const getUnseenMessages = async (store, prefix, seenMessageIds) => {
  const messagePrefix = `${prefix}/messages/`;
  const messageKeys = await listKeys(store, messagePrefix);
  const recentKeys = messageKeys.slice(-MAX_MESSAGES);
  const seen = new Set(seenMessageIds);
  const unseenKeys = recentKeys.filter((key) => !seen.has(key));
  const messages = await Promise.all(unseenKeys.map(async (key) => ({
    id: key,
    ...(await store.getJSON(key))
  })));

  return {
    messages: messages.filter((message) => message.from),
    messageKeys: recentKeys
  };
};

const handleAction = async (store, data) => {
  if (!data || typeof data.action !== 'string') {
    return response(400, {error: 'A chat action is required.'});
  }

  if (data.action === 'join') {
    const member = validateRoomAndUser(data);
    if (!member) {
      return response(400, {error: 'Enter a name (up to 40 characters) and room (up to 80 characters).'});
    }

    const prefix = getRoomPrefix(member.room);
    const userKey = `${prefix}/users/${member.userId}`;
    const previousMessageKeys = await listKeys(store, `${prefix}/messages/`);
    const existingUser = await store.getJSON(userKey);
    const now = Date.now();
    const isCurrentUser = existingUser && now - existingUser.lastSeen <= USER_TTL_MS;
    let seenMessageIds = isCurrentUser && Array.isArray(existingUser.seenMessageIds)
      ? existingUser.seenMessageIds
      : previousMessageKeys;

    await store.setJSON(userKey, {...member, lastSeen: now, seenMessageIds});
    if (!isCurrentUser) {
      await writeMessage(store, prefix, generateMessage('Admin', `${member.name} has joined.`));
      seenMessageIds = await listKeys(store, `${prefix}/messages/`);
      await store.setJSON(userKey, {...member, lastSeen: now, seenMessageIds});
    }

    return response(200, {
      welcome: generateMessage('Admin', 'Welcome to the chat app')
    });
  }

  if (data.action === 'poll') {
    const member = validateRoomAndUser(data);
    if (!member) {
      return response(400, {error: 'A valid room, name, and user ID are required.'});
    }

    const prefix = getRoomPrefix(member.room);
    const userKey = `${prefix}/users/${member.userId}`;
    const user = await store.getJSON(userKey);
    if (!user) {
      return response(401, {error: 'This chat session has expired. Rejoin the room.'});
    }

    const now = Date.now();
    const seenMessageIds = Array.isArray(user.seenMessageIds)
      ? user.seenMessageIds
      : await listKeys(store, `${prefix}/messages/`);

    const [users, recent] = await Promise.all([
      getRoomUsers(store, prefix, now),
      getUnseenMessages(store, prefix, seenMessageIds)
    ]);
    const lastSeen = now - user.lastSeen >= HEARTBEAT_INTERVAL_MS ? now : user.lastSeen;
    if (recent.messages.length || lastSeen !== user.lastSeen || !Array.isArray(user.seenMessageIds)) {
      await store.setJSON(userKey, {...user, lastSeen, seenMessageIds: recent.messageKeys});
    }

    return response(200, {
      users: users.map((roomUser) => roomUser.name),
      messages: recent.messages
    });
  }

  if (data.action === 'message' || data.action === 'location') {
    const member = validateRoomAndUser(data);
    if (!member) {
      return response(400, {error: 'A valid room, name, and user ID are required.'});
    }

    const prefix = getRoomPrefix(member.room);
    const user = await store.getJSON(`${prefix}/users/${member.userId}`);
    if (!user) {
      return response(401, {error: 'This chat session has expired. Rejoin the room.'});
    }

    let message;
    if (data.action === 'message') {
      if (!isRealString(data.text) || data.text.trim().length > 1000) {
        return response(400, {error: 'Messages must contain between 1 and 1000 characters.'});
      }
      message = generateMessage(user.name, data.text.trim());
    } else {
      const {latitude, longitude} = data;
      if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
          !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return response(400, {error: 'Valid latitude and longitude are required.'});
      }
      message = generateLocationMessage(user.name, latitude, longitude);
    }

    await writeMessage(store, prefix, message);
    return response(200, {ok: true});
  }

  if (data.action === 'leave') {
    const member = validateRoomAndUser(data);
    if (!member) {
      return response(400, {error: 'A valid room, name, and user ID are required.'});
    }

    const prefix = getRoomPrefix(member.room);
    const userKey = `${prefix}/users/${member.userId}`;
    const user = await store.getJSON(userKey);
    if (user) {
      await store.delete(userKey);
      await writeMessage(store, prefix, generateMessage('Admin', `${user.name} has left.`));
    }

    return response(200, {ok: true});
  }

  return response(400, {error: 'Unknown chat action.'});
};

exports.handler = async (event) => {
  if (event.httpMethod === 'GET' && event.queryStringParameters &&
      event.queryStringParameters.action === 'health') {
    return response(200, {ok: true});
  }

  if (event.httpMethod !== 'POST') {
    return response(405, {error: 'Method not allowed.'});
  }

  let data;
  try {
    data = JSON.parse(event.body || '');
  } catch (error) {
    return response(400, {error: 'Request body must be valid JSON.'});
  }

  try {
    return await handleAction(getStore(STORE_NAME), data);
  } catch (error) {
    console.error('Chat function failed:', error);
    return response(500, {error: 'The chat service is temporarily unavailable.'});
  }
};

exports.handleAction = handleAction;
