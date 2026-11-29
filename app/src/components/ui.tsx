import { DOC_LABELS, MASTERY_STREAK, ORIGIN_LABELS } from '../config';
import type { BankQuestion } from '../lib/bank-types';
import { identityOrder, type OptionOrder } from '../lib/shuffle';
import { assetUrl } from '../lib/storage';

const LETTERS = ['A', 'B', 'C'];

interface CardProps {
  q: BankQuestion;
  /** Display position -> original option index. Selection and grading always use the original index. */
  order?: OptionOrder;
  selected: number | null;
  reveal: boolean;
  onSelect?: (i: number) => void;
}

export function QuestionCard({ q, order = identityOrder(q.options.length), selected, reveal, onSelect }: CardProps) {
  return (
    <section class="card question" data-qid={q.id}>
      <p class="question-text">{q.question}</p>
      {q.image && <img class="question-image" src={assetUrl(q.image)} alt="Imagen de la pregunta" />}
      <div class="options" role="radiogroup">
        {order.map((i, pos) => {
          const text = q.options[i] ?? '';
          const img = q.optionImages?.[i] ?? null;
          let state = '';
          if (reveal) state = i === q.answerIndex ? 'correct' : i === selected ? 'wrong' : 'dim';
          else if (i === selected) state = 'selected';
          return (
            <button
              type="button"
              key={i}
              role="radio"
              aria-checked={i === selected}
              aria-label={text || `Opción ${LETTERS[pos]}`}
              class={`option ${state}`}
              data-index={i}
              disabled={reveal || !onSelect}
              onClick={() => onSelect?.(i)}
            >
              <span class="letter">{reveal && i === q.answerIndex ? '✓' : reveal && i === selected ? '✗' : LETTERS[pos]}</span>
              <span class="option-body">
                {img && <img class="option-image" src={assetUrl(img)} alt={`Opción ${LETTERS[pos]}`} />}
                {text && <span>{text}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** "B) text", lettered by where option i was displayed. */
export function answerLabel(q: BankQuestion, i: number, order: OptionOrder = identityOrder(q.options.length)): string {
  const pos = order.indexOf(i);
  return `${LETTERS[pos < 0 ? i : pos]}) ${q.options[i] || (q.optionImages?.[i] ? 'imagen' : '')}`;
}

export function Explanation({ q, order, showAnswer = false }: { q: BankQuestion; order?: OptionOrder; showAnswer?: boolean }) {
  const { doc, page, pageEnd, quote } = q.source;
  return (
    <div class="explain">
      {showAnswer && (
        <p class="answer">
          Respuesta correcta: <strong>{answerLabel(q, q.answerIndex, order)}</strong>
          {q.optionImages?.[q.answerIndex] && <img class="answer-image" src={assetUrl(q.optionImages[q.answerIndex]!)} alt="" />}
        </p>
      )}
      <p>{q.explanation}</p>
      <blockquote class="quote">
        <p>«{quote}»</p>
        <footer>
          {DOC_LABELS[doc]}, {pageEnd ? `págs. ${page}-${pageEnd}` : `pág. ${page}`}
        </footer>
      </blockquote>
      <span class={`tag tag-${q.origin}`}>
        {ORIGIN_LABELS[q.origin]}
        {q.officialId ? ` · N.º ${q.officialId}` : ''}
      </span>
    </div>
  );
}

export function MasteryDots({ streak }: { streak: number }) {
  const filled = Math.min(streak, MASTERY_STREAK);
  return (
    <span class="dots" aria-label={`Dominio ${filled} de ${MASTERY_STREAK}`}>
      {Array.from({ length: MASTERY_STREAK }, (_, i) => (
        <span class={i < filled ? 'dot on' : 'dot'} />
      ))}
    </span>
  );
}

export function Ring({ value, label }: { value: number; label: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div class="ring" role="img" aria-label={`${label}: ${pct}%`}>
      <svg viewBox="0 0 100 100">
        <circle class="ring-bg" cx="50" cy="50" r={r} />
        <circle class="ring-fg" cx="50" cy="50" r={r} stroke-dasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <span class="ring-value">{pct}%</span>
    </div>
  );
}

export function Bar({ value }: { value: number }) {
  return (
    <div class="bar">
      <div class="bar-fill" style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
    </div>
  );
}
