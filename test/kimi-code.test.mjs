import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createKimiCodeProvider, parseKimiStream } from "../src/models/kimi-code.mjs";
import { createNarrationModel } from "../src/models/claude-code.mjs";

describe("Kimi Code narration provider", () => {
  it("reads the assistant response and ignores metadata", () => {
    const output = [
      '{"role":"meta","type":"system.version","version":"2.10.1"}',
      '{"role":"assistant","content":"Evidence preserved."}',
      '{"role":"meta","type":"session.resume_hint","content":"private local hint"}',
    ].join("\n");
    assert.deepEqual(parseKimiStream(output), { content: "Evidence preserved." });
  });

  it("rejects malformed stream-json", () => {
    assert.throws(() => parseKimiStream("not json"), /invalid stream-json/);
  });

  it("rejects an error event", () => {
    assert.throws(() => parseKimiStream('{"role":"error","content":"failed"}'), /reported an error/);
  });

  it("rejects output without an assistant response", () => {
    assert.throws(() => parseKimiStream('{"role":"meta","content":"none"}'), /no assistant response/);
  });

  it("declares a no-text-only caller-funded provider", () => {
    const provider = createKimiCodeProvider({ modelSpec: "kimi-code:k2" });
    assert.equal(provider.id, "kimi-code:k2");
    assert.equal(provider.requestModel, "k2");
    assert.deepEqual(provider.supports, ["text"]);
    assert.equal(provider.billingSource, "caller");
  });

  it("rejects another vendor prefix", () => {
    assert.throws(() => createKimiCodeProvider({ modelSpec: "claude-code:sonnet" }), /expected/);
  });

  it("selects Kimi without making a live call", async () => {
    const provider = await createNarrationModel({ model: "kimi-code:default" });
    assert.equal(provider.id, "kimi-code:default");
    assert.equal(provider.requestModel, "default");
  });
});
