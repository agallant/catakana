import { checkGate, makeGate } from '../core/kid';
import { h, say } from './dom';

/** A sum to solve on the page before a grown-up thing happens. A wrong answer asks a new one. */
export function gateForm(onPass: () => void): HTMLElement {
  let gate = makeGate();
  const question = h('label', { for: 'gate-answer' }, gate.question);
  const input = h('input', { id: 'gate-answer', class: 'type-input', type: 'text', inputmode: 'numeric', autocomplete: 'off' });
  const note = h('p', { class: 'hint', role: 'status' });
  const form = h('form', { class: 'gate' }, question, input, h('button', { class: 'btn primary', type: 'submit' }, 'OK'), note);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (checkGate(gate, input.value)) return onPass();
    gate = makeGate();
    say(question, gate.question);
    input.value = '';
    say(note, 'Not quite. Here is another one.');
    input.focus();
  });
  return form;
}
