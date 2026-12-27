import { AppError } from '../common/errors';
import type { QuestionOption } from '../db/schema/practice';

interface QuestionLike {
  stem: string;
  statements: string[] | null;
  options: QuestionOption[];
  correctOption: string;
  explanation: string;
}

/** The front and back of a card made from a practice question. The answer only goes on the back, which the student asked for. */
export function questionCardText(q: QuestionLike): { front: string; back: string } {
  const statements = q.statements?.length ? `\n\n${q.statements.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '';
  const options = q.options.map((o) => `${o.key}. ${o.text}`).join('\n');
  const correct = q.options.find((o) => o.key === q.correctOption);
  if (!correct) throw new AppError(422, 'invalid_source', 'This question has no correct option');
  const explanation = q.explanation.trim() ? `\n\n${q.explanation.trim()}` : '';
  return { front: `${q.stem}${statements}\n\n${options}`, back: `${correct.key}. ${correct.text}${explanation}` };
}
