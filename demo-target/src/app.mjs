/**
 * demo-target/src/app.mjs — Small sample Node.js app for NightShift demos.
 *
 * INTENTIONAL SAFE MAINTENANCE FINDINGS (SonarQube rules in allowlist):
 *   - javascript:S1481 on line 11: unused variable 'unusedVar'
 *   - javascript:S1854 on line 23: useless assignment to 'result' before return
 *
 * These are genuinely safe to fix and demonstrate NightShift's abilities.
 */
import { greet, add } from "./utils.mjs";

// javascript:S1481 — intentional unused variable for demo purposes
// NOSONAR-next-line: intentional finding for NightShift demo
const unusedVar = "this variable is never read";

/**
 * Process a list of items and return a summary.
 * @param {string[]} items
 * @returns {{ count: number, greeting: string }}
 */
export function processList(items = []) {
  const count = items.length;

  // javascript:S1854 — intentional useless assignment for demo purposes
  // NOSONAR-next-line: intentional finding for NightShift demo
  let result = null;
  result = { count, greeting: greet("NightShift") };
  return result;
}

/**
 * Calculate the sum of an array of numbers.
 * @param {number[]} nums
 * @returns {number}
 */
export function sumAll(nums = []) {
  return nums.reduce((acc, n) => add(acc, n), 0);
}

/**
 * Returns whether a string is a palindrome.
 * @param {string} str
 * @returns {boolean}
 */
export function isPalindrome(str) {
  const clean = str.toLowerCase().replace(/[^a-z0-9]/g, "");
  return clean === clean.split("").reverse().join("");
}
