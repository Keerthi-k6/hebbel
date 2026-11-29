/**
 * Recorded-style fixtures. INVENTED from Groq's documented OpenAI-compatible response shape
 * and Cloudflare's documented `{ response }` shape. Not captured from live calls (no key).
 */
import type { JudgeRequest } from "@hebbel/contracts";

export const sampleRequest: JudgeRequest = {
  promptText: "Name a transformer-based language model from before 2020.",
  category: "ai",
  accepted: [{ display: "BERT", tier: "baseline" }],
  answer: "bert large",
  promptVersion: "judge-v1",
};

export const goodOutput = {
  valid: true,
  matchedDisplay: "BERT",
  tier: null,
  confidence: 0.92,
  reason: "Bert large is a size variant of BERT.",
};

export const groqGoodBody = {
  id: "chatcmpl-fixture-1",
  object: "chat.completion",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: JSON.stringify(goodOutput) },
      finish_reason: "stop",
    },
  ],
  usage: { prompt_tokens: 312, completion_tokens: 41, total_tokens: 353 },
};

export const groqMalformedBody = {
  id: "chatcmpl-fixture-2",
  object: "chat.completion",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: "Sure! It looks valid to me." },
    },
  ],
};

export const groqWrongShapeBody = {
  choices: [
    {
      index: 0,
      message: {
        role: "assistant",
        content: JSON.stringify({ valid: "yes", confidence: 7 }),
      },
    },
  ],
};

export const groqRateLimitedBody = {
  error: {
    message: "Rate limit reached",
    type: "tokens",
    code: "rate_limit_exceeded",
  },
};

export const workersAiGoodReply = { response: JSON.stringify(goodOutput) };
export const workersAiObjectReply = { response: goodOutput };
