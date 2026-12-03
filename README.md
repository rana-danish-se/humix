# Humix: three comments worth posting

Select a post, press a shortcut, get 3 comment options in a few seconds. Pick one, tweak a
word if you like, copy, and post it yourself. Humix never posts, clicks or types on any site.

## Setup (once)

Humix runs on Vercel. In the Vercel project, under Settings > Environment Variables, add:

- `GEMINI_API_KEY`: free key from https://aistudio.google.com/apikey (main writer)
- `GROQ_API_KEY`: free key from https://console.groq.com/keys (backup writer and injection check)
- Optional: `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GROQ_MODEL` if a provider renames its models

Then redeploy. To check keys and model names from a computer, put the same keys in
`.env.local` and run `npm run check:models`.

### The Chrome shortcut

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, pick the `extension` folder.
2. It asks once for your Humix address. Paste your Vercel URL.
3. On LinkedIn, select the post's text and press **Alt+Shift+H** (or right-click > Draft comments with Humix).
4. Humix opens (or reuses its tab) and starts drafting straight away.

The extension reads only the text you selected, only when you press the shortcut. It doesn't
read your feed, change the page or post anything. LinkedIn's rules ban tools that automate
activity, so always post by hand. Copy and paste into Humix works the same way.

## How it works

1. **One call** to the best free model available drafts 6 comments, best first.
   Order: Gemini Flash > Gemini Flash-Lite (separate, larger free quota) > Groq gpt-oss-120b.
   A model that hits its free limit or no longer exists is skipped for 15 minutes.
2. **Local checks** (no AI, instant) throw out drafts with AI tells: dashes, praise openers,
   AI words, "not X but Y", stock joke formats ("plot twist", "said no one ever"...), forced
   slang ("no cap", "innit"...), emojis, made-up experience, made-up stats, promotion,
   repeats of your recent comments, and jokes that don't use anything from the post.
3. The first 3 that pass are shown. If fewer than 3 pass, one more call fills the gap.
4. **UK/US**: Humix spots British or American spelling in the post and matches it. You can
   force UK or US with the dropdown.
5. **It learns from you.** Every comment you copy (including your edits) is saved in this
   browser and sent as a style example next time. No warm-up needed.

## Saved facts, caution flags and replies

- **True facts about you** (under "Make it sound more like you") are saved in the browser.
  They are the only standing source for firsthand claims. A comment may use one when it fits.
- Sensitive posts (loss, layoffs, politics, heated disputes) show a **Careful** note.
- **Reply to a reply**: paste the post, your comment and their reply to get up to three next
  replies. Copying a comment pre-fills the post and your comment. Replies use the same free
  model chain plus rule checks.

## Verification

- `npm run test:comments`: local rules, locale detection, the free model chain, provider
  payloads, API validation, and the comment and reply pipelines with mocked models.
- `npm run lint`, `npx tsc --noEmit`, `npm run build`.
- With the server running: `npm run eval:comments -- --limit=4` runs live fixtures (uses free
  quota). `--case=TC-18` or `--provider=groq` narrows a run.
- The Quality checks tab runs the same fixtures in the app.

Checks catch rule breaks, not whether a comment is good. Read what it gives you before posting.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for writing-rule sources.
