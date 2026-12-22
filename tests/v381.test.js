
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const progress = fs.readFileSync(path.join(root, 'progress.md'), 'utf8');

test('v3.8.1 已彻底移除「最近做的」10～13，页面、README 与素材都不留痕迹', () => {
  assert.doesNotMatch(html, /recent-head|recent-grid|card recent|最近做的/);
  for (const id of ['p10', 'p11', 'p12', 'p13']) {
    assert.ok(!html.includes('data-id="' + id + '"'), '不应再有卡片 ' + id);
    assert.ok(!html.includes('tpl-' + id), '不应再有详情 ' + id);
  }
  for (const name of ['AI 灵动岛', 'OA 群协作', '反囤积学习', '语音面试', 'agent-island', 'oa-group-collab-playbook', 'learn-not-hoard', 'voice-interview-coach-skill']) {
    assert.ok(!html.includes(name) && !readme.includes(name), '不应再出现 ' + name);
  }
  for (const f of ['shot-island.webp', 'shot-oa.webp', 'shot-hoard.webp', 'shot-voice.webp']) {
    assert.ok(!fs.existsSync(path.join(root, 'assets', f)), '应删除预览图 ' + f);
  }
  assert.equal((html.match(/<article class="card[^"]*" data-id="p\d+"/g) || []).length, 9, '项目卡应恢复为 9 张');
  assert.match(html, /9 个项目 · 都能点开/);
});

test('版本号 v3.8.1 在页脚、README 与 progress.md 当前状态保持一致', () => {
  const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
  assert.match(footer, /<span class="ver">v3\.8\.1<\/span>/);
  assert.match(readme, /版本 v3\.8\.1（2026-12-22）/);
  assert.match(progress, /\| 版本 \| \*\*v3\.8\.1\*\* \|/);
  assert.doesNotMatch(html + readme, /v3\.8\.0|v3\.7\.8/, '页面与 README 不应残留旧版本号');
});

test('04～06 预览仍是原来的文件与引用方式', () => {
  assert.match(html, /<img src="assets\/shot-growing\.svg"[^>]*alt="Personal AI 会成长的个人助手界面预览"/);
  assert.match(html, /<img src="assets\/shot-book\.webp"/);
  assert.match(html, /<img src="assets\/shot-eat\.webp"/);
  const svg = fs.readFileSync(path.join(root, 'assets', 'shot-growing.svg'), 'utf8');
  assert.match(svg, /data:image\/webp;base64,/);
  for (const f of ['shot-book.webp', 'shot-eat.webp']) {
    const b = fs.readFileSync(path.join(root, 'assets', f));
    assert.equal(b.slice(0, 4).toString(), 'RIFF', f + ' 应为 WebP');
    assert.equal(b.slice(8, 12).toString(), 'WEBP', f + ' 应为 WebP');
  }
});
