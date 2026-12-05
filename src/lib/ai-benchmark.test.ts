import { describe, expect, it } from "vitest";
import { scoreBenchmarkOutput } from "./ai-benchmark";
describe("scoreBenchmarkOutput", () => {
  it("passes JSON and Burmese script checks", () => { const r = scoreBenchmarkOutput(JSON.stringify({answer:"cooldown ဆိုသည်မှာ စောင့်ဆိုင်းချိန်ဖြစ်သည်။"}), {exactKeys:["answer"],requiredStringPaths:["answer"],requiredScript:"my",mustInclude:["cooldown"]}); expect(r.passed).toBe(true); expect(r.score).toBe(100); });
  it("rejects invalid JSON", () => { expect(scoreBenchmarkOutput("{bad", {}).score).toBe(0); });
  it("detects wrong array lengths", () => { const r=scoreBenchmarkOutput(JSON.stringify({items:["a","b"]}),{exactArrayLengths:{items:3}}); expect(r.passed).toBe(false); });
  it("flags forbidden text", () => { expect(scoreBenchmarkOutput(JSON.stringify({answer:"spoiler"}),{forbiddenText:["spoiler"]}).passed).toBe(false); });
});
