import { AISettings } from "../types";
import { AIProvider, ImageInput, ProviderError } from "./provider";

/**
 * Works with anything that speaks the OpenAI chat-completions API:
 * Ollama (http://localhost:11434/v1), LM Studio (http://localhost:1234/v1),
 * llama.cpp server, vLLM, OpenRouter, OpenAI itself.
 * For screenshots the model must support vision (e.g. qwen2.5vl, llava, gemma3).
 */
export class OpenAICompatProvider implements AIProvider {
  readonly name = "openai-compatible";
  constructor(private s: AISettings) {}

  private async call(system: string, content: unknown): Promise<string> {
    const base = (this.s.baseUrl || "http://localhost:11434/v1").replace(/\/+$/, "");
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (process.env.OPENAI_COMPAT_API_KEY) headers.authorization = `Bearer ${process.env.OPENAI_COMPAT_API_KEY}`;
    let res: Response;
    try {
      res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.s.model,
          temperature: 0.1,
          messages: [
            { role: "system", content: system },
            { role: "user", content },
          ],
        }),
      });
    } catch (e) {
      throw new ProviderError(`Couldn't reach ${base} – is the local server running? (${(e as Error).message})`);
    }
    if (!res.ok) throw new ProviderError(`${base} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return data.choices?.[0]?.message?.content ?? "";
  }

  complete(system: string, prompt: string) {
    return this.call(system, prompt);
  }

  vision(system: string, prompt: string, images: ImageInput[]) {
    return this.call(system, [
      { type: "text", text: prompt },
      ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}` } })),
    ]);
  }
}
