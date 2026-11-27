/**
 * 截图脚本（npm run shots）— #2410 报价单编辑页：
 * 1. 构建产物必须先存在（先跑 npm run build）；
 * 2. 启动 vite preview 提供静态服务；
 * 3. 用 playwright-core 驱动本机 Chrome 无头截图，输出到 docs/screenshots/。
 * 每张截图前都先用 waitForSelector / waitForFunction 等到能证明该状态的文字出现，
 * 等不到就报错退出，不准「照样截图」。截图后计算 md5，重复即报错。
 * 审批层级四种状态通过页面 URL ?tier=（mock 专用覆盖参数，见 src/mocks/handlers.ts）复现。
 * 全部数据为虚构。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const PORT = 5217;
const BASE = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 1440, height: 900 };

function findLocalBrowser() {
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error('本机未找到 Chrome/Edge，请安装其一，或在 scripts/shots.mjs 的 candidates 里加路径');
}

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* 未就绪继续等 */
    }
    if (Date.now() > deadline) throw new Error(`preview 服务 ${url} 启动超时`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/** 等到证明状态的文字出现，等不到就抛错（截图前必须先等到证明元素） */
async function waitForText(page, text, timeoutMs = 30000) {
  await page.waitForFunction(
    (t) => document.body && document.body.innerText.includes(t),
    text,
    { timeout: timeoutMs },
  );
}

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html 不存在：请先运行 npm run build');
  }
  mkdirSync(OUT, { recursive: true });

  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const taken = [];
  const md5Of = (file) => createHash('md5').update(readFileSync(file)).digest('hex');
  const assertUnique = (file) => {
    const md5 = md5Of(file);
    if (taken.includes(md5)) {
      throw new Error(`截图重复：${file} 的 md5 与之前某张相同（${md5}），请检查该状态是否真的渲染`);
    }
    taken.push(md5);
    console.log(`[shots] md5 ${path.basename(file)} = ${md5}`);
  };

  try {
    await waitForServer(`${BASE}/`);

    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: findLocalBrowser(), headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: VIEWPORT });
    page.setDefaultTimeout(30000);

    const shot = async (file, url, waitText) => {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await waitForText(page, waitText);
      await page.waitForTimeout(600); // 字体/动画稳定
      const out = path.join(OUT, file);
      await page.screenshot({ path: out, fullPage: false });
      assertUnique(out);
      console.log(`[shots] ${file}  <-  ${url}（等待文字：${waitText}）`);
    };

    const NEW = `${BASE}/sales/quotes/new?lead_id=lead-1001`;

    // 验收徽章四态（?tier= 为 mock 专用覆盖参数，见 handlers.ts resolvePreviewOverrides）
    await shot('quote-tier-consultant-green.png', `${NEW}&tier=consultant`, '顾问权限内');
    await shot('quote-tier-supervisor-orange.png', `${NEW}&tier=supervisor`, '需主管审批');
    await shot('quote-tier-director-red.png', `${NEW}&tier=director`, '需会长审批');

    // 超出最大权限：提交按钮必须已禁用才允许截图（验收3）
    await page.goto(`${NEW}&tier=exceeds_max`, { waitUntil: 'domcontentloaded' });
    await waitForText(page, '超出最大权限');
    await page.waitForSelector('[data-testid="submit-approval-btn"]');
    const disabled = await page.getAttribute('[data-testid="submit-approval-btn"]', 'disabled');
    if (disabled === null) {
      const cls = await page.getAttribute('[data-testid="submit-approval-btn"]', 'class');
      if (!cls || !cls.includes('t-is-disabled')) {
        throw new Error('截图失败：超出最大权限时提交按钮未处于禁用状态');
      }
    }
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'quote-tier-exceeds-grey.png') });
    assertUnique(path.join(OUT, 'quote-tier-exceeds-grey.png'));
    console.log('[shots] quote-tier-exceeds-grey.png  <-  超出最大权限（提交按钮已禁用）');

    // 低于底价告警
    await shot('quote-floor-alert.png', `${NEW}&tier=supervisor&floor=1`, '低于底价');

    // 默认页（新建报价单）：与 tier=consultant 是同一渲染（默认让利率落在顾问权限内），
    // md5 去重会拦截重复截图，因此不再单拍。

    // 保存草稿成功提示
    await page.goto(NEW, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="pv-total"]');
    await page.click('[data-testid="save-draft-btn"]');
    await waitForText(page, '草稿已保存');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'quote-save-success.png') });
    assertUnique(path.join(OUT, 'quote-save-success.png'));
    console.log('[shots] quote-save-success.png  <-  保存草稿成功提示');

    // 提交审批弹窗（审批链）
    await page.goto(`${NEW}&tier=director`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="pv-total"]');
    await page.click('[data-testid="submit-approval-btn"]');
    await waitForText(page, '提交后按以下审批链流转');
    await waitForText(page, '聂川（虚构）');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'quote-approval-chain-modal.png') });
    assertUnique(path.join(OUT, 'quote-approval-chain-modal.png'));
    console.log('[shots] quote-approval-chain-modal.png  <-  提交审批弹窗（审批链 3 级）');

    // 验收4：只读状态（q-2002 为 pending_approval）
    await page.goto(`${BASE}/sales/quotes/q-2002/edit`, { waitUntil: 'domcontentloaded' });
    await waitForText(page, '页面只读');
    await waitForText(page, '改版');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, 'quote-readonly-pending.png') });
    assertUnique(path.join(OUT, 'quote-readonly-pending.png'));
    console.log('[shots] quote-readonly-pending.png  <-  验收4：pending_approval 只读 + 改版按钮');

    // 对照：草稿状态可编辑（q-2001）
    await shot('quote-edit-draft.png', `${BASE}/sales/quotes/q-2001/edit`, '保存草稿');

    await browser.close();
    console.log(`[shots] 完成，共 ${taken.length} 张，输出目录：${OUT}`);
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[shots] 失败：', err.message);
  process.exit(1);
});
