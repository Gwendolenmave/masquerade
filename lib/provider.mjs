import { cleanText, publicError } from "./util.mjs";

function endpointFor(baseUrl) {
  const normalized = cleanText(baseUrl).replace(/\/+$/, "");
  if (!normalized) throw new Error("Provider base URL is required.");
  return /\/chat\/completions$/i.test(normalized) ? normalized : `${normalized}/chat/completions`;
}

export async function callProvider({ provider, messages, temperature, maxTokens, timeoutMs, reasoningEffort, codexSubscription, fetchImpl = fetch }) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider.kind === "codex-subscription") {
      if (!codexSubscription) throw new Error("The local Codex subscription adapter is unavailable.");
      const result = await codexSubscription.complete({
        model: cleanText(provider.model),
        messages,
        reasoningEffort,
        timeoutMs,
      });
      return {
        status: "success",
        text: cleanText(result.text),
        latencyMs: Date.now() - startedAt,
        requestedModel: cleanText(provider.model),
        providerReportedModel: cleanText(result.servedModel) || null,
        modelEvidence: result.receiptVerified ? "codex-thread-receipt" : "unavailable",
        servedModelVerified: result.receiptVerified === true,
        finishReason: "stop",
        usage: result.usage ? {
          inputTokens: Number(result.usage.inputTokens) || null,
          outputTokens: Number(result.usage.outputTokens) || null,
        } : null,
      };
    }
    const headers = { "content-type": "application/json" };
    if (cleanText(provider.apiKey)) headers.authorization = `Bearer ${cleanText(provider.apiKey)}`;
    const response = await fetchImpl(endpointFor(provider.baseUrl), {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: cleanText(provider.model),
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
    });
    const raw = await response.text();
    let body;
    try { body = JSON.parse(raw); } catch { body = null; }
    if (!response.ok) {
      throw new Error(`Provider returned ${response.status}: ${body?.error?.message || raw.slice(0, 300)}`);
    }
    const text = cleanText(body?.choices?.[0]?.message?.content);
    if (!text) throw new Error("Provider returned no assistant text.");
    const providerReportedModel = cleanText(body?.model) || null;
    return {
      status: "success",
      text,
      latencyMs: Date.now() - startedAt,
      requestedModel: cleanText(provider.model),
      providerReportedModel,
      modelEvidence: providerReportedModel ? "response-model-field" : "unavailable",
      servedModelVerified: false,
      finishReason: cleanText(body?.choices?.[0]?.finish_reason) || null,
      usage: body?.usage && typeof body.usage === "object" ? {
        inputTokens: Number(body.usage.prompt_tokens ?? body.usage.input_tokens) || null,
        outputTokens: Number(body.usage.completion_tokens ?? body.usage.output_tokens) || null,
      } : null,
    };
  } catch (error) {
    const timeoutError = error?.name === "AbortError";
    const apiKey = cleanText(provider.apiKey);
    const safeMessage = timeoutError
      ? `Timed out after ${timeoutMs} ms.`
      : publicError(error).split(apiKey || "\u0000").join(apiKey ? "[redacted]" : "\u0000");
    return {
      status: "error",
      text: null,
      latencyMs: Date.now() - startedAt,
      requestedModel: cleanText(provider.model),
      providerReportedModel: null,
      modelEvidence: "unavailable",
      servedModelVerified: false,
      error: safeMessage,
    };
  } finally {
    clearTimeout(timeout);
  }
}
