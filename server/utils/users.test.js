const test = require('node:test');
const assert = require('node:assert/strict');

const {Users} = require('./users');

test('Users', async (t) => {
  await t.test('adds a user', () => {
    const users = new Users();
    const user = {id: '123', name: 'Andrew', room: 'The Office Fans'};

    users.addUser(user.id, user.name, user.room);

    assert.deepEqual(users.users, [user]);
  });

  await t.test('removes a user', () => {
    const users = new Users();
    users.addUser('1', 'Mike', 'Node Course');
    users.addUser('2', 'Jen', 'React Course');

    const user = users.removeUser('1');

    assert.equal(user.id, '1');
    assert.equal(users.users.length, 1);
  });

  await t.test('does not remove an unknown user', () => {
    const users = new Users();
    users.addUser('1', 'Mike', 'Node Course');

    const user = users.removeUser('99');

    assert.equal(user, undefined);
    assert.equal(users.users.length, 1);
  });

  await t.test('finds a user by ID', () => {
    const users = new Users();
    users.addUser('2', 'Jen', 'React Course');

    assert.equal(users.getUser('2').name, 'Jen');
  });

  await t.test('returns undefined for an unknown ID', () => {
    const users = new Users();

    assert.equal(users.getUser('99'), undefined);
  });

  await t.test('returns names for the requested room', () => {
    const users = new Users();
    users.addUser('1', 'Mike', 'Node Course');
    users.addUser('2', 'Jen', 'React Course');
    users.addUser('3', 'Julie', 'Node Course');

    assert.deepEqual(users.getUserList('Node Course'), ['Mike', 'Julie']);
    assert.deepEqual(users.getUserList('React Course'), ['Jen']);
  });
});
