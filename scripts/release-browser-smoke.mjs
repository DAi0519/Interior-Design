/**
 * [INPUT]: 依赖临时发布包的本机 HTTP 地址、Playwright Chromium 和 sharp 合成原图，飞书相关启动检查使用离线响应
 * [OUTPUT]: 从空房设计入口验证矩形说明与拖动、同色笔迹逐笔删除和撤销，失败时以非零状态退出
 * [POS]: scripts 的发布浏览器冒烟，验收候选包的空房标注操作，所有生成请求均被拦截
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import sharp from "sharp";

const browserLaunchTimeout = 8_000;
const pageTimeout = 12_000;

function candidateOrigin(value) {
  const url = new URL(value);
  const localHosts = ["127.0.0.1", "localhost", "[::1]"];
  if (url.protocol !== "http:" || !localHosts.includes(url.hostname) || url.username || url.password) {
    throw new Error("请提供发布候选包的本机 HTTP 地址。");
  }
  return url.origin;
}

async function launchBrowser() {
  const executablePath = process.env.CANVAS_LAB_RELEASE_BROWSER_EXECUTABLE;
  const launchOptions = { headless: true, timeout: browserLaunchTimeout };
  if (executablePath) return chromium.launch({ ...launchOptions, executablePath });

  const failures = [];
  for (const channel of ["chromium", "chrome", "msedge"]) {
    try {
      return await chromium.launch({ ...launchOptions, channel });
    } catch (error) {
      failures.push(error.message.split("\n")[0]);
    }
  }
  throw new Error([
    "发布验收无法启动浏览器。请安装 Chrome、Edge，或运行 npm exec -- playwright-core install chromium。",
    "可用 CANVAS_LAB_RELEASE_BROWSER_EXECUTABLE 指定 Chromium 浏览器的可执行文件。",
    ...failures,
  ].join("\n"));
}

async function drag(page, canvas, from, to) {
  const bounds = await canvas.boundingBox();
  assert.ok(bounds?.width && bounds?.height, "空房标注画布没有可操作区域。");
  const position = ([x, y]) => [bounds.x + x * bounds.width, bounds.y + y * bounds.height];
  await page.mouse.move(...position(from));
  await page.mouse.down();
  await page.mouse.move(...position(to), { steps: 8 });
  await page.mouse.up();
}

function readInk(canvas, points) {
  return canvas.evaluate((element, positions) => {
    const context = element.getContext("2d");
    return positions.map(([x, y]) => {
      const alpha = context.getImageData(Math.round(element.width * x), Math.round(element.height * y), 1, 1).data[3];
      return alpha > 0;
    });
  }, points);
}

async function verifyAnnotationEditing(page, origin) {
  const image = {
    name: "release-smoke-room.png",
    mimeType: "image/png",
    buffer: await sharp({ create: { width: 750, height: 600, channels: 3, background: "#ddd" } }).png().toBuffer(),
  };
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  const fileInput = page.locator("#referenceInput[accept]");
  await fileInput.waitFor({ state: "attached" });
  await page.getByRole("button", { name: "AI设计", exact: true }).click();
  await page.getByRole("radio", { name: "空房设计", exact: true }).click();
  assert.equal(await fileInput.getAttribute("aria-label"), "添加空房图", "未进入空房设计上传区。");
  await fileInput.setInputFiles(image);

  const board = page.locator(".empty-room-annotation-inline");
  const canvas = board.locator(".empty-room-annotation-frame canvas");
  await canvas.waitFor();
  await board.locator('[data-annotation-tool="rectangle"]').click();
  await drag(page, canvas, [.10, .25], [.32, .52]);
  const description = board.locator(".empty-room-annotation-text-entry");
  await description.waitFor({ state: "visible" });
  assert.equal(await description.evaluate(input => document.activeElement === input), true, "矩形松手后区域说明未聚焦。");
  await board.getByRole("button", { name: "跳过", exact: true }).click();
  await description.waitFor({ state: "hidden" });
  const select = board.locator('[data-annotation-tool="select"]');
  await select.click();
  assert.equal(await select.getAttribute("aria-pressed"), "true", "空房标注未切换到选择工具。");

  // --- 采样点取在填色区域内，避开中心说明和线框抗锯齿 ---
  const originPoint = [.17, .33];
  const destination = [.61, .33];
  const positions = [originPoint, destination];
  assert.deepEqual(await readInk(canvas, positions), [true, false], "空房标注未能在原位置画出矩形。");
  await drag(page, canvas, originPoint, destination);
  assert.deepEqual(await readInk(canvas, positions), [false, true], "空房标注矩形拖动失败，松开鼠标后须移到目标位置。");

  await board.locator('[data-annotation-tool="freehand"]').click();
  await drag(page, canvas, [.14, .64], [.38, .64]);
  await drag(page, canvas, [.14, .76], [.38, .76]);
  const ink = [[.26, .64], [.26, .76]];
  assert.deepEqual(await readInk(canvas, ink), [true, true], "画布应显示两笔同色笔迹。");
  await select.click();
  await drag(page, canvas, ink[0], ink[0]);
  await board.getByRole("button", { name: "删除选中笔迹" }).click();
  assert.deepEqual(await readInk(canvas, ink), [false, true], "删除一笔时应保留其余同色笔迹。");
  await board.locator("[data-annotation-undo]").click();
  assert.deepEqual(await readInk(canvas, ink), [true, true], "撤销应恢复被删除的一笔。");
}

async function run(value) {
  if (!value) throw new Error("请传入发布候选包的本机 HTTP 地址。");
  const origin = candidateOrigin(value);
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 850 }, serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const localImage = url.protocol === "data:" || (url.protocol === "blob:" && url.origin === origin);
      const localRead = url.origin === origin && request.method() === "GET";
      if (!localImage && !localRead) return route.abort();
      // --- 飞书授权和样式读取走工作台同款离线状态，真实候选仍提供上传所需的目录和文件 ---
      if (["/api/setup/status", "/api/styles"].includes(url.pathname)) {
        return route.fulfill({ status: 503, json: { error: "发布验收未连接飞书" } });
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(pageTimeout);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await verifyAnnotationEditing(page, origin);
      assert.deepEqual(errors, [], "空房设计页面运行时出错。");
    } catch (error) {
      throw new Error([error.message, ...errors].join("\n"), { cause: error });
    }
  } finally {
    await browser.close();
  }
  process.stdout.write("✓ 发布候选包空房标注矩形拖动与同色笔迹逐笔删除通过\n");
}

run(process.argv[2]).catch((error) => {
  process.stderr.write(`发布浏览器验收失败。${error.message}\n`);
  process.exitCode = 1;
});
