import { retext } from "retext";
import retextSimplify from "retext-simplify";
import type { ResolvedLocale } from "@/lib/llm/types";

// Original short-comment guidance informed by Humanizer and Stop Slop.
// See THIRD_PARTY_NOTICES.md.
export const WRITING_STYLE = `HOW THE COMMENTER WRITES
Like someone typing on their phone between calls. A reply to one person, never a mini article.
- 1-2 short sentences. Usually 8-35 words. A good joke can be 5 words.
- Plain words, contractions always (it's, don't, you're). Fragments are fine. Lowercase start is fine.
- Start with the actual thought. No praise opener, no "Great post", no restating the post back.
- Max one question. Some comments have no question.
- Opinions and small reactions are fine ("that's a lot to carry solo"). Praise only if it names something specific, in a few words.
- Vary rhythm. Don't end on a neat quotable line.
NEVER: em dashes or en dashes, semicolons, colons that set up a reveal, hashtags, emojis, more than one exclamation mark,
"not X but Y" or "it's not X, it's Y" contrasts, lists of three, asking a question and answering it,
business jargon, motivational slogans, summarising what you just said.`;

export function localeGuide(locale: ResolvedLocale): string {
  if (locale === "UK") return `REGISTER: the author writes British English. Use UK spelling (realise, colour, organise).
Light British phrasing is fine when it fits naturally: "fair point", "spot on", "to be fair", "a bit", "reckon", "brilliant".
Use at most one such phrase per comment, often none.`;
  if (locale === "US") return `REGISTER: the author writes American English. Use US spelling (realize, color, organize).
Light American phrasing is fine when it fits naturally: "honestly", "for real though", "100%", "this is so real", "pretty wild", "kinda", "a ton".
Use at most one such phrase per comment, often none.`;
  return `REGISTER: plain international English that reads naturally to both UK and US readers. Casual, not slangy.`;
}

const processor = retext().use(retextSimplify);
export async function getStyleHints(text: string): Promise<string[]> {
  const file = await processor.process(text);
  return file.messages.slice(0, 6).map(message => message.reason);
}
