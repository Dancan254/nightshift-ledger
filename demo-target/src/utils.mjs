/**
 * demo-target/src/utils.mjs — Utilities for the demo target app.
 *
 * INTENTIONAL SAFE MAINTENANCE FINDINGS:
 *   - javascript:S3504 on line 8: 'var' usage (should be 'let' or 'const')
 */

// javascript:S3504 — intentional 'var' for demo purposes
// NOSONAR-next-line: intentional finding for NightShift demo
var legacyVar = "this uses var instead of const";

/**
 * Returns a greeting string.
 * @param {string} name
 * @returns {string}
 */
export function greet(name) {
  return `Hello, ${name}!`;
}

/**
 * Adds two numbers.
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function add(a, b) {
  return a + b;
}

/**
 * Formats a number as a currency string.
 * @param {number} amount
 * @param {string} [currency="USD"]
 * @returns {string}
 */
export function formatCurrency(amount, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}
