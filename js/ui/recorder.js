// "Record yourself": record, play it back, compare. The recording stays in memory on this device and is thrown away
// when you leave the screen. (There is no dependable speech recognition or text-to-speech for Latin in browsers, so
// you are the judge of your own pronunciation.)
import { h } from './dom.js';

export function recorder(app) {
  if (!globalThis.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return null;
  let rec = null;
  let stream = null;
  let url = null;
  let gone = false;
  const audio = h('audio', { controls: true, hidden: true });
  const note = h('p', { class: 'note', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn small', onclick: () => (rec?.state === 'recording' ? rec.stop() : start()) }, '● Record yourself');
  const release = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

  async function start() {
    note.textContent = '';
    button.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      note.textContent = 'The microphone is not available. You can still say it aloud.';
      button.disabled = false;
      return;
    }
    if (gone) { release(); return; }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      release();
      button.textContent = '● Record again';
      if (gone) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
      audio.src = url;
      audio.hidden = false;
    };
    rec.start();
    button.disabled = false;
    button.textContent = '■ Stop';
  }

  app.onCleanup(() => {
    gone = true;
    if (rec?.state === 'recording') rec.stop();
    release();
    if (url) URL.revokeObjectURL(url);
  });
  return h('div', { class: 'recorder' }, button, audio, note);
}
