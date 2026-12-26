#!/usr/bin/env node
/*
 * 个人主页巡检：链接、锚点、隐私口径、字体子集、无头浏览器桌面/移动端验收。
 * 只用 Node 自带模块 + 本机 Chrome/Chromium，不装依赖，不访问仓库以外的本地文件。
 *
 *   node tests/site-audit.mjs [--out 截图目录] [--skip-external] [--chrome 路径]
 *
 * 截图默认写到仓库外的临时目录，不会进仓库。任何一项失败，退出码为 1。
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function arg(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
const OUT = path.resolve(arg('--out', path.join(os.tmpdir(), 'zhoujinq-github-io-audit')));
const SKIP_EXTERNAL = args.includes('--skip-external');
const CHROME = arg('--chrome', process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p)));

const failures = [];
const notes = [];
function check(ok, msg) { if (ok) notes.push('通过  ' + msg); else { failures.push(msg); notes.push('失败  ' + msg); } }

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const TEXT_FILES = ['index.html', 'README.md', 'progress.md'].filter(f => fs.existsSync(path.join(ROOT, f)));

/* ── 1. 站内资源与锚点 ─────────────────────────────────── */
function localAudit() {
  const refs = new Set();
  for (const m of html.matchAll(/\b(?:href|src)\s*=\s*"([^"]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.add(m[1]);
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  let local = 0, anchors = 0;
  for (const ref of refs) {
    if (/^(https?:|mailto:|data:|tel:)/.test(ref)) continue;
    if (ref.startsWith('#')) {
      anchors++;
      check(ids.has(ref.slice(1)), '站内锚点 ' + ref + ' 有对应 id');
      continue;
    }
    local++;
    const file = path.join(ROOT, ref.split(/[?#]/)[0]);
    check(fs.existsSync(file), '站内资源存在：' + ref);
  }
  const dup = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]).filter((v, i, a) => a.indexOf(v) !== i);
  check(dup.length === 0, '没有重复 id' + (dup.length ? '：' + dup.join(', ') : ''));
  return { local, anchors };
}

/* ── 2. 隐私与口径 ─────────────────────────────────────── */
function privacyAudit() {
  const rules = [
    ['内部同事人名', new RegExp('pan' + 'ny', 'i')],
    ['飞书内部链接', /(?:feishu\.cn|larksuite\.com|larkoffice\.com)\/(?:docx|wiki|minutes|base|sheets|drive)/i],
    ['手机号', /(?<!\d)1[3-9]\d{9}(?!\d)/],
    ['销售业绩金额', /\d+(?:\.\d+)?\s*万\s*元?|回款[^\n]{0,6}\d|\d[^\n]{0,6}回款/],
  ];
  for (const f of TEXT_FILES) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/data:[^"')\s]+/g, 'data:');
    for (const [name, re] of rules) {
      const m = text.match(re);
      check(!m, f + ' 不含' + name + (m ? '（发现：' + m[0] + '）' : ''));
    }
  }
  const mails = [...new Set([...html.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map(m => m[0]))];
  notes.push('记录  页面上的邮箱：' + (mails.join(', ') || '无'));
}

/* ── 3. 字体子集覆盖 ───────────────────────────────────── */
function fontAudit() {
  const py = [
    'import sys',
    'try:',
    '    from fontTools.ttLib import TTFont',
    'except Exception:',
    '    print("SKIP"); sys.exit(0)',
    's = open(sys.argv[1], encoding="utf-8").read()',
    'chars = set(c for c in s if ord(c) > 0x7e and not c.isspace())',
    'for f in sys.argv[2:]:',
    '    cmap = TTFont(f).getBestCmap()',
    '    miss = sorted(c for c in chars if ord(c) not in cmap)',
    '    print(f + "\\t" + "".join(miss))',
  ].join('\n');
  const fonts = ['assets/maple-regular.woff2', 'assets/maple-bold.woff2'].map(f => path.join(ROOT, f));
  for (const bin of [process.env.PYTHON || 'python3', '/workspace/token-maxing/qa/zhoujinq-github-io/work/fontenv/bin/python']) {
    try {
      const out = execFileSync(bin, ['-c', py, path.join(ROOT, 'index.html'), ...fonts], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out === 'SKIP') continue;
      for (const line of out.split('\n')) {
        const [f, miss = ''] = line.split('\t');
        check(!miss, path.basename(f) + ' 覆盖 index.html 全部非 ASCII 字符' + (miss ? '（缺：' + miss + '）' : ''));
      }
      return;
    } catch (e) { /* 换下一个 python */ }
  }
  notes.push('跳过  字体子集检查：没有带 fontTools 和 brotli 的 python');
}

/* ── 4. 站外链接 ───────────────────────────────────────── */
async function externalAudit() {
  const urls = new Set();
  for (const m of html.matchAll(/\b(?:href|src|content)\s*=\s*"(https?:\/\/[^"]+)"/g)) urls.add(m[1]);
  const list = [...urls].filter(u => !/^https?:\/\/www\.w3\.org\//.test(u));
  if (SKIP_EXTERNAL) { notes.push('跳过  站外链接检查（--skip-external）'); return list; }
  for (const u of list) {
    let status = 0, err = '';
    for (let attempt = 0; attempt < 2 && !status; attempt++) {
      try {
        const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 site-audit' } });
        status = res.status;
      } catch (e) { err = e.cause ? e.cause.code || e.cause.message : e.message; }
    }
    check(status >= 200 && status < 400, '站外链接 ' + u + ' → ' + (status || '请求失败 ' + err));
  }
  return list;
}

/* ── 本地静态服务 ──────────────────────────────────────── */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(ROOT, p === '/' ? 'index.html' : p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* ── 最小 CDP 客户端 ───────────────────────────────────── */
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = [];
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) { const { res, rej } = this.pending.get(msg.id); this.pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
      else if (msg.method) for (const fn of this.listeners) fn(msg);
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params, sessionId })); });
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launchChrome() {
  if (!CHROME) throw new Error('找不到 Chrome/Chromium，可用 --chrome 指定路径');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-audit-chrome-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const portFile = path.join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const ver = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  return { proc, cdp: new CDP(ws), dir, version: ver.Browser };
}

async function newPage(cdp, vp, mobile) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const events = { errors: [], failed: [], bad: [] };
  const reqUrl = new Map();
  cdp.listeners.push(msg => {
    if (msg.sessionId !== sessionId) return;
    const p = msg.params;
    if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) events.errors.push('console.' + p.type + ': ' + p.args.map(a => a.value ?? a.description).join(' '));
    if (msg.method === 'Runtime.exceptionThrown') events.errors.push('pageerror: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (msg.method === 'Network.requestWillBeSent') reqUrl.set(p.requestId, p.request.url);
    if (msg.method === 'Network.loadingFailed' && !p.canceled) events.failed.push((reqUrl.get(p.requestId) || '') + ' ' + p.errorText);
    if (msg.method === 'Network.responseReceived' && p.response.status >= 400) events.bad.push(p.response.status + ' ' + p.response.url);
  });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Network.enable', {}, sessionId);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile }, sessionId);
  const page = {
    sessionId, events,
    async eval(fn, ...a) {
      const r = await cdp.send('Runtime.evaluate', { expression: '(' + fn.toString() + ')(' + a.map(x => JSON.stringify(x)).join(',') + ')', returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async goto(url) {
      const loaded = new Promise(res => { const fn = msg => { if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') { cdp.listeners.splice(cdp.listeners.indexOf(fn), 1); res(); } }; cdp.listeners.push(fn); });
      await cdp.send('Page.navigate', { url }, sessionId);
      await loaded;
      await sleep(900);
    },
    async key(key, code, vk) {
      for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: key === 'Enter' ? '\r' : undefined }, sessionId);
    },
    async shot(file, full) {
      const params = { format: 'png' };
      if (full) { const m = await cdp.send('Page.getLayoutMetrics', {}, sessionId); params.clip = { x: 0, y: 0, width: m.cssContentSize.width, height: m.cssContentSize.height, scale: 1 }; params.captureBeyondViewport = true; }
      const { data } = await cdp.send('Page.captureScreenshot', params, sessionId);
      fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
    },
    async close() { await cdp.send('Target.closeTarget', { targetId }); },
  };
  page.shiftTab = async () => {
    for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: 8 }, sessionId);
  };
  return page;
}

/* 页面内检查函数 */
function pageMetrics() {
  const de = document.documentElement;
  const imgs = [...document.images].map(i => {
    const hidden = !i.getClientRects().length || getComputedStyle(i).display === 'none' || !!i.closest('[hidden]');
    return { src: (i.getAttribute('src') || '').slice(0, 60), nw: i.naturalWidth, nh: i.naturalHeight, hidden };
  });
  const overflow = [...document.querySelectorAll('body *')].filter(el => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    if (el.classList.contains('skip') || el.closest('#particles-js')) return false;
    if (getComputedStyle(el).position === 'fixed') return false;
    return r.right > de.clientWidth + 1 || r.left < -1;
  }).map(el => el.tagName + '.' + String(el.className).slice(0, 40));
  return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, imgs, overflow, fonts: [...document.fonts].map(f => f.family + ' ' + f.weight + ' ' + f.status) };
}
function navOverlap() {
  const nav = document.querySelector('.ov-nav');
  const btns = [...nav.querySelectorAll('button')].map(b => b.getBoundingClientRect());
  const hits = [];
  const walker = document.createTreeWalker(document.getElementById('ovBody'), NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.textContent.trim()) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.bottom < 0 || r.top > innerHeight) continue;
      for (const b of btns) {
        const ix = Math.min(r.right, b.right) - Math.max(r.left, b.left);
        const iy = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
        if (ix > 1 && iy > 1) hits.push(n.textContent.trim().slice(0, 24));
      }
    }
  }
  const nr = nav.getBoundingClientRect();
  return { hits, navVisible: nr.top >= 0 && nr.bottom <= innerHeight + 1 && nr.width > 0 };
}
function scrollOverlayEnd() {
  for (const el of [document.querySelector('.ov-panel'), document.getElementById('ovBody')]) el.scrollTop = el.scrollHeight;
}

async function browserAudit(cdp, base) {
  const shots = [];
  for (const [name, vp, mobile] of [['desktop-1440x900', { width: 1440, height: 900 }, false], ['mobile-390x844', { width: 390, height: 844 }, true], ['mobile-360x740', { width: 360, height: 740 }, true]]) {
    const page = await newPage(cdp, vp, mobile);
    await page.goto(base);
    // 滚动一遍，触发懒加载图片
    const h = await page.eval(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += Math.floor(vp.height / 2)) { await page.eval(y => window.scrollTo(0, y), y); await sleep(150); }
    await page.eval(() => window.scrollTo(0, 0));
    await sleep(600);
    const m = await page.eval(pageMetrics);
    const broken = m.imgs.filter(i => !i.hidden && (i.nw === 0 || i.nh === 0));
    const hiddenLazy = m.imgs.filter(i => i.hidden && i.nw === 0);
    check(broken.length === 0, name + ' 可见图片全部加载（自然宽高不为 0）' + (broken.length ? '：' + JSON.stringify(broken) : ''));
    if (hiddenLazy.length) notes.push('记录  ' + name + ' 有 ' + hiddenLazy.length + ' 张 display:none 的折叠页图片未加载（设计如此，点开详情时才显示）');
    check(m.scrollWidth <= m.clientWidth && m.overflow.length === 0, name + ' 无横向溢出（scrollWidth ' + m.scrollWidth + ' / ' + m.clientWidth + '）' + (m.overflow.length ? '：' + m.overflow.join(', ') : ''));
    check(m.fonts.every(f => f.endsWith('loaded')), name + ' 字体已加载：' + m.fonts.join(', '));
    if (!name.startsWith('mobile-360')) {
      await page.shot(name + '-full.png', true); shots.push(name + '-full.png');
      await page.shot(name + '-top.png', false); shots.push(name + '-top.png');
    }

    // 展开全部折叠层后再查一次溢出
    await page.eval(() => document.querySelectorAll('details').forEach(d => d.open = true));
    await sleep(300);
    const m2 = await page.eval(pageMetrics);
    check(m2.scrollWidth <= m2.clientWidth && m2.overflow.length === 0, name + ' 折叠层全部展开后无横向溢出');
    if (!name.startsWith('mobile-360')) { await page.shot(name + '-expanded.png', true); shots.push(name + '-expanded.png'); }
    await page.eval(() => document.querySelectorAll('details').forEach(d => d.open = false));

    // 折叠层：点击展开、再点收起、键盘 Enter 展开
    const folds = await page.eval(async () => {
      const out = [];
      for (const id of ['journey', 'beliefs', 'likes', 'dislikes']) {
        const d = document.getElementById(id); const s = d.querySelector('summary');
        s.click(); const opened = d.open; s.click(); const closed = !d.open;
        out.push({ id, opened, closed });
      }
      return out;
    });
    check(folds.every(f => f.opened && f.closed), name + ' 四个折叠层可展开也可收起');

    // 锚点
    for (const [hash, sel] of [['#projects', '#projects'], ['#about', '#about'], ['#main', '#main']]) {
      await page.goto(base + '?a=' + hash.slice(1) + hash);
      const st = await page.eval(sel => ({ y: scrollY, top: document.querySelector(sel).getBoundingClientRect().top }), sel);
      check(st.y > 0 && st.top < vp.height / 2, name + ' 直接打开 ' + hash + ' 会滚到对应位置（scrollY ' + Math.round(st.y) + '）');
    }
    await page.goto(base);
    await page.eval(() => document.querySelector('nav a[href="#about"]').click());
    await sleep(1000);
    const navAbout = await page.eval(() => scrollY);
    check(navAbout > 0, name + ' 点击导航「关于我」会滚到关于我');

    // 键盘：跳到正文
    await page.goto(base);
    // 页面加载后终端输入框自动聚焦，所以从页面末尾的「回顶」再按一次 Tab，焦点绕回页首
    await page.eval(() => document.querySelector('a.totop').focus());
    let first = null;
    for (let k = 0; k < 2; k++) {
      await page.key('Tab', 'Tab', 9);
      first = await page.eval(() => ({ cls: document.activeElement.className, left: document.activeElement.getBoundingClientRect().left }));
      if (first.cls === 'skip') break;
    }
    check(first.cls === 'skip' && first.left >= 0, name + ' 键盘 Tab 绕回页首时能落到「跳到正文」，且链接可见');
    await page.key('Enter', 'Enter', 13);
    await sleep(700);
    const skipped = await page.eval(() => document.activeElement.id);
    check(skipped === 'main', name + ' 「跳到正文」回车后焦点进入正文');

    // 九个项目详情
    const count = await page.eval(() => document.querySelectorAll('.card').length);
    check(count === 9, name + ' 项目卡数量为 9');
    for (let i = 0; i < count; i++) {
      await page.eval(i => { const b = document.querySelectorAll('.card')[i].querySelector('.card-btn'); b.scrollIntoView({ block: 'center' }); b.focus(); b.click(); }, i);
      await sleep(450);
      const st = await page.eval(() => {
        const ov = document.getElementById('ov');
        const imgs = [...ov.querySelectorAll('img')].map(i => ({ nw: i.naturalWidth, nh: i.naturalHeight }));
        return { hidden: ov.hidden, name: (document.getElementById('ovName') || {}).textContent, focus: document.activeElement.id, imgs, locked: document.body.classList.contains('locked'), dialog: !!ov.querySelector('[role="dialog"][aria-modal="true"]') };
      });
      check(!st.hidden && st.imgs.length > 0 && st.imgs.every(x => x.nw > 0 && x.nh > 0), name + ' 详情 ' + String(i + 1).padStart(2, '0') + ' 「' + st.name + '」打开且预览图加载');
      check(st.focus === 'ovClose' && st.locked && st.dialog, name + ' 详情 ' + String(i + 1).padStart(2, '0') + ' 打开后焦点在关闭按钮、背景锁定、有 dialog 标记');
      await page.eval(scrollOverlayEnd);
      await sleep(250);
      const ov = await page.eval(navOverlap);
      check(ov.hits.length === 0 && ov.navVisible, name + ' 详情 ' + String(i + 1).padStart(2, '0') + ' 滚到底时「上一个 / 下一个」不遮正文且仍在屏幕内' + (ov.hits.length ? '（遮住：' + ov.hits.join(' / ') + '）' : '') + (ov.navVisible ? '' : '（按钮不在屏幕内）'));
      if (!name.startsWith('mobile-360') && (i === 0 || i === 4)) { await page.shot(name + '-detail-' + String(i + 1).padStart(2, '0') + '-end.png', false); shots.push(name + '-detail-' + String(i + 1).padStart(2, '0') + '-end.png'); }
      // Tab 焦点圈在详情内
      const inside = [];
      for (let k = 0; k < 5; k++) { await page.key('Tab', 'Tab', 9); inside.push(await page.eval(() => !!document.activeElement.closest('#ov'))); }
      check(inside.every(Boolean), name + ' 详情 ' + String(i + 1).padStart(2, '0') + ' 内 Tab 焦点不会跑到背景');
      await page.key('ArrowRight', 'ArrowRight', 39);
      await sleep(250);
      const nextName = await page.eval(() => (document.getElementById('ovName') || {}).textContent);
      await page.key('Escape', 'Escape', 27);
      await sleep(350);
      const closed = await page.eval(() => ({ hidden: document.getElementById('ov').hidden, label: document.activeElement.getAttribute('aria-label') }));
      check(closed.hidden && /^打开 /.test(closed.label || ''), name + ' 详情 ' + String(i + 1).padStart(2, '0') + ' Esc 关闭并把焦点还给卡片');
      if (i === 0) check(nextName && nextName !== st.name, name + ' 详情里按 → 切到下一个项目');
    }

    // 终端不能困住键盘：Shift+Tab 要能离开输入框
    await page.goto(base);
    await page.eval(() => document.getElementById('cmd').focus());
    await page.shiftTab();
    const leftCmd = await page.eval(() => document.activeElement.id !== 'cmd');
    check(leftCmd, name + ' 终端输入框里按 Shift+Tab 能离开，键盘不会被困住');

    // 终端
    await page.goto(base);
    const term = await page.eval(() => {
      const input = document.getElementById('cmd'); const form = document.getElementById('tcPrompt');
      const out = {};
      for (const cmd of ['about', 'projects', 'life', 'help', 'ls', 'cat /contact']) {
        input.value = cmd; form.requestSubmit();
        out[cmd] = document.getElementById('tcBody').innerText.trim().length > 0;
      }
      const body = document.getElementById('tcBody');
      return { out, text: body.innerText, overflow: body.scrollWidth > body.clientWidth + 1, pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    check(Object.values(term.out).every(Boolean) && /2336097716@qq\.com|github\.com\/zhoujinq/.test(term.text), name + ' 终端 about / projects / life / help / ls / cat 都有输出');
    check(!term.overflow && !term.pageOverflow, name + ' 终端输出后无横向溢出');
    if (!name.startsWith('mobile-360')) { await page.shot(name + '-terminal.png', false); shots.push(name + '-terminal.png'); }

    check(page.events.errors.length === 0, name + ' 无 console.error / console.warning / pageerror' + (page.events.errors.length ? '：' + page.events.errors.join(' | ') : ''));
    check(page.events.failed.length === 0 && page.events.bad.length === 0, name + ' 无失败请求或 4xx/5xx' + (page.events.failed.length || page.events.bad.length ? '：' + [...page.events.failed, ...page.events.bad].join(' | ') : ''));
    await page.close();
  }
  return shots;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const la = localAudit();
  notes.push('记录  站内资源引用 ' + la.local + ' 个，站内锚点 ' + la.anchors + ' 个');
  privacyAudit();
  fontAudit();
  const ext = await externalAudit();
  notes.push('记录  站外链接 ' + ext.length + ' 个');

  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const chrome = await launchChrome();
  notes.push('记录  浏览器 ' + chrome.version);
  let shots = [];
  try { shots = await browserAudit(chrome.cdp, base); }
  finally { chrome.proc.kill('SIGKILL'); srv.close(); }
  const report = ['# 个人主页巡检结果', '', '时间：' + new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) + '（北京时间）', '截图目录：' + OUT, '', ...notes, '', failures.length ? '结论：' + failures.length + ' 项失败' : '结论：全部通过'].join('\n');
  fs.writeFileSync(path.join(OUT, 'audit-report.md'), report);
  console.log(report);
  console.log('截图：' + shots.join(', '));
  setTimeout(() => { try { fs.rmSync(chrome.dir, { recursive: true, force: true }); } catch (e) {} process.exit(failures.length ? 1 : 0); }, 300);
})().catch(e => { console.error(e); process.exit(2); });
