/**
 * Lightweight public web research tools for Agent.
 * search_web uses a public search endpoint; web_read fetches and extracts readable text.
 * Browser tools remain the path for JS-heavy, login, or interactive pages.
 */
import type { ToolDefinition } from "./tool-registry";

const MAX_CHARS = 12_000;
const TIMEOUT_MS = 12_000;

async function fetchText(url: string, signal?: AbortSignal): Promise<{ status: number; contentType: string; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: signal ?? controller.signal,
      headers: { "User-Agent": "AgentResearch/1.0", Accept: "text/html,text/plain,application/json" }
    });
    const contentType = res.headers.get("content-type") || "";
    const buf = await res.arrayBuffer();
    const text = new TextDecoder().decode(buf.slice(0, 800_000));
    return { status: res.status, contentType, text };
  } finally {
    clearTimeout(timer);
  }
}

function extractReadable(html: string, baseUrl: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 200) : "";
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  if (body.length > MAX_CHARS) body = body.slice(0, MAX_CHARS) + "…";
  return { title, text: body };
}

export function createWebResearchTools(): ToolDefinition[] {
  return [
    {
      name: "search_web",
      risk: "read",
      description: "Search the public web for current information. Use this first for unknown or changing facts (prices, docs, news, product info). Returns titles, URLs and short snippets. Then call web_read on the most relevant results.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", minLength: 2, maxLength: 300 },
          limit: { type: "integer", minimum: 1, maximum: 8 }
        },
        required: ["query"]
      },
      async execute(args) {
        const query = String(args.query ?? "").trim();
        const limit = Math.min(8, Math.max(1, Number(args.limit) || 5));
        const url = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
        try {
          const page = await fetchText(url);
          const results: Array<{ title: string; url: string; snippet: string }> = [];
          const linkRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([^<]+)<\/a>/gi;
          const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([^<]+)<\/a>/gi;
          let m: RegExpExecArray | null;
          const urls: string[] = [];
          const titles: string[] = [];
          while ((m = linkRe.exec(page.text)) && urls.length < limit) {
            let href = m[1];
            if (href.startsWith("//")) href = "https:" + href;
            if (href.includes("uddg=")) {
              try { href = decodeURIComponent(href.split("uddg=")[1].split("&")[0]); } catch {}
            }
            if (href.startsWith("http")) {
              urls.push(href);
              titles.push(m[2].replace(/\s+/g, " ").trim());
            }
          }
          const snippets: string[] = [];
          while ((m = snippetRe.exec(page.text)) && snippets.length < limit) {
            snippets.push(m[1].replace(/\s+/g, " ").trim().slice(0, 240));
          }
          for (let i = 0; i < Math.min(urls.length, limit); i++) {
            results.push({ title: titles[i] || "", url: urls[i], snippet: snippets[i] || "" });
          }
          return { status: "ok", query, results, count: results.length };
        } catch (err) {
          return { status: "error", query, error: String((err as Error).message).slice(0, 160), results: [] };
        }
      }
    },
    {
      name: "web_read",
      risk: "read",
      description: "Fetch and extract readable text from a public http(s) URL. Prefer this over browser tools for static or semi-static pages. Returns title and cleaned text. Use browser tools if the page is JS-heavy, login-required or interactive.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          url: { type: "string", maxLength: 2048 }
        },
        required: ["url"]
      },
      async execute(args) {
        const raw = String(args.url ?? "").trim();
        let url: URL;
        try {
          url = new URL(raw);
          if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("bad scheme");
        } catch {
          return { status: "error", error: "Invalid public URL" };
        }
        try {
          const page = await fetchText(url.href);
          if (!page.text) return { status: "empty", url: url.href, httpStatus: page.status };
          const isHtml = /html|xml/i.test(page.contentType) || /<[a-z]/i.test(page.text);
          const extracted = isHtml ? extractReadable(page.text, url.href) : { title: "", text: page.text.slice(0, MAX_CHARS) };
          return {
            status: page.status >= 400 ? "http_error" : "ok",
            url: url.href,
            httpStatus: page.status,
            title: extracted.title,
            text: extracted.text,
            sources: extracted.text ? [{ title: extracted.title || url.hostname, url: url.href }] : []
          };
        } catch (err) {
          return { status: "error", url: url.href, error: String((err as Error).message).slice(0, 160) };
        }
      }
    }
  ];
}
