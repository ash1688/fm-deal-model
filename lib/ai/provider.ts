import { AISettings } from "../types";

export interface ImageInput {
  mime: string; // image/png, image/jpeg, image/webp
  base64: string;
}

/**
 * Every AI backend implements this. Add a new one (Gemini, a different local
 * server...) by writing a class with these two methods and registering it in index.ts.
 */
export interface AIProvider {
  readonly name: string;
  /** Plain text in, plain text out. Used for the bid-log review. */
  complete(system: string, prompt: string): Promise<string>;
  /** Text + images in, text out. Used for reading FM screenshots. */
  vision(system: string, prompt: string, images: ImageInput[]): Promise<string>;
}

export class ProviderError extends Error {}

/** Pull the first JSON object out of a model reply (local models love to add chatter). */
export function extractJson(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) throw new ProviderError("The model didn't return JSON.");
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new ProviderError("The model returned malformed JSON.");
  }
}

export type ProviderFactory = (s: AISettings) => AIProvider;
