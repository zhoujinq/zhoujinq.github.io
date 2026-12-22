const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const progress = fs.readFileSync(path.join(root, 'progress.md'), 'utf8');

function between(start, end) {
  const from = html.indexOf(start);
  assert.notEqual(from, -1, '找不到区块起点：' + start);
  const to = html.indexOf(end, from + start.length);
  assert.notEqual(to, -1, '找不到区块终点：' + end);
  return html.slice(from, to);
}

const RECENT = [
  ['p10', '10', 'AI 灵动岛 · 多 Agent 状态中枢', 'https://github.com/zhoujinq/agent-island', 'shot-island.webp'],
  ['p11', '11', 'OA 群协作治理工作台', 'https://zhoujinq.github.io/oa-group-collab-playbook/', 'shot-oa.webp'],
  ['p12', '12', '反囤积学习工作台', 'https://zhoujinq.github.io/learn-not-hoard/', 'shot-hoard.webp'],
  ['p13', '13', '语音面试模拟教练', 'https://zhoujinq.github.io/voice-interview-coach-skill/', 'shot-voice.webp'],
];

test('v3.8.0 新增「最近做的」一组，10～13 四张卡按顺序排列且各带本地实拍预览', () => {
  const group = between('<div class="grid recent-grid">', '  </section>\n  <section id="about">');
  const cards = group.match(/<article class="card recent"[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 4, '最近做的一组应正好 4 张卡');
  assert.equal((html.match(/<article class="card[^"]*" data-id="p\d+"/g) || []).length, 13, '项目卡总数应为 13');
  RECENT.forEach(([id, no, name, , shot], i) => {
    const card = cards[i];
    assert.ok(card.includes('data-id="' + id + '" data-name="' + name + '"'), '第 ' + (i + 1) + ' 张新卡应为 ' + name);
    assert.ok(card.includes('<span class="card-no">' + no + '</span>'), id + ' 编号应为 ' + no);
    assert.ok(card.includes('<div class="media"><img src="assets/' + shot + '"'), id + ' 应使用本地预览 ' + shot);
    assert.ok(card.includes('aria-label="打开 ' + name + ' 详情"'), id + ' 应有打开详情的无障碍标签');
    assert.ok(fs.existsSync(path.join(root, 'assets', shot)), '缺少预览图 assets/' + shot);
    assert.ok(fs.statSync(path.join(root, 'assets', shot)).size < 120 * 1024, shot + ' 不应超过 120 KB');
  });
  assert.match(html, /<div class="recent-head"><h3>最近做的<\/h3>/);
});

test('新卡沿用原有卡片体系，桌面 4 列、平板 2 列、手机 1 列', () => {
  assert.match(html, /\.recent-grid\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\);gap:18px\}/);
  assert.match(html, /@media \(max-width:900px\)\{\s*\.recent-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html, /@media \(max-width:560px\)\{\.recent-grid\{grid-template-columns:1fr/);
  assert.match(html, /\.card\.recent \.card-foot\{[^}]*white-space:nowrap\}/, '新卡脚注保持单行');
  assert.doesNotMatch(html, /\.card\.recent[^{]*\{[^}]*#[0-9a-f]{3,6}/i, '新卡不另造颜色，沿用 .card 的 token');
});

test('10～13 详情各只贴一条格式合法的原始网址，文字与 href 一致', () => {
  for (const [id, no, name, url] of RECENT) {
    const tpl = between('<template id="tpl-' + id + '">', '</template>');
    assert.ok(tpl.includes('<span class="ov-no">' + no + '</span><h2 class="ov-name">' + name + '</h2>'), id + ' 详情标题与编号应一致');
    const links = [...tpl.matchAll(/<a href="([^"]+)"([^>]*)>([^<]+)<\/a>/g)];
    assert.equal(links.length, 1, id + ' 详情只应有一个外链');
    const [, href, attrs, text] = links[0];
    assert.equal(href, url, id + ' 链接应为 ' + url);
    assert.equal(text, href, id + ' 链接文字应与 href 一致');
    assert.match(attrs, /target="_blank" rel="noopener"/);
    const parsed = new URL(href);
    assert.equal(parsed.protocol, 'https:');
    assert.ok(['github.com', 'zhoujinq.github.io'].includes(parsed.hostname), id + ' 链接域名应为 GitHub 或主页域名');
    assert.doesNotMatch(tpl, /打开网站|ov-state|在线 ·|静态预览/);
    const len = tpl.replace(/<[^>]+>/g, '').replace(/\s/g, '').length;
    assert.ok(len < 300, id + ' 详情 ' + len + ' 字，应与 04～09 一样短');
    for (const label of ['一眼看到的数', '我解决了什么', '栈']) assert.ok(tpl.includes('<h4>' + label + '</h4>'), id + ' 缺少' + label + '段');
  }
});

test('版本号 v3.8.0 在页脚、README 与 progress.md 当前状态保持一致', () => {
  const footer = between('<footer>', '</footer>');
  assert.match(footer, /<span class="ver">v3\.8\.0<\/span>/);
  assert.match(readme, /版本 v3\.8\.0（2026-12-22）/);
  assert.match(progress, /\| 版本 \| \*\*v3\.8\.0\*\* \|/);
  assert.doesNotMatch(html + readme, /v3\.7\.8/, '页面与 README 不应残留旧版本号 v3.7.8');
});

test('README 项目表补齐 10～13，且仍保持零外部资源请求', () => {
  for (const [, no, name] of RECENT) assert.ok(readme.includes('| ' + no + ' | ' + name + ' |'), 'README 缺少 ' + no + ' ' + name);
  assert.doesNotMatch(html, /<(?:script|img|source)\b[^>]*\bsrc="https?:/i);
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref="https?:/i);
});
