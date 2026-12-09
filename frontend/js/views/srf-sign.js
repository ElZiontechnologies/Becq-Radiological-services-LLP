/*
 * What the client sees when they open the link: the SRF to read, then their name, designation and one image of the
 * signature and seal. Submitting shows the signed form with the image placed in its box. For now this is a preview for
 * BECQ: nothing is saved or sent.
 */
import { $, busy, esc, field, get, input, pageHead, post, toast } from '../core.js';
import { uploadCard, wireUploadCards } from '../upload-card.js';

const MAX = 2 * 1024 * 1024;

export async function signPreviewPage(box, id) {
  const srf = await get(`/api/srf/${Number(id)}`);
  box.innerHTML = pageHead(`Client view · ${esc(srf.srfNo)}`, '', 'This is how the client sees the link. Nothing is saved or sent.') +
    `<div class="srf-sign">
      <section class="srf-card srf-sign-doc"><h3>Service Request Form</h3>
        <iframe data-doc title="Service Request Form" src="/api/srf/${Number(id)}/pdf#toolbar=0"></iframe></section>
      <form class="srf-card srf-sign-form" novalidate>
        <h3>Sign and send back</h3>
        ${field('name', 'Your name', input('name', '', 'maxlength="120" autocomplete="name"'), { required: true })}
        ${field('designation', 'Designation', input('designation', '', 'maxlength="120"'), { required: true })}
        <div class="f" data-field="image"><label for="f-image">Signature and seal <i>*</i></label>
          ${uploadCard({ id: 'f-image', name: 'image', accept: 'image/png,image/jpeg', title: 'Signature and seal', hint: 'PNG or JPG, up to 2 MB' })}
          <div class="err" role="alert"></div></div>
        <label class="check"><input type="checkbox" data-confirm> I confirm the details above are correct</label>
        <button class="btn pri" disabled>Submit signed form</button>
      </form></div>`;

  const form = $('form', box);
  const file = $('#f-image', form);
  const submit = $('.btn.pri', form);
  const confirm = $('[data-confirm]', form);
  let image = '';
  const ready = () => { submit.disabled = !(image && confirm.checked); };
  confirm.addEventListener('change', ready);
  file.addEventListener('change', () => {
    const chosen = file.files[0];
    $('[data-field="image"] .err', form).textContent = '';
    if (!chosen) { image = ''; ready(); return; }
    if (!/^image\/(png|jpeg)$/.test(chosen.type) || chosen.size > MAX) {
      image = '';
      $('[data-field="image"] .err', form).textContent = 'Use a PNG or JPG image of up to 2 MB';
      ready();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      image = reader.result;
      ready();
    };
    reader.readAsDataURL(chosen);
  });

  wireUploadCards(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(submit, async () => {
      const r = await post(`/api/srf/${Number(id)}/signing-preview`, { name: form.elements.name.value, designation: form.elements.designation.value, image });
      const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
      $('[data-doc]', box).src = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) + '#toolbar=0';
      $('h3', $('.srf-sign-doc', box)).textContent = 'Signed Service Request Form';
      toast('Signed form ready. This is a preview; nothing was sent');
    }, form);
  });
}
