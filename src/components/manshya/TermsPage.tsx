'use client';
import { BOTH_REGULATORS, phonesText } from '@/lib/market'
import { termsMeta, termsSections, termsSummary } from '@/lib/terms';

export default function TermsPage({ onBack }: { onBack: () => void }) {
  return (
    <>
      <section className="bg-[var(--hero)]">
        <div className="section !py-14">
          <button className="mb-7 min-h-11 text-sm text-[var(--muted)]" onClick={onBack}>Home / Terms and Conditions</button>
          <p className="eyebrow">MANSHYA LEGAL</p>
          <h1 className="mt-3 max-w-[760px] text-[36px] leading-tight font-semibold tracking-[-1px] md:text-[52px]">Terms and Conditions</h1>
          <p className="mt-5 max-w-[720px] text-lg leading-8 text-[var(--muted)]">The rules that apply when you use Manshya, written to follow the laws of Zambia, with a draft section for customers in South Africa. Version {termsMeta.version}, last updated {termsMeta.updated}.</p>
        </div>
      </section>
      <section className="section">
        <div className="grid gap-10 lg:grid-cols-[280px_1fr]">
          <nav aria-label="Contents" className="hidden lg:block">
            <ol className="sticky top-28 space-y-2 text-sm">
              {termsSections.map((s, i) => <li key={s.title}><a className="footer-link block py-1" href={`#clause-${i + 1}`}>{i + 1}. {s.title}</a></li>)}
            </ol>
          </nav>
          <div className="max-w-[820px]">
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--soft)] p-6">
              <h2 className="text-lg font-semibold">The short version</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7">{termsSummary.map(x => <li key={x}>{x}</li>)}</ul>
              <p className="mt-3 text-sm text-[var(--muted)]">This summary helps you read the Terms. The full Terms below are the binding text.</p>
            </div>
            {termsSections.map((s, i) => (
              <section key={s.title} id={`clause-${i + 1}`} className="scroll-mt-28 pt-10">
                <h2 className="text-2xl font-semibold">{i + 1}. {s.title}</h2>
                <ol className="mt-4 space-y-3">
                  {s.clauses.map((c, j) => <li key={j} className="flex gap-3 text-[15px] leading-7"><span className="w-10 shrink-0 text-[var(--muted)]">{i + 1}.{j + 1}</span><span>{c.replace(' [DRAFTING CHOICE]', '')}</span></li>)}
                </ol>
              </section>
            ))}
            <p className="mt-12 border-t border-[var(--line)] pt-6 text-sm text-[var(--muted)]">Manshya is a division of VINK Group Pty Ltd (registration number 2018/079316/07). {BOTH_REGULATORS} Questions about these Terms: call {phonesText()}.</p>
          </div>
        </div>
      </section>
    </>
  );
}
