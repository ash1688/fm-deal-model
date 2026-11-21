import { AISettings } from "../types";
import { AIProvider, ImageInput, ProviderError } from "./provider";

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";
  constructor(private s: AISettings) {}

  private async call(system: string, content: unknown[]): Promise<string> {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new ProviderError("ANTHROPIC_API_KEY isn't set in .env.local.");
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.s.model || "claude-sonnet-5-5",
        max_tokens: 2000,
        system,
        messages: [{ role: "user", content }],
      }),
    });
    if (!res.ok) throw new ProviderError(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    return (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  }

  complete(system: string, prompt: string) {
    return this.call(system, [{ type: "text", text: prompt }]);
  }

  vision(system: string, prompt: string, images: ImageInput[]) {
    return this.call(system, [
      ...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.base64 } })),
      { type: "text", text: prompt },
    ]);
  }
}
