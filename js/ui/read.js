// The Read screen: the list of chapters, and one chapter as four steps: read, understand, write, speak.
import { h, clear } from './dom.js';
import { latin, rich } from './format.js';
import { recorder } from './recorder.js';
import { checkText } from '../engine/checker.js';
import { studiedWords } from '../core/modes.js';
import {
  splitLine, lookup, isName, coverage, findChapter, isDone, nextChapter, unknownWords, writingForCorrection,
  readKey, writeKey, lookKey,
} from '../core/reading.js';

export function renderRead(root, app, chapterId) {
  const found = chapterId ? findChapter(app.content, chapterId) : null;
  if (found) renderChapter(root, app, found);
  else renderList(root, app);
}

function renderList(root, app) {
  const { content, store } = app;
  const items = store.state.items;
  const studied = studiedWords(content, items);
  const next = nextChapter(content, items);
  root.append(h('header', { class: 'page-head' }, h('h1', null, 'Read'),
    h('p', { class: 'sub' }, 'Short chapters in Latin. Read, answer, write, then say it aloud. Tap any word for help.')));

  for (const story of content.stories || []) {
    root.append(h('h2', { class: 'la' }, latin(story.title, store.state.settings)), h('p', { class: 'sub' }, story.blurb));
    story.chapters.forEach((ch, n) => {
      const rec = items[readKey(ch.id)];
      const cov = Math.round(coverage(content, ch, studied).share * 100);
      root.append(h('a', { class: `card chapter${next?.chapter === ch ? ' here' : ''}`, href: `#/read/${ch.id}` },
        h('div', { class: 'stage-top' },
          h('span', { class: 'stage-title' }, h('span', { class: 'stage-n' }, String(n + 1)), h('span', { class: 'la' }, latin(ch.title, store.state.settings))),
          h('span', { class: 'stage-state' }, rec?.of ? `${rec.best}/${rec.of} right` : next?.chapter === ch ? 'Next' : '')),
        h('div', { class: 'meta' }, `${ch.titleEn} · you have studied ${cov}% of its words`)));
    });
  }

  const text = writingForCorrection(content, items);
  const msg = h('p', { class: 'status', role: 'status' });
  const box = h('textarea', { rows: 8, class: 'paste', readOnly: true, hidden: true, value: text, 'aria-label': 'Your writing' });
  root.append(h('h2', null, 'Your writing'), h('div', { class: 'card' },
    h('p', { class: 'sub' }, text
      ? 'The app checks only that your words exist. For real correction, copy your writing and paste it into a Claude chat.'
      : 'What you write in a chapter is collected here, ready to be corrected.'),
    text ? h('button', { class: 'btn primary', onclick: async () => {
      try {
        await navigator.clipboard.writeText(text);
        msg.textContent = 'Copied. Paste it into a chat.';
      } catch {
        box.hidden = false;
        box.select();
        msg.textContent = 'Could not copy automatically. Select the text below and copy it.';
      }
    } }, 'Copy for correction') : null,
    box, msg));
}

function renderChapter(root, app, { story, chapter, n }) {
  const { content, store } = app;
  const settings = store.state.settings;
  const show = (la) => latin(la, settings);
  const next = story.chapters[n + 1];
  const body = h('div', { class: 'chapter-body' });
  const STEPS = [['read', 'Read'], ['understand', 'Questions'], ['write', 'Write'], ['speak', 'Speak']];
  const tabs = STEPS.map(([id, name]) => h('button', { class: 'pill', onclick: () => go(id) }, name));
  root.append(
    h('header', { class: 'page-head' },
      h('a', { class: 'meta', href: '#/read' }, '← All chapters'),
      h('h1', { class: 'la' }, show(chapter.title)),
      h('p', { class: 'sub' }, `Chapter ${n + 1} of ${story.chapters.length} · ${chapter.titleEn}`)),
    h('div', { class: 'pills tabs' }, tabs),
    body);

  // the story, each word tappable
  function text() {
    const help = h('div', { class: 'gloss-pop', role: 'status', hidden: true });
    let picked = null;
    const tap = (word, btn) => {
      picked?.classList.remove('picked');
      picked = btn;
      btn.classList.add('picked');
      const all = lookup(content, word).slice(0, 3);
      clear(help);
      help.hidden = false;
      for (const w of all) {
        help.append(h('p', null,
          h('strong', { class: 'la' }, show(w.lemma)), ` — ${w.gloss}`,
          w.enc ? ' (+ -ne: makes a yes/no question)' : '',
          w.labels.length ? h('small', null, ` · here possibly: ${w.labels.slice(0, 3).join(' or ')}`) : null));
      }
      // remember what you needed help with: it comes up first among the new word cards
      const top = all[0];
      if (top && !isName(top.lemma) && content.wordRank.has(top.lexId)) store.putItem(lookKey(top.lexId), {});
      btn.closest('.line').after(help);
    };
    const lines = chapter.lines.map(([la, en]) => {
      const english = h('div', { class: 'line-en', hidden: true }, en);
      return h('div', { class: 'line' },
        h('p', { class: 'line-la' },
          splitLine(la).map(({ t, word }) => {
            if (!word) return t;
            const b = h('button', { type: 'button', class: 'w' }, show(t));
            b.addEventListener('click', () => tap(t, b));
            return b;
          }),
          h('button', { type: 'button', class: 'en-btn', 'aria-label': 'Show English', onclick: () => { english.hidden = !english.hidden; } }, 'EN')),
        english);
    });
    return h('div', { class: 'card story' }, lines);
  }

  const steps = {
    read() {
      body.append(
        h('p', { class: 'sub' }, 'First read it through without help and get the gist. Then tap the words you do not know. “EN” shows a line in English.'),
        text(),
        h('button', { class: 'btn primary wide', onclick: () => go('understand') }, 'I have read it: ask me'));
    },

    understand() {
      let answered = 0;
      let right = 0;
      const total = chapter.questions.length;
      const done = h('div', { class: 'card center', hidden: true });
      chapter.questions.forEach((q, i) => {
        const why = h('p', { class: 'note' });
        const options = q.options.map((o, k) => ({ o, ok: k === 0, r: Math.random() })).sort((a, b) => a.r - b.r);
        const buttons = options.map(({ o, ok }) => h('button', { class: 'opt', onclick: (ev) => {
          buttons.forEach((b) => { b.disabled = true; });
          ev.currentTarget.classList.add(ok ? 'right' : 'wrong');
          if (!ok) {
            buttons[options.findIndex((x) => x.ok)].classList.add('right');
            const [la, en] = chapter.lines[q.line];
            why.append('The text says: ', h('i', { class: 'la' }, show(la)), ` (${en})`);
          }
          store.recordActivity(ok);
          answered++;
          if (ok) right++;
          if (answered === total) finish();
        } }, h('span', { class: 'la' }, show(o))));
        body.append(h('div', { class: 'card question' },
          h('p', { class: 'eyebrow' }, `Question ${i + 1} of ${total}`),
          h('p', { class: 'prompt la' }, show(q.q)),
          h('div', { class: 'options' }, buttons), why));
      });
      body.append(h('details', null, h('summary', null, 'Look at the text again'), text()), done);

      function finish() {
        const rec = store.getItem(readKey(chapter.id)) || {};
        store.putItem(readKey(chapter.id), { ...rec, of: total, best: Math.max(rec.best || 0, right) });
        done.hidden = false;
        done.append(h('h3', null, `${right} of ${total} right`),
          h('button', { class: 'btn primary', onclick: () => go('write') }, 'Now write'));
        done.scrollIntoView?.({ block: 'nearest' });
      }
    },

    write() {
      // 1. a question with a checkable answer
      const input = h('input', { type: 'text', class: 'ans', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, lang: 'la', 'aria-label': 'Your answer' });
      const out = h('div', { role: 'status' });
      const check = () => {
        if (!input.value.trim()) return;
        const r = checkText(chapter.write.accept, input.value, { strictMacrons: settings.strictMacrons }, content.index);
        store.recordActivity(r.result === 'correct');
        clear(out);
        out.className = `feedback ${r.result}`;
        out.append(h('h3', null, { correct: 'Correct!', close: 'Almost', wrong: 'Not quite' }[r.result]),
          h('p', { class: 'answer la' }, show(r.result === 'correct' ? input.value.trim() : r.best)),
          ...(r.note ? [h('p', { class: 'note' }, r.note)] : []),
          ...(r.diag || []).map((d) => h('p', { class: 'explain' }, rich(d.msg, settings, { macrons: true }))));
      };
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); check(); } });
      body.append(h('div', { class: 'card' },
        h('p', { class: 'eyebrow' }, 'Answer the question'),
        h('p', { class: 'prompt la' }, show(chapter.write.q)),
        input,
        h('button', { class: 'btn primary', onclick: check }, 'Check'),
        out));

      // 2. free writing: saved as you type; the app can only check that the words exist
      const area = h('textarea', { rows: 6, class: 'ans compose', lang: 'la', spellcheck: false, autocapitalize: 'sentences', 'aria-label': 'Your own Latin', value: store.getItem(writeKey(chapter.id))?.text || '' });
      const state = h('p', { class: 'note', role: 'status' });
      area.addEventListener('input', () => { store.putItem(writeKey(chapter.id), { text: area.value }); state.textContent = 'Saved.'; });
      body.append(h('div', { class: 'card' },
        h('p', { class: 'eyebrow' }, 'Your own words'),
        h('p', null, chapter.compose.prompt),
        h('p', { class: 'note' }, 'Ways to start: ', h('i', { class: 'la' }, show(chapter.compose.hint))),
        area,
        h('button', { class: 'btn', onclick: () => {
          const odd = unknownWords(content.index, area.value);
          state.textContent = !area.value.trim() ? 'Write something first.'
            : odd.length ? `Not in the app’s dictionary (check the spelling): ${odd.join(', ')}`
              : 'Every word is a real form. The app cannot check the grammar: use “Copy for correction” on the Read screen.';
        } }, 'Check my spelling'),
        state));
      body.append(h('button', { class: 'btn primary wide', onclick: () => go('speak') }, 'Now speak'));
    },

    speak() {
      body.append(h('div', { class: 'card' },
        h('p', { class: 'eyebrow' }, '1. Read aloud'),
        h('p', { class: 'sub' }, 'Read the chapter aloud in phrases, not word by word. Stretch the long vowels (turn on macrons in Settings to see them).'),
        h('p', { class: 'script-la' }, show(chapter.lines.map((l) => l[0]).join(' '))),
        recorder(app)));

      const model = h('div', { hidden: true },
        h('p', { class: 'label' }, 'One way to say it:'),
        h('p', { class: 'script-la' }, show(chapter.tell.model)));
      const rec = store.getItem(readKey(chapter.id)) || {};
      const state = h('p', { class: 'note', role: 'status' }, rec.said ? `Last time: ${rec.said}.` : '');
      const rate = (label) => h('button', { class: 'btn small', onclick: () => {
        store.putItem(readKey(chapter.id), { ...(store.getItem(readKey(chapter.id)) || {}), said: label });
        store.recordActivity(label !== 'Not yet');
        state.textContent = `Saved: ${label}.`;
      } }, label);
      body.append(h('div', { class: 'card' },
        h('p', { class: 'eyebrow' }, '2. Tell it yourself'),
        h('p', null, chapter.tell.prompt),
        recorder(app),
        h('button', { class: 'btn', onclick: () => { model.hidden = false; } }, 'Show a model'),
        model,
        h('p', { class: 'label' }, 'How did it go?'),
        h('div', { class: 'btn-row' }, rate('Easily'), rate('With effort'), rate('Not yet')),
        state));
      body.append(h('a', { class: 'btn primary wide', href: next ? `#/read/${next.id}` : '#/read' }, next ? `Next chapter: ${next.titleEn}` : 'Back to all chapters'));
    },
  };

  function go(id) {
    clear(body);
    STEPS.forEach(([s], i) => tabs[i].classList.toggle('on', s === id));
    steps[id]();
    window.scrollTo(0, 0);
  }
  go('read');
}
