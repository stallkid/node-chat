const test = require('node:test');
const assert = require('node:assert/strict');

const {isRealString} = require('./validation');

test('isRealString rejects non-string values', () => {
  assert.equal(isRealString(98), false);
});

test('isRealString rejects strings containing only spaces', () => {
  assert.equal(isRealString('    '), false);
});

test('isRealString accepts a string containing non-space characters', () => {
  assert.equal(isRealString('D'), true);
});
