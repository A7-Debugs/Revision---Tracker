import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, ExternalLink, Flag, PartyPopper, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toaster';
import { examSlice, useData, type AppData } from '@/lib/useData';
import { rateCard, toggleWeak } from '@/lib/actions';
import { queueFor, pct } from '@/lib/analytics';
import { cardRetention, formatInterval, isReviewed, previewIntervals, RATING_HINT, RATING_LABEL } from '@/lib/srs';
import type { Rating } from '@/lib/types';
import { examOf, hubUrl, SECTION_BY_ID, SUBTOPIC_BY_ID, type ExamId } from '@/data/syllabus';
import { cn } from '@/lib/cn';

export default function ReviewSession() {
  const d = useData();
  if (!d) return null;
  return <Session d={d} />;
}

const RATING_STYLE: Record<Rating, string> = {
  1: 'bg-danger/15 border-danger/40 text-danger',
  2: 'bg-warn/15 border-warn/40 text-warn',
  3: 'bg-accent-bg border-accent/50 text-accent',
  4: 'bg-info/15 border-info/40 text-info',
};

/**
 * Which cards to review, from the URL:
 *   (none)          due queue of the focused exam      ?exam=tx   due queue of another exam
 *   ?section=<id>   every learned subtopic in a section ?chapter=<n>  every learned subtopic in a chapter (weak first)
 *   ?weak=1         every weak, learned subtopic of the focused exam
 */
function pickCards(d: AppData, params: URLSearchParams): string[] {
  const examId = (params.get('exam') as ExamId | null) ?? d.exam.id;
  const sl = examSlice(d, examId);
  const learnedCards = (ids: string[]) => ids.filter((id) => sl.cardMap.has(id));
  const weakFirst = (ids: string[]) => [...ids].sort((a, b) => Number(!!sl.stateMap.get(b)?.weak) - Number(!!sl.stateMap.get(a)?.weak));
  const section = params.get('section');
  if (section) return learnedCards(SECTION_BY_ID.get(section)?.subtopics.map((t) => t.id) ?? []);
  const chapter = params.get('chapter');
  if (chapter) return weakFirst(learnedCards(examOf(examId).chapterByNumber.get(Number(chapter))?.sections.flatMap((s) => s.subtopics.map((t) => t.id)) ?? []));
  if (params.get('weak')) return learnedCards(examOf(examId).subtopics.filter((t) => sl.stateMap.get(t.id)?.weak).map((t) => t.id));
  return queueFor(sl.cardMap, sl.stateMap, d.today).map((q) => q.cardId);
}

function Session({ d }: { d: AppData }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  // Snapshot once so ratings don't reshuffle the list mid-session.
  const [ids] = useState<string[]>(() => pickCards(d, params));
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState<Record<Rating, number>>({ 1: 0, 2: 0, 3: 0, 4: 0 });

  if (idx >= ids.length) {
    const total = tally[1] + tally[2] + tally[3] + tally[4];
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-6 text-center bg-base-950 animate-fade-in">
        <PartyPopper size={40} className="text-accent mb-4" />
        <h1 className="text-2xl font-bold text-base-50">{total ? 'Reviews complete' : 'Nothing to review'}</h1>
        {total > 0 && (
          <p className="text-sm text-base-400 mt-2">
            {total} subtopic{total > 1 ? 's' : ''} · {tally[3] + tally[4]} recalled well · {tally[1]} back tomorrow
          </p>
        )}
        <Button size="lg" className="mt-8 w-full max-w-xs" onClick={() => navigate('/', { replace: true })}>
          Back to Today
        </Button>
      </div>
    );
  }

  const t = SUBTOPIC_BY_ID.get(ids[idx])!;
  const sec = SECTION_BY_ID.get(t.sectionId)!;
  const exam = examOf(t.exam);
  const ch = exam.chapterByNumber.get(t.chapter)!;
  const card = d.allCards.find((c) => c.id === t.id) ?? null;
  const reviewed = card && isReviewed(card);
  const weak = !!d.allStates.find((x) => x.id === t.id)?.weak;
  const ctx = { today: d.today, examDate: d.settings.exams[t.exam].examDate, desiredRetention: d.settings.desiredRetention };
  const preview = previewIntervals(card, ctx);
  const quiz = ch.resources.find((r) => r.label.startsWith('Summary'));
  const practice = exam.reviewMode === 'practice';

  const rate = async (g: Rating) => {
    if (busy) return;
    setBusy(true);
    try {
      await rateCard(t.id, g, d.settings);
      setTally((x) => ({ ...x, [g]: x[g] + 1 }));
      if (g === 1) toast(`${t.code} back tomorrow. Re-read it now while it's fresh.`, 'info');
      setIdx((i) => i + 1);
      setRevealed(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-base-950">
      <header className="sticky top-0 z-20 bg-base-950/90 backdrop-blur-lg border-b border-base-800 safe-top">
        <div className="mx-auto max-w-lg flex items-center gap-3 h-14 px-3">
          <button onClick={() => navigate(-1)} className="h-9 w-9 flex items-center justify-center rounded-lg text-base-300 hover:bg-base-800" aria-label="Close">
            <X size={20} />
          </button>
          <div className="flex-1 h-1.5 rounded-full bg-base-800 overflow-hidden">
            <div className="h-full bg-accent transition-all" style={{ width: `${(idx / ids.length) * 100}%` }} />
          </div>
          <span className="text-xs text-base-400 tabular-nums w-12 text-right">
            {idx + 1}/{ids.length}
          </span>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-lg px-4 py-5 space-y-4 animate-fade-in" key={t.id}>
        <div>
          <p className="text-xs text-base-400">
            {exam.code} · Ch {ch.number} · {sec.code} {sec.title}
          </p>
          <h1 className="text-2xl font-bold text-base-50 mt-1">
            <span className="text-base-500 mr-2 tabular-nums">{t.code}</span>
            {t.title}
          </h1>
          <div className="flex gap-1.5 mt-2">
            {reviewed ? <Badge variant="neutral">Recall now ~{pct(cardRetention(card, d.today))}</Badge> : <Badge variant="info">First review</Badge>}
            {weak && <Badge variant="warn">Weak</Badge>}
            {card && card.lapses > 0 && <Badge variant="danger">{card.lapses} lapses</Badge>}
          </div>
        </div>

        <div className="rounded-2xl bg-base-900 border border-base-800 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-base-500 mb-2">{revealed ? 'Check it' : practice ? 'Work it from memory' : 'Recall it'}</p>
          {!revealed ? (
            <p className="text-sm text-base-300 leading-relaxed">
              {practice
                ? 'Without notes, write the pro-forma or rule for this subtopic and work a quick example (or a Study Hub quiz question). Marks in this exam come from doing the computation.'
                : "Write it down or say it out loud: the definition, the ISA or rule, who's responsible, typical procedures, an example. About 1–2 minutes, then check."}
            </p>
          ) : (
            <div className="space-y-2">
              <a href={hubUrl(exam, t.slug)} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-100">
                Open {t.code} on the Study Hub <ExternalLink size={14} />
              </a>
              <button
                onClick={() => toggleWeak(t.id)}
                className={cn('w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm', weak ? 'bg-warn/15 border-warn/40 text-warn' : 'bg-base-850 border-base-700 text-base-300')}
              >
                {weak ? 'Flagged as weak (tap to clear)' : 'Flag as weak'} <Flag size={14} />
              </button>
            </div>
          )}
        </div>

        {(revealed || practice) && quiz && (
          <a href={quiz.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl bg-base-850 border border-base-700 px-3 py-2.5 text-sm text-base-200">
            Chapter {ch.number} flashcards & quiz <ExternalLink size={14} />
          </a>
        )}
      </main>

      <footer className="sticky bottom-0 bg-base-950/95 backdrop-blur border-t border-base-800 safe-bottom">
        <div className="mx-auto max-w-lg px-4 py-3">
          {!revealed ? (
            <Button size="lg" className="w-full" onClick={() => setRevealed(true)}>
              <Eye size={18} /> {practice ? "I've worked it — check" : "I've recalled it — check"}
            </Button>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-2">
                {([1, 2, 3, 4] as Rating[]).map((g) => (
                  <button
                    key={g}
                    disabled={busy}
                    onClick={() => rate(g)}
                    className={cn('rounded-xl border py-2 px-1 text-center active:scale-95 transition-transform disabled:opacity-50', RATING_STYLE[g])}
                  >
                    <span className="block text-sm font-bold">{RATING_LABEL[g]}</span>
                    <span className="block text-[11px] opacity-80 tabular-nums">{formatInterval(preview[g])}</span>
                    <span className="block text-[9.5px] leading-tight opacity-75 mt-0.5">{RATING_HINT[g]}</span>
                  </button>
                ))}
              </div>
              <p className="text-[10.5px] text-base-500 text-center mt-2">Had to look, or missed a key point? That's Again. Being honest here is what makes the schedule work.</p>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
