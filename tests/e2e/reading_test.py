"""Reading chapters (tap help, questions, writing, speaking), the speaking round, and the backlog messages."""
from lib import *

check = Checks()
S = "() => window.__app.store.state.items"

with sync_playwright() as p:
    browser, ctx, page, errors = launch(p, permissions=['clipboard-read', 'clipboard-write'])
    open_app(page)
    check('six tabs, Read among them', page.locator('#nav a').count() == 6 and page.inner_text('#nav a >> nth=2') == 'Read')
    check('tabs fit a narrow phone', page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"))
    check('speaking round locked for a new learner', page.locator('.btn.speed:has-text("Speaking round")').is_disabled())
    page.click('a.chapter'); page.wait_for_selector('.story')
    check('Today links to chapter 1', page.url.endswith('#/read/canis.1'), page.url)
    page.click('.w:text-is("villa")')
    pop = page.inner_text('.gloss-pop')
    check('tapping a word explains it', 'country house' in pop, pop)
    check('the looked-up word is remembered', 'look.villa' in page.evaluate(S))
    first = page.evaluate("async () => { const m = await import('/js/core/modes.js'); const a = window.__app; return m.lessonWordCards(a.content, a.store.state.items, [], 1)[0].word; }")
    check('and comes up first as a word card', first == 'villa', first)
    page.click('.en-btn >> nth=0')
    check('EN shows the line in English', page.is_visible('.line-en >> nth=0'))
    page.screenshot(path=f'{SHOTS}/read-story.png')

    page.click('.btn:has-text("I have read it")')
    answers = page.evaluate("() => window.__app.content.stories[0].chapters[0].questions.map(q => q.options[0])")
    cards = page.locator('.question')
    for i, a in enumerate(answers):
        opts = cards.nth(i).locator('.opt')
        want = [k for k in range(4) if strip(opts.nth(k).inner_text().strip()) == strip(a)]
        opts.nth(want[0] if i else (want[0] + 1) % 4).click()      # get the first one wrong on purpose
    check('a wrong answer points to the line', 'The text says' in cards.nth(0).inner_text())
    check('score is saved', page.evaluate(S)['read.canis.1']['best'] == 4)
    page.screenshot(path=f'{SHOTS}/read-questions.png', full_page=True)

    page.click('.btn:has-text("Now write")')
    page.fill('input.ans', 'canis in horto dormit'); page.click('.btn:has-text("Check") >> nth=0')
    check('a written answer is accepted', 'Correct' in page.inner_text('.feedback'))
    page.fill('input.ans', 'canis in hortum dormit'); page.keyboard.press('Enter')
    check('a wrong ending is explained', 'accusative' in page.inner_text('.feedback'), page.inner_text('.feedback')[:200])
    page.fill('textarea.compose', 'Familia mea parva est. Canem habeo. Blorpus.')
    page.click('.btn:has-text("Check my spelling")')
    check('spelling check names the unknown word', 'Blorpus' in page.inner_text('.compose ~ .note'))
    page.screenshot(path=f'{SHOTS}/read-write.png', full_page=True)

    page.click('.btn:has-text("Now speak")')
    page.click('.btn:has-text("Show a model")')
    page.click('.btn:has-text("With effort")')
    check('speaking self-rating saved', page.evaluate(S)['read.canis.1']['said'] == 'With effort')
    page.screenshot(path=f'{SHOTS}/read-speak.png', full_page=True)

    page.evaluate("() => window.__app.store.flush()")
    page.reload(); page.wait_for_selector('h1')
    page.goto(BASE + '#/read'); page.wait_for_selector('a.chapter')
    check('writing survives a reload and is listed', page.locator('.btn:has-text("Copy for correction")').count() == 1)
    check('chapter 1 shows its score, chapter 2 is next', '4/5' in page.inner_text('a.chapter >> nth=0') and 'Next' in page.inner_text('a.chapter >> nth=1'))
    page.click('.btn:has-text("Copy for correction")')
    page.wait_for_function("() => document.querySelector('.status').textContent.length > 0")
    clip = page.evaluate("() => navigator.clipboard.readText()")
    check('the copied text carries task and Latin', 'My Latin:' in clip and 'Canem habeo' in clip and 'Task:' in clip)
    page.screenshot(path=f'{SHOTS}/read-list.png', full_page=True)
    exported = page.evaluate("() => window.__app.store.snapshot().items")
    check('export includes reading and writing', 'write.canis.1' in exported and 'read.canis.1' in exported)

    # --- every chapter opens and every step draws
    for n in range(1, 9):
        page.goto(BASE + f'#/read/canis.{n}'); page.wait_for_selector('.story')
        for name in ('Questions', 'Write', 'Speak'):
            page.click(f'.pill:text-is("{name}")')
    check('all eight chapters draw all four steps', not errors, str(errors))

    # --- speaking round
    page.goto(BASE); page.wait_for_selector('h1')
    know(page, "() => window.__app.content.packs[0].units[0].items.map(i => i.id)", days=8)
    before = page.evaluate(S)['core.1.01']
    start(page, mode='say')
    for _ in range(20):
        if screen(page) == 'done': break
        page.click('.btn:has-text("Show the Latin")')
        page.click('.btn:has-text("I said it")')
        page.click('.feedback .btn.primary')
    check('speaking round completes', 'said well' in page.inner_text('.card.center'), page.inner_text('.card.center')[:80])
    check('and leaves the review schedule alone', page.evaluate(S)['core.1.01'] == before)

    # --- progress saved by v0.9 (old maximum box) keeps working, and a backlog slows but does not stop new work
    know(page, "() => window.__app.content.packs[0].units[0].items.concat(window.__app.content.packs[0].units[1].items, window.__app.content.packs[0].units[2].items).slice(0, 30).map(i => i.id)", box=6, days=-1)
    page.goto(BASE + '#/progress'); page.goto(BASE); page.wait_for_selector('.btn.big')
    check('moderate backlog: half speed, still new material', 'half speed' in page.inner_text('.hold') and ' new' in page.inner_text('.btn.big.primary'), page.inner_text('.btn.big.primary'))
    page.screenshot(path=f'{SHOTS}/today.png', full_page=True)
    check('no console/page errors', not errors, str(errors))
    check.done()
