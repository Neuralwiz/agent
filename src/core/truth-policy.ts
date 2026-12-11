export interface ToolReceipt {
  id: string;
  tool: string;
  status: "ok" | "failed";
  url?: string;
  pageText?: string;
  sources?: Array<{ url:string; text?:string }>;
}

type ClaimRule = { category:string; pattern:RegExp; tools:string[] };

const RULES: ClaimRule[] = [
  { category:"browser_open", pattern:/\b(?:i (?:have )?(?:opened|visited|navigated to|went to|accessed)|jag (?:har )?(?:öppnat|öppnade|besökt|besökte|gått till|gick till|navigerat till|navigerade till))\b/i, tools:["browser_open"] },
  { category:"browser_read", pattern:/\b(?:i (?:have )?(?:read|reviewed|inspected|examined|checked)|jag (?:har )?(?:läst|läste|granskat|granskade|undersökt|inspekterat|inspekterade|kollat|kollade|kontrollerat|kontrollerade))\b/i, tools:["browser_open","browser_observe","browser_click","browser_scroll","browser_back","browser_fill","web_read"] },
  { category:"browser_click", pattern:/\b(?:i (?:have )?clicked|jag (?:har )?(?:klickat|klickade))\b/i, tools:["browser_click"] },
  { category:"browser_fill", pattern:/\b(?:i (?:have )?(?:filled|entered|typed)|jag (?:har )?(?:fyllt i|fyllde i|skrivit in|skrev in|angett|angav))\b/i, tools:["browser_fill"] },
  { category:"browser_findings", pattern:/\b(?:i found|i identified|jag hittade|jag identifierade|the page shows|sidan visar)\b/i, tools:["browser_open","browser_observe","browser_click","browser_fill","search_web","web_read"] },
  { category:"web_search", pattern:/\b(?:i (?:have )?searched|i googled|jag (?:har )?(?:sökt|sökte)|jag googlade)\b/i, tools:["search_web"] },
  { category:"verification", pattern:/\b(?:i (?:have )?(?:verified|confirmed|tested|proved)|jag (?:har )?(?:verifierat|verifierade|bekräftat|bekräftade|testat|testade|bevisat|bevisade))\b/i, tools:["mission_verify"] },
  { category:"identity_action", pattern:/\b(?:i (?:have )?(?:logged in|signed in|authenticated)|jag (?:har )?(?:loggat in|loggade in|autentiserat mig))\b/i, tools:[] },
  { category:"mutation", pattern:/\b(?:i (?:have )?(?:changed|updated|saved|edited|fixed|repaired|modified)|jag (?:har )?(?:ändrat|ändrade|uppdaterat|uppdaterade|sparat|sparade|redigerat|redigerade|fixat|fixade|reparerat|reparerade))\b/i, tools:["workspace_write"] },
  { category:"external_action", pattern:/\b(?:i (?:have )?(?:sent|submitted|published|posted|paid|purchased|ordered|deleted|deployed|accepted|agreed)|jag (?:har )?(?:skickat|skickade|skickat in|publicerat|publicerade|postat|postade|betalat|betalade|köpt|köpte|beställt|beställde|raderat|raderade|deployat|godkänt|godkände|accepterat|accepterade)|(?:and|then) (?:sent|submitted|published|posted|paid|purchased|ordered|deleted|deployed|accepted|agreed)|(?:och|sedan) (?:skickat|skickade|skickat in|publicerat|publicerade|postat|postade|betalat|betalade|köpt|köpte|beställt|beställde|raderat|raderade|deployat|godkänt|godkände|accepterat|accepterade))\b/i, tools:[] }
];

const NUMBER_WORDS: Record<string,number> = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,en:1,ett:1,två:2,tre:3,fyra:4,fem:5,sex:6,sju:7,åtta:8,nio:9,tio:10};

function supported(rule: ClaimRule, receipts: ToolReceipt[]): ToolReceipt | undefined {
  return [...receipts].reverse().find(receipt => receipt.status === "ok" && rule.tools.includes(receipt.tool));
}
function normalizeUrl(value:string): string {
  try {
    const url = new URL(value.replace(/[).,;:!?]+$/,""));
    return (url.origin + url.pathname).replace(/\/$/,"").toLowerCase();
  } catch { return ""; }
}
function quoteReceipt(quote:string, receipts:ToolReceipt[]): ToolReceipt | undefined {
  const needle = quote.replace(/\\s+/g," ").trim().toLocaleLowerCase();
  return receipts.find(receipt => receipt.status === "ok" && (
    (typeof receipt.pageText === "string" && receipt.pageText.replace(/\\s+/g," ").toLocaleLowerCase().includes(needle)) ||
    (receipt.sources || []).some(source => typeof source.text === "string" && source.text.replace(/\\s+/g," ").toLocaleLowerCase().includes(needle))
  ));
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

    const quotes = [...sentence.matchAll(/["“„»«]([^"“”„»«]{5,})["”»]/g)].map(match=>match[1]);
    for (const quote of quotes) {
      const source = quoteReceipt(quote,citedIds.length ? cited : receipts);
      if (!source) bad.push(citedIds.length ? "quote_ref_mismatch" : "unbacked_quote");
      else if (!citedIds.length) autoRefs.add(source.id);
    }

    const urls = [...sentence.matchAll(/https?:\/\/[^\s"'<>|]+/g)].map(match=>match[0]);
    for (const url of urls) {
      const source = receipts.find(receipt=>receipt.status==="ok"&&(
        normalizeUrl(receipt.url||"")===normalizeUrl(url) ||
        (receipt.sources || []).some(item=>normalizeUrl(item.url)===normalizeUrl(url))
      ));
      if (!source) bad.push("uncited_url");
      else if (citedIds.length && !cited.some(receipt=>receipt.id===source.id)) bad.push("url_ref_mismatch");
      else if (!citedIds.length) autoRefs.add(source.id);
    }

    const countMatch = /\b(?:i|we|jag|vi)\s+(?:have\s+|har\s+)?(?:opened|visited|read|inspected|läst|läste|öppnat|öppnade|besökt|besökte)\s+(one|two|three|four|five|six|seven|eight|nine|ten|en|ett|två|tre|fyra|fem|sex|sju|åtta|nio|tio|\d+)\s+(?:pages?|sites?|websites?|sidor|webbplatser)\b/i.exec(sentence);
    if (countMatch) {
      const claimed = /^\d+$/.test(countMatch[1]) ? Number(countMatch[1]) : NUMBER_WORDS[countMatch[1].toLowerCase()];
      const observedUrls = receipts.filter(receipt=>receipt.status==="ok").flatMap(receipt=>[
        ...(receipt.url ? [receipt.url] : []),
        ...(receipt.sources || []).map(source=>source.url)
      ]);
      const observed = new Set(observedUrls.map(normalizeUrl).filter(Boolean)).size;
      if (claimed > observed) bad.push("count_mismatch");
    }

    if (bad.length) violations.push(...bad);
    else {
      const suffix = [...autoRefs].map(id=>`[${id}]`).join(" ");
      kept.push(suffix ? sentence.trim()+" "+suffix : sentence);
    }
  }

  if (!violations.length) return { answer:kept.join(" ").trim(), violations };
  const safe = kept.join(" ").trim();
  return {
    answer: safe ? safe+" I removed claims or sources that this run could not substantiate." : "I can't substantiate that action from this run. The available browser evidence is incomplete.",
    violations:[...new Set(violations)]
  };
}
