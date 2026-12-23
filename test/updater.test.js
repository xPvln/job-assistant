'use strict';
const assert = require('assert'); const Module = require('module'); const load = Module._load;
Module._load = function (r, ...a) { return r === 'electron' ? { app: { isPackaged: false, getVersion: () => '0.6.1' }, net: {} } : load.call(this, r, ...a); };
const u = require('../src/main/updater');
assert.ok(u.newer('0.6.2', '0.6.1') && u.newer('v0.10.0', '0.9.9') && u.newer('1.0.0', '0.9.9'));
assert.ok(!u.newer('0.6.1', '0.6.1') && !u.newer('0.6.0', '0.6.1') && !u.newer('', '0.6.1'));
assert.strictEqual(u.install(), false);
console.log('updater: all tests passed');
