const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function createShell() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const match = html.match(/<script id="shell-engine">([\s\S]*?)<\/script>/);
  assert.ok(match, 'index.html 应包含可独立测试的 shell-engine 脚本');
  const module = { exports: {} };
  new Function('module', 'exports', match[1])(module, module.exports);
  return module.exports.create();
}

function ok(shell, input) {
  const result = shell.execute(input);
  assert.equal(result.ok, true, `${input} 应执行成功：${result.text}`);
  return result;
}

function bad(shell, input) {
  const result = shell.execute(input);
  assert.equal(result.ok, false, `${input} 应明确报错`);
  assert.ok(result.text.length > 0, `${input} 的错误反馈不能为空`);
  return result;
}

test('echo、引号和基础转义', () => {
  const shell = createShell();
  assert.equal(ok(shell, "echo 'hello world'").text, 'hello world');
  assert.equal(ok(shell, "echo -e 'one\\ntwo'").text, 'one\ntwo');
});

test('printf、sort、uniq 组成基础管道', () => {
  const shell = createShell();
  assert.equal(ok(shell, "printf '%s\\n' banana apple banana | sort | uniq -c").text, '      1 apple\n      2 banana');
});

test('wc 统计上一段管道的行数', () => {
  const shell = createShell();
  assert.equal(ok(shell, "echo -e 'one\\ntwo' | wc -l").text.trim(), '2');
});

test('cat、head、tail 读取站点虚拟文本', () => {
  const shell = createShell();
  const about = ok(shell, 'cat about').text.split('\n');
  assert.equal(ok(shell, 'cat about | head -n 2').text, about.slice(0, 2).join('\n'));
  const life = ok(shell, 'cat life').text.split('\n');
  assert.equal(ok(shell, 'tail -n +3 life').text, life.slice(2).join('\n'));
});

test('grep 字面搜索、忽略大小写与行号', () => {
  const shell = createShell();
  const result = ok(shell, "grep -in 'ai' about").text;
  assert.match(result, /^2:/);
  assert.match(result, /AI Native/);
  assert.equal(ok(shell, "grep -c '不存在' about").text, '0');
});

test('find、tree 与虚拟目录', () => {
  const shell = createShell();
  const files = ok(shell, 'find . -maxdepth 1 -type f').text;
  assert.match(files, /\.\/about/);
  assert.match(files, /\.\/life/);
  assert.match(ok(shell, 'tree').text, /projects/);
});

test('cd、pwd、ls 使用虚拟路径，不读取真实磁盘', () => {
  const shell = createShell();
  assert.equal(ok(shell, 'cd /projects').text, '');
  assert.equal(ok(shell, 'pwd').text, '/projects');
  assert.match(ok(shell, 'ls').text, /01/);
  assert.equal(shell.prompt(), 'zjq : /projects $');
  ok(shell, 'cd ..');
  assert.equal(ok(shell, 'pwd').text, '/');
});

test('cut 与 tr 处理上一段管道文本', () => {
  const shell = createShell();
  assert.equal(ok(shell, "printf 'name:score\\nzjq:42\\n' | cut -d: -f1").text, 'name\nzjq');
  assert.equal(ok(shell, "echo hello | tr '[:lower:]' '[:upper:]'").text, 'HELLO');
});

test('basename、dirname、realpath 规范化路径', () => {
  const shell = createShell();
  assert.equal(ok(shell, 'basename /projects/01').text, '01');
  assert.equal(ok(shell, 'dirname /projects/01').text, '/projects');
  assert.equal(ok(shell, 'realpath ./about').text, '/about');
});

test('stat 与 du 只报告虚拟文档大小', () => {
  const shell = createShell();
  assert.match(ok(shell, "stat -c '%n %s bytes' about").text, /^\/about \d+ bytes$/);
  assert.match(ok(shell, 'du -b about').text, /^\d+\s+\/about$/);
});

test('history 支持查看、清空与 !! 重跑', () => {
  const shell = createShell();
  ok(shell, 'echo first');
  assert.equal(ok(shell, '!!').text, 'first');
  assert.match(ok(shell, 'history').text, /echo first/);
  ok(shell, 'history -c');
  assert.equal(ok(shell, 'history').text, '');
});

test('more 与 less 能读取内容', () => {
  const shell = createShell();
  assert.equal(ok(shell, 'more about').text, ok(shell, 'cat about').text);
  assert.equal(ok(shell, 'less life').text, ok(shell, 'cat life').text);
});

test('ps 与 neofetch 只描述页面虚拟会话', () => {
  const shell = createShell();
  assert.match(ok(shell, 'ps -ef').text, /virtual-shell/);
  const info = ok(shell, 'neofetch --stdout').text;
  assert.match(info, /静态主页/);
  assert.doesNotMatch(info, /CPU|内存|显卡|Windows|macOS|Linux/);
});

test('页面命令在终端内返回简介，不跳转页面', () => {
  const shell = createShell();
  for (const command of ['about', 'life']) {
    const result = ok(shell, command);
    assert.equal(result.action, null, `${command} 不应触发页面动作`);
    const length = result.text.replace(/\s/g, '').length;
    assert.ok(length >= 100 && length <= 200, `${command} 应返回 100～200 字，当前为 ${length}`);
  }
  assert.equal(ok(shell, 'links').action, null);
  assert.match(ok(shell, 'links').text, /2336097716@qq\.com/);
  assert.equal(ok(shell, 'index').action, null);
  assert.match(ok(shell, 'index').text, /站点目录/);
  assert.equal(ok(shell, 'exit').action, null);
  assert.match(ok(shell, 'exit').text, /不会关闭或离开页面/);
  assert.deepEqual(ok(shell, 'clear').action, { type: 'clear' });
});

test('projects 返回完整十三项，前三项详介且后十项简短', () => {
  const shell = createShell();
  const result = ok(shell, 'projects');
  assert.equal(result.action, null);
  const blocks = result.text.split('\n\n');
  const names = ['销售助手 · 客户管理系统', 'AI 模型斩杀线', '日语 N1 备考教练', 'Personal AI · 会成长的个人助手', '个人理财投资助手', '外卖吃啥', '破万卷', 'API 商机雷达', '简历工坊 Pro'];
  names.push('AI 灵动岛 · 多 Agent 状态中枢', 'OA 群协作治理工作台', '反囤积学习工作台', '语音面试模拟教练');
  assert.equal(blocks.length, 13, `projects 应输出十三段，当前为 ${blocks.length} 段`);
  names.forEach((name, i) => {
    const number = String(i + 1).padStart(2, '0');
    assert.ok(blocks[i].startsWith(`${number} ${name}`), `第 ${i + 1} 段应为 ${name}`);
  });
  for (let i = 0; i < 3; i += 1) {
    for (const label of ['痛点：', '思路：', '结果：']) assert.ok(blocks[i].includes(label), `第 ${i + 1} 项缺少${label}`);
    assert.ok(blocks[i].length > 150, `第 ${i + 1} 项应重点介绍`);
  }
  for (let i = 3; i < 13; i += 1) {
    assert.ok(!/痛点：|思路：|结果：/.test(blocks[i]), `第 ${i + 1} 项只保留简单介绍`);
    assert.ok(blocks[i].length < 180, `第 ${i + 1} 项介绍过长`);
  }
  for (const text of ['累计辅助首次建联 80 家新客户', '80:13:7', '62.0 分', '1992—2026 年 50 余套真题', '累计背词 8000 余个', '完成 13 套真题练习']) assert.ok(result.text.includes(text), `projects 缺少简历口径：${text}`);
  assert.match(ok(shell, 'cat /projects/03').text, /日语 N1 备考教练/);
  assert.match(ok(shell, 'index').text, /\/projects：13 个项目/);
});

test('help 列出真实命令，未知命令和不支持的选项明确报错', () => {
  const shell = createShell();
  const help = ok(shell, 'help').text;
  assert.match(help, /grep/);
  assert.match(help, /printf/);
  assert.match(help, /neofetch/);
  assert.match(bad(shell, 'does-not-exist').text, /command not found/);
  assert.match(bad(shell, 'grep -P AI about').text, /unsupported option/);
  assert.match(bad(shell, 'cat missing-file').text, /no such file/);
});

test('管道前一段出错时，后一段不会把错误当输入', () => {
  const shell = createShell();
  const result = bad(shell, 'cat missing-file | wc -l');
  assert.doesNotMatch(result.text, /^0$/);
});
