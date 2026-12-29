// Noter (#note): one sentence, or a photo, and it is out of the head. « When? » comes later, or never.
import type { Created, Task } from '../../shared/api.ts';
import { api } from './api.ts';
import { icon } from './art.ts';
import { $, esc, toast } from './dom.ts';
import { nameOf, saidText, titleOf, when } from './format.ts';
import { bucket, iAnswer } from './home.ts';
import { h, tx } from './lang.ts';
import { hero, page, pageTitle, top } from './layout.ts';
import { acts, forms, redraw } from './nav.ts';
import { known, navLinks } from './session.ts';
import { inHouse, needState, reload } from './store.ts';
import { answerBox, byLine, photo, sendPhoto } from './task.ts';

let draft = '';
let picture: { file: File; url: string } | null = null;

export async function viewNote(): Promise<void> {
  const d = await needState();
  if (!d) return;
  pageTitle(tx('nav.note'));
  // What someone else asked comes first.
  const inbox = d.tasks.filter(t => bucket(t) === 'inbox').sort((a, b) => Number(a.by === d.me) - Number(b.by === d.me)),
    answered = d.tasks.filter(t => t.answer && !t.gear && !inbox.includes(t)).sort((a, b) => b.answer!.at.localeCompare(a.answer!.at)),
    mine = iAnswer(d);
  const req = (t: Task): string =>
    `<li class="req"><div class="q">${photo(t)}<div><button type="button" class="open" data-act="open" data-v="${esc(t.id)}">${esc(titleOf(t))}</button><p class="soft small">${esc(byLine(t))}</p></div></div>`;
  const again = (t: Task): string => (t.answer ? `<p class="small mt8">${h('note.again', { answer: saidText(t.answer) })}</p>` : '');
  page(
    top(navLinks(known(), 'note'), hero(h('note.title'), h('note.intro'))),
    `<form class="cap" data-form="note"><label class="f">${h('note.label')}<textarea id="note" name="title" rows="2" maxlength="200" enterkeyhint="done" placeholder="${h('note.ph')}">${esc(draft)}</textarea></label>
${picture ? `<div class="pre-photo"><img class="thumb" src="${picture.url}" alt="${h('note.photoAlt')}"><button type="button" class="lk" data-act="drop-photo">${h('photo.remove')}</button></div>` : ''}
<div class="row nowrap"><label class="ic">${icon('photo')}<span class="sr">${h('photo.add')}</span><input class="sr" type="file" accept="image/*" id="photo"></label><button class="btn">${h('note.save')}</button></div></form>
<section><h2>${h('note.inbox')}</h2>${
      inbox.length
        ? `<ul>${inbox
            .map(
              t =>
                `${req(t)}${again(t)}<button type="button" class="btn ghost mt8" data-act="when" data-v="${esc(t.id)}" aria-label="${h('note.whenFor', { task: titleOf(t) })}">${h('note.when')}</button>${t.by === d.me ? `<p class="soft small mt8">${esc(mine ? tx('note.willAskYou') : tx('note.willAsk', { name: nameOf(d.house.responder!) }))}</p>` : ''}</li>`,
            )
            .join('')}</ul>`
        : `<p class="soft">${h('note.inboxNone')}</p>`
    }</section>
${answered.length ? `<section><h2>${h('note.answered')}</h2><ul>${answered.map(t => `${req(t)}${t.doneOn ? `<div class="ans"><b>${h('note.doneOn', { when: when(t.doneOn) })}</b></div>` : answerBox(t)}</li>`).join('')}</ul></section>` : ''}`,
  );
}
forms.note = async f => {
  const title = String(f.get('title') ?? '').trim(),
    sent = picture;
  if (!title && !sent) {
    toast(tx('note.empty'));
    $('#note').focus();
    return;
  }
  const { id } = await api<Created>('POST', inHouse('/tasks'), { title, withPhoto: !!sent });
  draft = '';
  dropPicture();
  let failed = '';
  // The words are safe already: a photo that fails takes nothing with it, unless it was all there was.
  if (sent)
    await sendPhoto(id, sent.file).catch(async (e: Error) => {
      failed = e.message;
      if (!title) await api('DELETE', inHouse(`/tasks/${encodeURIComponent(id)}`));
    });
  await reload();
  toast(failed || tx('note.saved'), failed ? 6000 : 4000, !!failed);
};
function dropPicture(): void {
  if (picture) URL.revokeObjectURL(picture.url);
  picture = null;
}
acts['drop-photo'] = () => {
  dropPicture();
  void redraw();
};
document.addEventListener('input', e => {
  const t = e.target as HTMLTextAreaElement;
  if (t.id === 'note') draft = t.value;
});
document.addEventListener('change', e => {
  const i = e.target as HTMLInputElement;
  if (i.id !== 'photo' || !i.files?.[0]) return;
  dropPicture();
  picture = { file: i.files[0], url: URL.createObjectURL(i.files[0]) };
  void redraw();
});
document.addEventListener('keydown', e => {
  const t = e.target as HTMLTextAreaElement;
  if (t.id === 'note' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    t.form?.requestSubmit();
  }
});
