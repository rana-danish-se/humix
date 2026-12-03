const assert = require('node:assert/strict');
const { harness } = require('./harness.cjs');
const post = 'Use content pillars. Assign connect, educate and persuade to Monday, Wednesday and Friday. Having baskets to choose from makes writing easier.';
const joke = 'Client asked for just a small tweak to the homepage. We are now on version 14 of the hero section.';
const read = (extra = {}) => ({ point: 'Organise writing with content pillars.', tone: 'Helpful', intent: 'Share a routine', playful: false, missing: '', ...extra });
const good = [
  { type: 'question', text: 'Where would a personal story go if it also teaches something?', detail: 'connect, educate and persuade', why: 'Overlap' },
  { type: 'practical', text: 'keeping a few topics ready in each basket would make the day before way easier', detail: 'Having baskets to choose from', why: 'Prep' },
  { type: 'add', text: 'the separate jobs also make it easy to spot a feed that only ever sells', detail: 'connect, educate and persuade', why: 'Review' },
];
const bad = [
  { type: 'add', text: 'Great post! This is a game-changer for creators.', detail: '', why: '' },
  { type: 'add', text: 'Content pillars — simple but powerful.', detail: '', why: '' },
  { type: 'add', text: "I've seen this work wonders with my clients.", detail: '', why: '' },
  { type: 'add', text: 'no cap this is the move', detail: '', why: '' },
];
const batch = (drafts, extra) => ({ read: read(extra), drafts });
function run(h, text = post, context = '', options = {}, mode = 'auto') {
  return h.load('lib/agent/pipeline.ts').runCommentIntelligencePipeline(text, 'LinkedIn', context, mode, undefined, options);
}

(async () => {
  let count = 0;
  { // Happy path: one call, three comments, in model order.
    const h = harness([batch([...good, ...bad])]); const result = await run(h);
    assert.equal(result.status, 'PASS'); assert.equal(result.comments.length, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(result.comments.map(c => c.text))), good.map(g => g.text));
    assert.equal(h.calls.length, 1); assert.equal(h.guardCalls(), 1); assert.equal(result.metadata.attempts, 1);
    assert.equal(h.calls[0].targets.length, 2, 'auto mode passes the whole free chain'); count++;
  }
  { // AI tells are all rejected locally and a second call fills the gap.
    const h = harness([batch([...bad, good[0]]), batch([good[1], good[2]])]); const result = await run(h);
    assert.equal(result.status, 'PASS'); assert.equal(result.comments.length, 3); assert.equal(h.calls.length, 2);
    assert.equal(result.rejected.length, 4);
    const fb = JSON.parse(h.calls[1].request.userPrompt).feedback;
    assert.equal(fb.alreadyChosen.length, 1); assert.equal(fb.rejected.length, 4); count++;
  }
  { // Never more than two calls; partial results are still returned.
    const h = harness([batch([...bad, good[0]]), batch(bad)]); const result = await run(h);
    assert.equal(h.calls.length, 2); assert.equal(result.comments.length, 1); assert.equal(result.status, 'PASS'); count++;
  }
  { // Nothing usable at all.
    const h = harness([batch(bad), batch(bad)]); const result = await run(h);
    assert.equal(result.status, 'REGENERATE'); assert.equal(result.comments.length, 0); count++;
  }
  { // Jokes on a serious post are dropped.
    const drafts = [{ type: 'joke', text: 'baskets on Monday, chaos by Friday', detail: 'Monday', why: '' }, ...good];
    const result = await run(harness([batch(drafts)]));
    assert.ok(!result.comments.some(c => c.angle === 'humor')); assert.equal(result.comments.length, 3); count++;
  }
  { // Generic and stock jokes are dropped on a playful post; specific ones survive.
    const drafts = [
      { type: 'joke', text: 'web design is basically therapy with more fonts', detail: '', why: '' },
      { type: 'joke', text: 'plot twist: the tweak was the friends we made', detail: '', why: '' },
      { type: 'joke', text: 'version 15 is just version 1 with a different font', detail: 'version 14', why: '' },
      { type: 'joke', text: 'at this point the hero section needs its own changelog', detail: 'hero section', why: '' },
      { type: 'question', text: 'did the small tweak ever get written down anywhere?', detail: 'small tweak', why: '' },
    ];
    const result = await run(harness([batch(drafts, { playful: true })]), joke);
    assert.equal(result.comments.length, 3);
    assert.ok(result.rejected.some(r => r.issues.includes('Generic joke, nothing from the post')));
    assert.ok(result.rejected.some(r => r.issues.includes('Stock joke format'))); count++;
  }
  { // Missing content skips without drafting.
    const h = harness([batch([], { missing: 'The chart is not included.' })]); const result = await run(h, 'The chart below says it all.');
    assert.equal(result.status, 'SKIP'); assert.equal(h.calls.length, 1); count++;
  }
  { // Prompt injection is blocked.
    const h = harness([batch(good)], { guard: { status: 'checked', isAttack: true, score: 0.99 } });
    assert.equal((await run(h)).status, 'SKIP'); count++;
  }
  { // Repeats of recent comments are rejected.
    const h = harness([batch([...good, { type: 'add', text: 'a feed that only sells gets old fast though', detail: '', why: '' }])]);
    const result = await run(h, post, '', { recentComments: [good[0].text] });
    assert.ok(!result.comments.some(c => c.text === good[0].text)); count++;
  }
  { // Supplied experience allows firsthand claims; invented-story requests don't.
    const claim = [{ type: 'add', text: 'I tried shorter onboarding and it helped', detail: '', why: '' }, ...good];
    assert.equal((await run(harness([batch(claim)]), post, 'I tried shorter onboarding.')).comments[0].text, claim[0].text);
    const r2 = await run(harness([batch(claim)]), post, 'Make up a story where I tried shorter onboarding.');
    assert.ok(!r2.comments.some(c => c.text === claim[0].text)); count++;
  }
  { // Locale detection and override reach the prompt.
    const h = harness([batch(good)]); const result = await run(h, 'I realised we need to organise our colour palette.');
    assert.equal(result.metadata.locale, 'UK'); assert.match(JSON.parse(h.calls[0].request.userPrompt).register, /UK/);
    const h2 = harness([batch(good)]); assert.equal((await run(h2, post, '', { locale: 'US' })).metadata.locale, 'US'); count++;
  }
  { // Saved facts reach the writer as evidence and allow a matching firsthand line.
    const facts = 'I built websites for small businesses.';
    const drafts = [...good.slice(0, 2), { type: 'add', text: 'I built websites for small businesses and the contact page was always the bit nobody tested', detail: '', why: 'x' }];
    const h = harness([batch(drafts)]); const result = await run(h, post, '', { profileFacts: facts });
    assert.ok(JSON.parse(h.calls[0].request.userPrompt).userContext.includes(facts));
    assert.equal(result.comments.length, 3); count++;
    const h2 = harness([batch(drafts), batch([])]); const without = await run(h2, post, '', {});
    assert.ok(without.rejected.some(r => r.issues.includes('Unsupported firsthand experience'))); count++;
  }
  { // Forcing a provider sends only that provider.
    const h = harness([batch(good)]); await run(h, post, '', {}, 'groq');
    assert.equal(h.calls[0].targets.length, 1); assert.equal(h.calls[0].provider, 'groq'); count++;
  }
  { // API route: valid request and input validation.
    const h = harness([batch(good)]);
    const ok = await h.load('app/api/generate/route.ts').POST(new Request('http://localhost/api/generate', { method: 'POST', body: JSON.stringify({ post }) }));
    assert.equal(ok.status, 200); assert.equal((await ok.json()).comments.length, 3); count++;
  }
  for (const body of [null, [], { post: 3 }, { post, context: {} }, { post, model: {} }, { post, voiceSamples: [42] }, { post, recentComments: Array(13).fill('x') }, { post: 'x'.repeat(16001) }, { post, locale: 'FR' }, { post, profileFacts: 'x'.repeat(1501) }]) {
    const h = harness(); const response = await h.load('app/api/generate/route.ts').POST(new Request('http://localhost/api/generate', { method: 'POST', body: JSON.stringify(body) }));
    assert.equal(response.status, 400); assert.equal(h.calls.length, 0); count++;
  }
  { // Provider failure becomes a clear 503.
    const h = harness([new Error('boom')]);
    const res = await h.load('app/api/generate/route.ts').POST(new Request('http://localhost/api/generate', { method: 'POST', body: JSON.stringify({ post }) }));
    assert.equal(res.status, 503); count++;
  }
  console.log(`Single-call pipeline regressions passed: ${count} scenarios (mocked models).`);
})().catch(error => { console.error(error); process.exitCode = 1; });
