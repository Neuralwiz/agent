export interface ToolReceipt {
  tool: string;
  status: "ok" | "failed";
}

type ClaimRule = { category:string; pattern:RegExp; tools:string[] };

const RULES: ClaimRule[] = [
  { category:"browser_open", pattern:/\b(?:i (?:have )?(?:opened|visited|navigated to|went to|accessed)|jag (?:har )?(?:öppnat|öppnade|besökt|besökte|gått till|gick till|navigerat till|navigerade till))\b/i, tools:["browser_open"] },
  { category:"browser_read", pattern:/\b(?:i (?:have )?(?:read|reviewed|inspected|examined)|jag (?:har )?(?:läst|läste|granskat|granskade|undersökt|inspekterat|inspekterade|kollat|kollade|kontrollerat|kontrollerade))\b/i, tools:["browser_open","browser_observe","browser_click","browser_scroll","browser_back","browser_fill"] },
  { category:"browser_click", pattern:/\b(?:i (?:have )?clicked|jag (?:har )?klickat|klickade)\b/i, tools:["browser_click"] },
  { category:"browser_fill", pattern:/\b(?:i (?:have )?(?:filled|entered|typed)|jag (?:har )?(?:fyllt i|fyllde i|skrivit in|skrev in|angett|angav))\b/i, tools:["browser_fill"] },
  { category:"browser_findings", pattern:/\b(?:i found|i identified|jag hittade|jag identifierade|the page shows|sidan visar)\b/i, tools:["browser_open","browser_observe","browser_click","browser_fill"] },
  { category:"web_search", pattern:/\b(?:i (?:have )?searched|i googled|jag (?:har )?(?:sökt|sökte)|jag googlade)\b/i, tools:["web_search"] },
  { category:"verification", pattern:/\b(?:i (?:have )?(?:verified|confirmed|tested|proved)|jag (?:har )?(?:verifierat|verifierade|bekräftat|bekräftade|testat|testade|bevisat|bevisade))\b/i, tools:["mission_verify"] },
  { category:"identity_action", pattern:/\b(?:i (?:have )?(?:logged in|signed in|authenticated)|jag (?:har )?(?:loggat in|loggade in|autentiserat mig))\b/i, tools:[] },
  { category:"mutation", pattern:/\b(?:i (?:have )?(?:changed|updated|saved|edited|fixed|repaired|modified)|jag (?:har )?(?:ändrat|ändrade|uppdaterat|uppdaterade|sparat|sparade|redigerat|redigerade|fixat|fixade|reparerat|reparerade))\b/i, tools:["workspace_write"] },
  { category:"external_action", pattern:/\b(?:i (?:have )?(?:sent|submitted|published|posted|paid|purchased|ordered|deleted|deployed|accepted|agreed)|jag (?:har )?(?:skickat|skickade|skickat in|publicerat|publicerade|postat|postade|betalat|betalade|köpt|köpte|beställt|beställde|raderat|raderade|deployat|godkänt|godkände|accepterat|accepterade))\b/i, tools:[] }
];


function supported(rule: ClaimRule, receipts: ToolReceipt[]): boolean {
  return rule.tools.length > 0 && receipts.some(receipt => receipt.status === "ok" && rule.tools.includes(receipt.tool));
}

/** Strip only explicit unsupported action claims; questions, offers and negations remain conversational. */
export function validateAnswer(answer: string, receipts: ToolReceipt[]): { answer:string; violations:string[] } {
  const clean = String(answer || "").replace(/```[\s\S]*?```/g, "[code omitted]");
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const kept:string[] = [];
  const violations:string[] = [];
  for (const sentence of sentences) {
    if (sentence.trim().startsWith(">")) {
      kept.push(sentence);
      continue;
    }
    const matching = RULES.filter(candidate => candidate.pattern.test(sentence));
    const unsupported = matching.filter(rule => {
      const index = sentence.search(rule.pattern);
      const prefix = index >= 0 ? sentence.slice(0,index) : "";
      const negated = /\b(?:not|never|don't|do not|can't|cannot|couldn't|didn't|haven't|hasn't|inte|aldrig|kunde inte|har inte)\b/i.test(prefix);
      return !negated && !supported(rule,receipts);
    });
    if (!unsupported.length) kept.push(sentence);
    else violations.push(...unsupported.map(rule => rule.category));
  }
  if (!violations.length) return { answer:clean.trim(), violations };
  const safe = kept.join(" ").trim();
  return {
    answer: safe
      ? safe + " I have removed action claims that this run could not substantiate."
      : "I can't substantiate that action from this run. The available browser evidence is incomplete.",
    violations:[...new Set(violations)]
  };
}
