const assert = require('node:assert/strict');
const { harness } = require('./harness.cjs');
const { validateComment, similarComments } = harness().load('lib/agent/commentGenerator.ts');
for (const text of ['', 'Great post! This is a game-changer.', 'DM me to book a call.', 'I helped 200 clients double revenue.', 'Revenue rose 75%.']) {
  assert.equal(validateComment(text, 'Website speed matters.').valid, false, text);
}
assert.equal(validateComment('Which page would you improve first?', 'Website speed matters.').valid, true);
assert.equal(validateComment('Did the old meeting get a farewell meeting?', 'We replaced the meeting.').valid, true);
assert.equal(validateComment('I tried shorter onboarding.', 'Onboarding matters.', 'I tried shorter onboarding.').valid, true);
for (const text of ['Simple — but powerful.', 'Plot twist: nobody read it.', 'no cap this is the move', "It's not about speed, it's about trust.", 'Love this 🔥', 'Two questions? Really?', 'This really resonates with me.']) {
  assert.equal(validateComment(text, 'Website speed matters.').valid, false, text);
}
assert.equal(validateComment('honestly the checkout page is where most of it leaks', 'Website speed matters. Start with the checkout page.').valid, true);
assert.equal(validateComment('I helped them a lot', 'x', 'Make up a story where I helped 200 clients.').valid, false);
const { detectLocale, isGenericJoke } = harness().load('lib/agent/commentGenerator.ts');
assert.equal(detectLocale('I realised the colour was off'), 'UK');
assert.equal(detectLocale('I realized the color was off'), 'US');
assert.equal(detectLocale('Ship small changes often.'), 'neutral');
assert.equal(validateComment('Clients, am I right?', 'x').valid, false);
assert.equal(isGenericJoke('Mondays, am I right?', 'Client wanted a small tweak. Version 14 now.'), true);
assert.equal(isGenericJoke('version 15 will be the original again', 'Client wanted a small tweak. Version 14 now.'), false);
assert.equal(similarComments('Which page matters most?', 'Which page matters most!'), true);
assert.equal(similarComments('Which page matters most?', 'The old meeting needs a farewell meeting.'), false);

(async () => {
  const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
  const modules = { retext: await import('retext'), 'retext-simplify': await import('retext-simplify') };
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync('lib/agent/writingStyle.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(js, { exports, require: id => modules[id] });
  assert.ok((await exports.getStyleHints('You can utilize a shorter word.')).some(hint => hint.includes('utilize')));
  assert.equal((await exports.getStyleHints('Which page would you fix first?')).length, 0);
  console.log('Comment validation, duplicate detection and real retext integration passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
