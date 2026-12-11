import { prompt } from "../guide.js";

export const prerender = true;

export function GET() {
  return new Response(prompt, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-robots-tag": "noindex",
    },
  });
}
