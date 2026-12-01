/**
 * [INPUT]: 依赖 node:test 和共享生图反馈函数，使用可控的图像解码与加载事件
 * [OUTPUT]: 验证解码前延续等待、解码后直接显示清晰图，以及新旧任务隔离和加载失败清理
 * [POS]: test 的生图反馈回归测试，不访问模型、网络或真实浏览器
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { cancelGenerationReveal, revealGenerationImage } from "../public/generation-feedback.js";

function imageFixture() {
  const image = new EventTarget();
  const classes = new Set();
  Object.assign(image, {
    src: "https://images.example.test/first.png",
    complete: false,
    classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
    ownerDocument: { createElement() { assert.fail("解码后直接显示结果图"); } },
    after() { assert.fail("解码后直接显示结果图"); },
    animate() { assert.fail("解码后直接显示结果图"); },
  });
  return { image, isDecoding: () => classes.has("generation-feedback-decoding") };
}

test("等待真实图片解码，解码后同一轮直接显示，重复回执共用等待", async () => {
  const { image, isDecoding } = imageFixture();
  const decode = Promise.withResolvers();
  let decodeCalls = 0;
  image.decode = () => {
    decodeCalls += 1;
    return decode.promise;
  };

  revealGenerationImage(image);
  revealGenerationImage(image);
  assert.equal(decodeCalls, 1);
  assert.equal(isDecoding(), true);

  decode.resolve();
  await decode.promise;
  assert.equal(isDecoding(), false);
});

test("换图后，旧图解码失败不会结束新图的等待", async () => {
  const { image, isDecoding } = imageFixture();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  image.decode = () => first.promise;
  revealGenerationImage(image);

  image.src = "https://images.example.test/replaced.png";
  image.decode = () => second.promise;
  revealGenerationImage(image);
  first.reject(new Error("旧图请求已取消"));
  await assert.rejects(first.promise);
  assert.equal(isDecoding(), true);

  second.reject(new Error("当前图片解码失败"));
  await assert.rejects(second.promise);
  assert.equal(isDecoding(), false);
});

test("回退到加载事件，加载、失败、缓存图和主动取消都能结束等待", () => {
  const { image, isDecoding } = imageFixture();
  for (const event of ["load", "error"]) {
    revealGenerationImage(image);
    assert.equal(isDecoding(), true);
    image.dispatchEvent(new Event(event));
    assert.equal(isDecoding(), false);
  }

  revealGenerationImage(image);
  cancelGenerationReveal(image);
  assert.equal(isDecoding(), false);
  image.dispatchEvent(new Event("load"));
  assert.equal(isDecoding(), false);

  image.complete = true;
  revealGenerationImage(image);
  assert.equal(isDecoding(), false);
});
