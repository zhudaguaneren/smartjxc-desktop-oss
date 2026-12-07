'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const lists = new Set(['products', 'customers', 'sales', 'quotes', 'purchase', 'deliveries', 'finance-logs']);
const pageSizes = new Set([10, 20, 50, 100]);
const viewKeys = ['keyword', 'status', 'customerId', 'supplierId', 'startDate', 'endDate'];
const filename = 'desktop-list-preferences-v1.json';
const maximumBytes = 64 * 1024;
const fail = () => { throw new Error('本机列表偏好无法读取或保存'); };
function object(value, keys) {
  if (!value || Object.prototype.toString.call(value) !== '[object Object]') fail();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) fail();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !keys.includes(key) || !Object.hasOwn(descriptors[key], 'value'))) fail();
}
function normalizeView(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value)) fail();
  const input = new URLSearchParams(value), output = new URLSearchParams();
  for (const key of viewKeys) {
    const text = input.get(key);
    if (text) { if (/[\x00-\x1f\x7f]/.test(text)) fail(); output.set(key, text); }
  }
  const result = output.toString(); if (result.length > 4096) fail(); return result;
}
function preferences(value, canonical = false) {
  object(value, ['pageSize', 'defaultView']); const result = {};
  if (value.pageSize !== undefined) { if (!pageSizes.has(value.pageSize)) fail(); result.pageSize = value.pageSize; }
  if (value.defaultView !== undefined) { result.defaultView = normalizeView(value.defaultView); if (canonical && result.defaultView !== value.defaultView) fail(); }
  return result;
}
function request(input, write) {
  object(input, write ? ['userId', 'list', 'patch'] : ['userId', 'list']);
  // 当前单机基线唯一管理员固定为1；不因renderer传入另一个正整数而建立新身份。
  if (input.userId !== 1 || !lists.has(input.list)) fail();
  return { key: input.userId + ':' + input.list, ...(write ? { patch: preferences(input.patch) } : {}) };
}
function sameNode(left, right) { return left.dev === right.dev && left.ino === right.ino; }
function sameFile(left, right) { return sameNode(left, right) && left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs; }
function directories(directory) {
  for (let current = directory; ; current = path.dirname(current)) {
    const info = fs.lstatSync(current); if (!info.isDirectory() || info.isSymbolicLink()) fail();
    if (path.dirname(current) === current) break;
  }
}
function ordinary(info) { if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size < 1 || info.size > maximumBytes) fail(); }
function document(value) {
  object(value, ['version', 'entries']); if (value.version !== 1) fail();
  object(value.entries, Object.keys(value.entries || {})); const keys = Object.keys(value.entries);
  if (keys.length > 128) fail(); const entries = Object.create(null);
  for (const key of keys) {
    const match = /^([1-9][0-9]*):([a-z-]+)$/.exec(key); if (!match) fail();
    request({ userId: Number(match[1]), list: match[2] }, false); entries[key] = preferences(value.entries[key], true);
  }
  return { version: 1, entries };
}
function createDesktopListPreferenceStore(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || path.normalize(directory) !== directory || /[\x00-\x1f]/.test(directory)) fail();
  directories(directory); const root = fs.realpathSync.native(directory); directories(root);
  const rootIdentity = fs.lstatSync(root), target = path.join(root, filename);
  const guard = () => { directories(root); if (!sameNode(rootIdentity, fs.lstatSync(root))) fail(); };
  function readDocument() {
    guard(); let before;
    try { before = fs.lstatSync(target); } catch (error) { if (error.code === 'ENOENT') return { value: { version: 1, entries: Object.create(null) }, identity: null }; throw error; }
    ordinary(before); const descriptor = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const opened = fs.fstatSync(descriptor); ordinary(opened); if (!sameFile(before, opened)) fail();
      const bytes = Buffer.alloc(maximumBytes + 1); let count = 0, n;
      while ((n = fs.readSync(descriptor, bytes, count, bytes.length - count, null)) > 0) { count += n; if (count > maximumBytes) fail(); }
      const after = fs.fstatSync(descriptor); if (count !== opened.size || !sameFile(opened, after) || !sameFile(after, fs.lstatSync(target))) fail();
      guard(); return { value: document(JSON.parse(bytes.toString('utf8', 0, count))), identity: after };
    } finally { fs.closeSync(descriptor); }
  }
  function unchanged(identity) {
    guard(); let current;
    try { current = fs.lstatSync(target); } catch (error) { if (error.code === 'ENOENT' && identity === null) return; throw error; }
    ordinary(current); if (identity === null || !sameFile(identity, current)) fail();
  }
  return Object.freeze({
    read(input) { const { key } = request(input, false); return { ...(readDocument().value.entries[key] || {}) }; },
    write(input) {
      const { key, patch } = request(input, true), prior = readDocument();
      // undefined 明确清除单一偏好；未提供的键保留。不会引入认证缓存。
      const next = { ...(prior.value.entries[key] || {}), ...patch };
      for (const name of ['pageSize', 'defaultView']) if (Object.hasOwn(input.patch, name) && input.patch[name] === undefined) delete next[name];
      prior.value.entries[key] = preferences(next); const value = document(prior.value);
      const bytes = Buffer.from(JSON.stringify(value) + '\n'); if (bytes.length > maximumBytes) fail();
      const temporary = path.join(root, '.desktop-list-preferences-' + randomUUID() + '.tmp'); let identity, descriptor;
      try {
        guard(); descriptor = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600);
        identity = fs.fstatSync(descriptor); fs.writeFileSync(descriptor, bytes); fs.fsyncSync(descriptor); fs.closeSync(descriptor); descriptor = undefined;
        unchanged(prior.identity);
        if (prior.identity === null) { fs.linkSync(temporary, target); fs.unlinkSync(temporary); }
        else fs.renameSync(temporary, target);
        identity = undefined;
        // Windows 不支持通过普通目录 fd 执行 fsync；文件已在发布前 Flush。
        if (process.platform !== 'win32') { const fd = fs.openSync(root, fs.constants.O_RDONLY); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
        if (JSON.stringify(readDocument().value) !== JSON.stringify(value)) fail();
      } finally {
        if (descriptor !== undefined) fs.closeSync(descriptor);
        if (identity) { try { if (sameNode(identity, fs.lstatSync(temporary))) fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
      }
    },
  });
}
module.exports = { createDesktopListPreferenceStore };
