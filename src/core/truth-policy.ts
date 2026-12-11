export interface ToolReceipt {
  id: string;
  tool: string;
  status: "ok" | "failed";
  url?: string;
  pageText?: string;
}

type ClaimRule = { category:string; pattern:RegExp; tools:string[] };

const RULES: ClaimRule[] = [
  { category:"browser_open", pattern:/\b(?:i (?:have )?(?:opened|visited|navigated to|went to|accessed)|jag (?:har )?(?:öppnat|öppnade|besökt|besökte|gått till|gick till|navigerat till|navigerade till))\b/i, tools:["browser_open"] },
  { category:"browser_read", pattern:/\b(?:i (?:have )?(?:read|reviewed|inspected|examined|checked)|jag (?:har )?(?:läst|läste|granskat|granskade|undersökt|inspekterat|inspekterade|kollat|kollade|kontrollerat|kontrollerade))\b/i, tools:["browser_open","browser_observe","browser_click","browser_scroll","browser_back","browser_fill"] },
  { category:"browser_click", pattern:/\b(?:i (?:have )?clicked|jag (?:har )?(?:klickat|klickade))\b/i, tools:["browser_click"] },
  { category:"browser_fill", pattern:/\b(?:i (?:have )?(?:filled|entered|typed)|jag (?:har )?(?:fyllt i|fyllde i|skrivit in|skrev in|angett|angav))\b/i, tools:["browser_fill"] },
  { category:"browser_findings", pattern:/\b(?:i found|i identified|jag hittade|jag identifierade|the page shows|sidan visar|enligt sidan|according to the page)\b/i, tools:["browser_open","browser_observe","browser_click","browser_fill"] },
  { category:"web_search", pattern:/\b(?:i (?:have )?searched|i googled|jag (?:har )?(?:sökt|sökte)|jag googlade)\b/i, tools:["web_search"] },
  { category:"verification", pattern:/\b(?:i (?:have )?(?:verified|confirmed|tested|proved)|jag (?:har )?(?:verifierat|verifierade|bekräftat|bekräftade|testat|testade|bevisat|bevisade))\b/i, tools:["mission_verify"] },
  { category:"identity_action", pattern:/\b(?:i (?:have )?(?:logged in|signed in|authenticated)|jag (?:har )?(?:loggat in|loggade in|autentiserat mig))\b/i, tools:[] },
  { category:"mutation", pattern:/\b(?:i (?:have )?(?:changed|updated|saved|edited|fixed|repaired|modified)|jag (?:har )?(?:ändrat|ändrade|uppdaterat|uppdaterade|sparat|sparade|redigerat|redigerade|fixat|fixade|reparerat|reparerade))\b/i, tools:["workspace_write"] },
  { category:"external_action", pattern:/\b(?:i (?:have )?(?:sent|submitted|published|posted|paid|purchased|ordered|deleted|deployed|accepted|agreed)|jag (?:har )?(?:skickat|skickade|skickat in|publicerat|publicerade|postat|postade|betalat|betalade|köpt|köpte|beställt|beställde|raderat|raderade|deployat|accepterat|godkänt))\b/i, tools:[] }
];

function supported(rule: ClaimRule, receipts: ToolReceipt[]): ToolReceipt | undefined {
  return receipts.find(receipt => receipt.status === "ok" && rule.tools.includes(receipt.tool));
}

function normalizeUrl(value: string): string {
  try { const url = new URL(value); url.hash = ""; return url.href.replace(/\/$/, ""); } catch { return value.trim(); }
}

function quoteReceipt(quote: string, receipts: ToolReceipt[]): ToolReceipt | undefined {
  const needle = quote.replace(/\s+/g, " ").toLocaleLowerCase();
  return receipts.find(receipt => receipt.status === "ok" && typeof receipt.pageText === "string" &&
    receipt.pageText.replace(/\s+/g, " ").toLocaleLowerCase().includes(needle));
}

/** Validates action claims, receipt references, source URLs and direct quotations against this turn only. */
export function validateAnswer(answer: string, receipts: ToolReceipt[]): { answer:string; violations:string[] } {
  const clean = String(answer || "").replace(/```[\s\S]*?```/g,"[code omitted]");
  const sentences = clean.split(/(?<=[.!?;])\s+|\n+/).filter(Boolean);
  const kept:string[] = [];
  const violations:string[] = [];
  const receiptById = new Map(receipts.map(receipt => [receipt.id,receipt]));

  for (const sentence of sentences) {
    if (sentence.trim().startsWith(">")) { kept.push(sentence); continue; }
    const bad:string[] = [];
    const citedIds = [...sentence.matchAll(/\[r(\d+)\]/g)].map(match=>"r"+Number(match[1]));
    const cited = citedIds.map(id=>receiptById.get(id)).filter((receipt):receipt is ToolReceipt=>Boolean(receipt));
    if (citedIds.some(id=>!receiptById.has(id))) bad.push("fake_receipt_reference");

    const autoRefs = new Set<string>();
    const matchingRules = RULES.filter(rule=>rule.pattern.test(sentence));
    for (const rule of matchingRules) {
      const index = sentence.search(rule.pattern);
      const prefix = index >= 0 ? sentence.slice(0,index) : "";
      const negated = /\b(?:not|never|don't|do not|can't|cannot|couldn't|didn't|haven't|hasn't|inte|aldrig|kunde inte|har inte)\b/i.test(prefix);
      if (negated) continue;
      const backing = citedIds.length
        ? cited.find(receipt=>receipt.status==="ok"&&rule.tools.includes(receipt.tool))
        : supported(rule,receipts);
      if (!backing) bad.push(citedIds.length ? "receipt_mismatch:"+rule.category : rule.category);
      else if (!citedIds.length) autoRefs.add(backing.id);
    }

    const quotes = [...sentence.matchAll(/["“„»«]([^”“”„»«]{5,})["”»]/g)].map(match=>match[1]);
    for (const quote of quotes) {
      const source = quoteReceipt(quote,citedIds.length ? cited : receipts);
      if (!source) bad.push(citedIds.length ? "quote_ref_mismatch" : "unbacked_quote");
      else if (!citedIds.length) autoRefs.add(source.id);
    }

    const urls = [...sentence.matchAll(/https?:\/\/[^\s"'<>|]+/g)].map(match=>match[0]);
    for (const url of urls) {
      const source = receipts.find(receipt=>receipt.status==="ok"&&normalizeUrl(receipt.url||"")===normalizeUrl(url));
      if (!source) bad.push("uncited_url");
      else if (!citedIds.length) autoRefs.add(source.id);
    }

    if (bad.length) {
      violations.push(...bad);
      continue;
    }
    kept.push(autoRefs.size ? sentence.replace(/\s+$/,"") + " [" + [...autoRefs].join("] [") + "]" : sentence);
  }

  const answerOut = kept.join(" ").replace(/\s+/g," ").trim();
  return { answer: answerOut || "Inga verifierade påståenden kunde behållas från svaret.", violations:[...new Set(violations)] };
}
