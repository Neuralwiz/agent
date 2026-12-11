/**
 * Only direct requests to open or inspect a named page require an owner-supplied URL.
 * Research, search, comparisons, and general questions can use the web research tools.
 */
export function requiresExplicitBrowserUrl(text: string): boolean {
  const normalized = text.toLocaleLowerCase("sv-SE");
  return /\b(open|visit|go to|navigate to|browse to|load|inspect|look at|read this page|check this page|öppna|besök|gå till|navigera till|ladda|inspektera|granska sidan|kolla sidan|titta på sidan)\b/.test(normalized);
}
