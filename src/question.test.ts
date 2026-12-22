// Finding what an item asks in the text a bot wrote, and drawing its little markdown safely.
import { assert, test } from 'orca/testing'
import { inlineHtml, optionHtml, plainText, splitQuestion, textHtml } from './question'

test('a question is a line ending in "?" with a list under it; the rest is background', () => {
  assert.deepEqual(splitQuestion('The fix is ready.\n\nShould I ask for a build?\n- Yes, ask (recommended)\n- No, wait'), {
    asks: [{ question: 'Should I ask for a build?', options: ['Yes, ask (recommended)', 'No, wait'] }],
    rest: 'The fix is ready.'
  })
  // Numbered, bold, with blank lines around the answers, and with text after them.
  assert.deepEqual(splitQuestion('1. **Ship today?**\n\n- Yes\n\n- No\n\n2. Tell them?\n* Now\n• Later\nThanks.'), {
    asks: [
      { question: 'Ship today?', options: ['Yes', 'No'] },
      { question: 'Tell them?', options: ['Now', 'Later'] }
    ],
    rest: 'Thanks.'
  })
})

test('text that names no answers is no question', () => {
  for (const text of ['Who should answer them?', 'Pick a day:\n- Tuesday\n- Thursday', 'Two ideas:\n- is it slow?\n- is it wrong?', '']) assert.deepEqual(splitQuestion(text), { asks: [], rest: text })
})

test('bold, code and links are drawn, links as their label; everything else is escaped', () => {
  assert.equal(inlineHtml('**[#120](https://x.test/pull/120) is `a<b>`** & more'), '<b><span class="ref" title="https://x.test/pull/120">#120</span> is <code>a&lt;b&gt;</code></b> &amp; more')
  // Marks inside a link's address or in code stay as they are.
  assert.equal(inlineHtml('[a](https://x.test/**b) and `**c**`'), '<span class="ref" title="https://x.test/**b">a</span> and <code>**c**</code>')
  assert.equal(inlineHtml('[a](https://x.test/"onclick="x)'), '<span class="ref" title="https://x.test/&quot;onclick=&quot;x">a</span>')
  assert.equal(inlineHtml('[a](javascript:alert(1))'), '[a](javascript:alert(1))')
  assert.equal(plainText('**[#120](https://x.test/120) is `ready`**\n\nnow'), '#120 is ready now')
})

test('paragraphs keep their line breaks and lists become lists', () => {
  assert.equal(textHtml('One\ntwo\n- a\n- b\nafter\n\nend'), '<div class="text"><p>One<br>two</p><ul><li>a</li><li>b</li></ul><p>after</p><p>end</p></div>')
})

test('an answer shows its label, whether it is recommended, and why', () => {
  assert.equal(optionHtml('Approve it (recommended): a worker opens the PR'), '<li>Approve it <span class="tag">recommended</span> <span class="why">a worker opens the PR</span></li>')
  assert.equal(optionHtml('Not yet'), '<li>Not yet</li>')
  assert.equal(optionHtml('Use `a: b` here'), '<li>Use <code>a: b</code> here</li>')
})
