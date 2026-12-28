const test = require('node:test');
const assert = require('node:assert/strict');

const {generateMessage, generateLocationMessage} = require('./message');

test('generateMessage returns the sender and text with a timestamp', () => {
  const message = generateMessage('Jen', 'Some message');

  assert.equal(typeof message.createdAt, 'number');
  assert.equal(message.from, 'Jen');
  assert.equal(message.text, 'Some message');
});

test('generateLocationMessage returns a map link with a timestamp', () => {
  const message = generateLocationMessage('Deb', 15, 19);

  assert.equal(typeof message.createdAt, 'number');
  assert.equal(message.from, 'Deb');
  assert.equal(message.url, 'https://www.google.com/maps?q=15,19');
});
