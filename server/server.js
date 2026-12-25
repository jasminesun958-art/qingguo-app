#!/usr/bin/env node
/* =========================================================
   小猪日记 · 健康数据小后端
   - 零依赖，Node 18+ 直接跑：node server.js
   - 数据存在 server/data/db.json
   - 环境变量：
       PORT        端口，默认 8787
       DATA_DIR    数据目录，默认 ./data
       INVITE_CODE 邀请码，设置后领令牌必须带对邀请码
       CORS_ORIGIN 允许的跨域来源，默认 *
       TZ_OFFSET   时区偏移小时数，默认 8（东八区）
   ========================================================= */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const INVITE_CODE = process.env.INVITE_CODE || '';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const TZ_OFFSET = Number(process.env.TZ_OFFSET ?? 8);

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- 存储 ---------- */
let db = { users: {}, health: {} };
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  db.users = db.users || {};
  db.health = db.health || {};
} catch (e) { /* 首次启动没有数据文件 */ }

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
    } catch (e) { console.error('写入数据文件失败:', e.message); }
  }, 50);
}

/* ---------- 工具 ---------- */
function todayInTZ() {
  const now = new Date(Date.now() + TZ_OFFSET * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': CORS_ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, corsHeaders()));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => {
      raw += c;
      if (raw.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function tokenFrom(req, url) {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return url.searchParams.get('token') || '';
}

/* 把 "跑步:30,骑行:45:260" 解析成 [{type, minutes, kcal?}] */
function parseWorkouts(str) {
  if (!str) return null;
  return String(str)
    .split(/[,，]/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const parts = s.split(/[:：]/);
      const type = (parts[0] || '').trim();
      const minutes = Number(parts[1]);
      if (!type || !isFinite(minutes) || minutes <= 0) return null;
      const w = { type, minutes: Math.round(minutes) };
      if (parts[2] !== undefined && parts[2] !== '' && isFinite(Number(parts[2]))) {
        w.kcal = Math.round(Number(parts[2]));
      }
      return w;
    })
    .filter(Boolean);
}

function upsertHealth(token, date, patch) {
  if (!db.health[token]) db.health[token] = {};
  const cur = db.health[token][date] || { steps: 0, workouts: [] };
  if (patch.steps !== undefined) cur.steps = Math.max(0, Math.round(Number(patch.steps) || 0));
  if (patch.workouts !== undefined) cur.workouts = patch.workouts;
  cur.updatedAt = new Date().toISOString();
  db.health[token][date] = cur;
  persist();
  return cur;
}

/* ---------- 路由 ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    return res.end();
  }

  try {
    // 健康检查
    if (url.pathname === '/api/ping' && req.method === 'GET') {
      return send(res, 200, { ok: true, service: 'qingguo-server', time: new Date().toISOString() });
    }

    // 领取令牌
    if (url.pathname === '/api/register' && req.method === 'POST') {
      const body = await readBody(req);
      if (INVITE_CODE && String(body.invite || '') !== INVITE_CODE) {
        return send(res, 403, { error: '邀请码不正确' });
      }
      const token = 't_' + crypto.randomBytes(16).toString('hex');
      const name = String(body.name || '朋友').slice(0, 20);
      db.users[token] = { name, createdAt: new Date().toISOString() };
      persist();
      return send(res, 200, { token, name });
    }

    // 查询自己
    if (url.pathname === '/api/me' && req.method === 'GET') {
      const token = tokenFrom(req, url);
      if (!token || !db.users[token]) return send(res, 401, { error: '未授权' });
      return send(res, 200, { name: db.users[token].name });
    }

    // 读健康记录
    if (url.pathname === '/api/health' && req.method === 'GET') {
      const token = tokenFrom(req, url);
      if (!token || !db.users[token]) return send(res, 401, { error: '未授权' });
      const from = url.searchParams.get('from') || '';
      const to = url.searchParams.get('to') || '';
      const days = db.health[token] || {};
      const records = Object.keys(days)
        .filter(d => (!from || d >= from) && (!to || d <= to))
        .sort()
        .map(d => Object.assign({ date: d }, days[d]));
      return send(res, 200, { records });
    }

    // 写健康记录（JSON）
    if (url.pathname === '/api/health' && req.method === 'POST') {
      const token = tokenFrom(req, url);
      if (!token || !db.users[token]) return send(res, 401, { error: '未授权' });
      const body = await readBody(req);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : todayInTZ();
      const patch = {};
      if (body.steps !== undefined) patch.steps = body.steps;
      if (Array.isArray(body.workouts)) {
        patch.workouts = body.workouts
          .map(w => {
            const item = { type: String(w.type || '运动'), minutes: Math.round(Number(w.minutes) || 0) };
            if (w.kcal !== undefined && isFinite(Number(w.kcal))) item.kcal = Math.round(Number(w.kcal));
            return item;
          })
          .filter(w => w.minutes > 0);
      }
      const rec = upsertHealth(token, date, patch);
      return send(res, 200, { ok: true, date, record: rec });
    }

    // iOS 快捷指令专用：GET 一行 URL 就能上报
    // /api/shortcut?token=xxx&steps=8000&workouts=跑步:30,骑行:45
    if (url.pathname === '/api/shortcut' && req.method === 'GET') {
      const token = tokenFrom(req, url);
      if (!token || !db.users[token]) return send(res, 401, { error: '未授权' });
      const qDate = url.searchParams.get('date') || '';
      const date = /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayInTZ();
      const patch = {};
      if (url.searchParams.has('steps')) patch.steps = url.searchParams.get('steps');
      const workouts = parseWorkouts(url.searchParams.get('workouts'));
      if (workouts) patch.workouts = workouts;
      if (patch.steps === undefined && patch.workouts === undefined) {
        return send(res, 400, { error: '需要 steps 或 workouts 参数' });
      }
      const rec = upsertHealth(token, date, patch);
      return send(res, 200, { ok: true, date, steps: rec.steps, workouts: rec.workouts.length });
    }

    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 400, { error: e.message || 'bad request' });
  }
});

server.listen(PORT, () => {
  console.log(`小猪日记后端已启动: http://localhost:${PORT}`);
  console.log(`数据文件: ${DB_FILE}`);
  if (!INVITE_CODE) {
    console.log('提示: 未设置 INVITE_CODE，任何人都能领取令牌；公开部署时建议设置');
  }
});
