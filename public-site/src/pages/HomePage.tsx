import { Link } from 'react-router-dom';
import { ArrowRight, Check, X } from 'lucide-react';

const STEPS = [
  {
    title: 'You apply',
    body: 'Tell us who you are, what you want to learn, which data you need and what the community would receive.',
  },
  {
    title: 'The safety committee checks it',
    body: 'Officials from the State Primary Health Care Board check the law, ethics approval and data protection. They can stop a request only on those grounds, in writing.',
  },
  {
    title: 'The community council decides',
    body: 'Nine people from the two communities read a plain-language summary and vote. They can approve, decline, or set conditions.',
  },
  {
    title: 'Access is limited and logged',
    body: 'Only people whose own choices allow your purpose are included. Access is time-limited, and every use is recorded.',
  },
  {
    title: 'Benefits come back',
    body: 'Access fees go to improving the two health centres. Findings are reported back at community town hall meetings.',
  },
];

const COUNCIL = [
  { seats: 2, who: 'Young people', why: 'one from each community' },
  { seats: 2, who: 'People with lived experience', why: 'of mental health conditions, or family caregivers' },
  { seats: 2, who: 'Community members', why: 'who support the clinics, such as ward development committees' },
  { seats: 2, who: 'Facility heads', why: 'who live in the communities and lead town hall meetings' },
  { seats: 1, who: 'Host organisation', why: 'representing the pilot’s host' },
];

export function HomePage() {
  return (
    <>
      <section className="hero weave">
        <div className="hero-inner">
          <h1>Mental health data that answers to the community it came from.</h1>
          <p className="hero-lead">
            In two primary health centres in Kaduna State, every record is born governed. People choose how their answers
            are used. A council of their neighbours decides every request. And everyone can see what comes back.
          </p>
          <div className="hero-actions">
            <Link to="/request" className="button primary">
              Request access to data
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link to="/track" className="button ghost">
              Track a request
            </Link>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-inner">
          <h2>How a request is decided</h2>
          <p className="section-lead">
            Every request, including the health centres’ own, follows the same path. Nothing is shared just because it
            was asked for.
          </p>
          <ol className="steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section alt">
        <div className="section-inner two-col">
          <div>
            <h2>Who decides</h2>
            <p className="section-lead">
              Six of the nine seats belong to the community, and nothing is approved without their support. Officials check safety, but they don’t vote.
            </p>
          </div>
          <ul className="council">
            {COUNCIL.map((seat) => (
              <li key={seat.who}>
                <span className="seat-count" aria-hidden="true">
                  {Array.from({ length: seat.seats }, (_, i) => (
                    <span key={i} className="seat" />
                  ))}
                </span>
                <span>
                  <strong>
                    {seat.who} ({seat.seats})
                  </strong>
                  <span>{seat.why}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section">
        <div className="section-inner">
          <h2>What you can and can’t receive</h2>
          <div className="can-cant">
            <div className="can">
              <h3>You can ask for</h3>
              <ul>
                <li>
                  <Check size={18} aria-hidden="true" />
                  Counts and percentages, with any number below 5 hidden
                </li>
                <li>
                  <Check size={18} aria-hidden="true" />
                  Approved statistics the system runs itself, such as averages, comparisons and regressions
                </li>
                <li>
                  <Check size={18} aria-hidden="true" />
                  Synthetic data for building and testing tools, with no real people in it
                </li>
                <li>
                  <Check size={18} aria-hidden="true" />
                  Data only from people who said yes to your kind of use
                </li>
              </ul>
            </div>
            <div className="cant">
              <h3>You will never receive</h3>
              <ul>
                <li>
                  <X size={18} aria-hidden="true" />
                  Names, phone numbers, addresses or ID numbers
                </li>
                <li>
                  <X size={18} aria-hidden="true" />
                  Anything about people who said no
                </li>
                <li>
                  <X size={18} aria-hidden="true" />
                  Data taken outside Nigeria without the council’s approval
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="section closing">
        <div className="section-inner closing-inner">
          <h2>Ready to ask?</h2>
          <p>
            The form takes about 15 minutes. Have your ethics approval details to hand if your work is research or AI.
          </p>
          <Link to="/request" className="button primary">
            Start a request
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );
}