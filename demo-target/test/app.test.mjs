/**
 * demo-target/test/app.test.mjs — Test suite for the demo target app.
 * Uses node:test. These tests run in Verifier's worktree check.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { processList, sumAll, isPalindrome } from "../src/app.mjs";
import { greet, add, formatCurrency } from "../src/utils.mjs";

describe("processList", () => {
  it("returns count and greeting for a non-empty list", () => {
    const result = processList(["a", "b", "c"]);
    assert.equal(result.count, 3);
    assert.ok(result.greeting.includes("NightShift"));
  });

  it("handles empty list", () => {
    const result = processList([]);
    assert.equal(result.count, 0);
  });

  it("handles no argument (default)", () => {
    const result = processList();
    assert.equal(result.count, 0);
  });
});

describe("sumAll", () => {
  it("sums a list of numbers", () => {
    assert.equal(sumAll([1, 2, 3, 4]), 10);
  });

  it("returns 0 for empty list", () => {
    assert.equal(sumAll([]), 0);
  });

  it("handles negatives", () => {
    assert.equal(sumAll([-5, 5]), 0);
  });
});

describe("isPalindrome", () => {
  it("detects palindromes (case-insensitive)", () => {
    assert.ok(isPalindrome("racecar"));
    assert.ok(isPalindrome("A man a plan a canal Panama"));
    assert.ok(isPalindrome("Was it a car or a cat I saw"));
  });

  it("rejects non-palindromes", () => {
    assert.ok(!isPalindrome("hello"));
    assert.ok(!isPalindrome("NightShift"));
  });
});

describe("greet", () => {
  it("returns a greeting with the name", () => {
    assert.equal(greet("World"), "Hello, World!");
  });
});

describe("add", () => {
  it("adds two numbers", () => {
    assert.equal(add(2, 3), 5);
    assert.equal(add(-1, 1), 0);
  });
});

describe("formatCurrency", () => {
  it("formats USD by default", () => {
    const result = formatCurrency(42.5);
    assert.ok(result.includes("42"), "contains amount");
    assert.ok(result.includes("$") || result.includes("USD"), "contains currency indicator");
  });
});
