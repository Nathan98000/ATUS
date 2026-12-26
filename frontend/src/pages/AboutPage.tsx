import { useEffect, type ReactNode } from 'react'

import { useMeta } from '../api/queries'
import { SITE_NAME } from '../domain/siteName'
import { DiaryFigure } from '../features/about/DiaryFigure'
import { TenPeopleFigure } from '../features/about/TenPeopleFigure'
import { WeekFigure } from '../features/about/WeekFigure'
import { Year2020Figure } from '../features/about/Year2020Figure'
import { LineIcon } from '../features/activities/ActivityIcon'

/** The page's parts, in the order a reader asks; the links at its top. */
const PARTS = [
  { id: 'survey', title: 'What the survey measures', short: 'The survey' },
  { id: 'weights', title: 'Why diaries are weighted', short: 'Weights' },
  { id: 'year-2020', title: 'Why 2020 is different', short: '2020' },
  { id: 'statistics', title: 'What each statistic counts', short: 'Statistics' },
  { id: 'data', title: 'Data and versions', short: 'Data' },
] as const

type PartId = (typeof PARTS)[number]['id']

/**
 * One part: a heading a link can land on, a few words, and what goes with
 * them, beside or under them as the part's place on the page has it.
 */
function Part({ id, aside, children }: { id: PartId; aside: ReactNode; children: ReactNode }) {
  return (
    <section className={`about-part about-part--${id}`} aria-labelledby={id}>
      <div className="about-part__text">
        <h2 id={id} tabIndex={-1}>
          {PARTS.find((part) => part.id === id)?.title}
        </h2>
        {children}
      </div>
      {aside}
    </section>
  )
}

/** One thing the numbers rest on: its name over its value. */
function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/** How one person's day becomes a number, in the order it happens. */
const STEPS: readonly { title: string; text: string; drawing: ReactNode }[] = [
  {
    title: 'One person is picked',
    text: 'At random, from a household that recently finished the monthly Current Population Survey.',
    drawing: (
      <>
        <path d="M3.5 11.2L12 4l8.5 7.2M5.8 9.5V20h12.4V9.5" />
        <circle cx="12" cy="12.4" r="1.9" />
        <path d="M8.7 20v-.6a3.3 3.3 0 0 1 6.6 0v.6" />
      </>
    ),
  },
  {
    title: 'They describe yesterday',
    text: 'By phone: what they did from 4\u00a0a.m. to 4\u00a0a.m., for how long, and usually where and with whom.',
    drawing: (
      <path d="M6.6 3.5h2.7l1.5 4.2-2 1.5a12 12 0 0 0 6 6l1.5-2 4.2 1.5v2.7a2.1 2.1 0 0 1-2.3 2.1A16.6 16.6 0 0 1 4.5 5.8a2.1 2.1 0 0 1 2.1-2.3z" />
    ),
  },
  {
    title: 'Each activity gets a code',
    text: 'From a list of more than 400, in categories such as housework or sports.',
    drawing: <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />,
  },
  {
    title: 'Each diary gets a weight',
    text: 'So that together they stand for the whole population and every day of the week.',
    drawing: (
      <path d="M12 4v16M7.5 20h9M5 7h14M5 7l-2.6 6.4a2.8 2.8 0 0 0 5.2 0zM19 7l-2.6 6.4a2.8 2.8 0 0 0 5.2 0z" />
    ),
  },
]

/**
 * About the site and its method, in the order a reader asks (review round 6):
 * what the survey measures, why its diaries are weighted, why 2020 is
 * different, what each statistic counts, then the data release and further
 * reading. A figure stands with the words wherever one says it faster, and
 * each row fills the page's width (the owner's requests: the page was a wall of
 * text, then half empty beside its figures). The owner had the parts on
 * confidence intervals, on reading a chart and on privacy removed; what is
 * logged is in docs/security.md (C17).
 */
export function AboutPage() {
  const meta = useMeta()
  const years = meta.data?.data.years ?? []

  useEffect(() => {
    document.title = `About & methodology · ${SITE_NAME}`
    return () => {
      document.title = SITE_NAME
    }
  }, [])

  return (
    <div className="about-page">
      <header className="about-intro">
        <div className="about-intro__text">
          <h1 tabIndex={-1}>About {SITE_NAME}</h1>
          <p className="about-intro__lead">
            This site makes charts from the{' '}
            <a href="https://www.bls.gov/tus/" rel="noreferrer">
              American Time Use Survey (ATUS)
            </a>
            , which the U.S. Census Bureau conducts for the U.S. Bureau of Labor Statistics
            (BLS).
          </p>
          <p>
            It is independent, open source, not an official BLS product and not endorsed by BLS.
          </p>
          <nav aria-label="On this page">
            <ul className="about-contents">
              {PARTS.map(({ id, short }) => (
                <li key={id}>
                  {/* The browser's own jump: it also works a second time. */}
                  <a href={`#${id}`}>{short}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <DiaryFigure />
      </header>

      <Part
        id="survey"
        aside={
          <ol className="about-steps card">
            {STEPS.map(({ title, text, drawing }) => (
              <li key={title}>
                <LineIcon className="about-steps__icon">{drawing}</LineIcon>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        }
      >
        <p>
          How people divide their time. ATUS is the first continuous federal survey of time use,
          with diaries from every year since 2003.
        </p>
        <p>
          It covers people age 15 and over who live in households, not active-duty military
          personnel or people in institutions such as nursing homes and prisons.
        </p>
      </Part>

      <div className="about-pair">
        <Part id="weights" aside={<WeekFigure />}>
          <p>
            Weekend days are sampled more than weekdays. So are some groups, such as households
            with children, and some people are likelier to answer than others.
          </p>
          <p>
            The official BLS weights correct for this, so that each group and each day counts
            for its real share. Every estimate on this site uses them.
          </p>
        </Part>

        <Part id="year-2020" aside={<Year2020Figure />}>
          <p>
            The COVID-19 pandemic stopped the interviews for almost two months, so there are no
            diaries for March 18 to May 9. BLS made separate weights that stand for the rest of
            the year. The site uses them for 2020, and for 2019 when the two are combined.
          </p>
          <p>
            A result for 2020 always says that it is not a full year. It may not compare exactly
            with other years.
          </p>
        </Part>
      </div>

      <Part
        id="statistics"
        aside={
          <div className="about-notes">
            <h3>Also worth knowing</h3>
            <ul>
              <li>
                <b>One thing at a time.</b> Music playing while someone cooks counts only as
                cooking.
              </li>
              <li>
                <b>Average time per day</b> covers everyone chosen and every day of the week, so
                for work it counts days off and people without jobs.
              </li>
              <li>
                <b>Children at home</b> means anyone under 18 in the household. People age 15 to
                17 count themselves.
              </li>
              <li>
                <b>Education</b> was asked 2 to 5 months earlier. People with none on record are
                in no education group.
              </li>
            </ul>
          </div>
        }
      >
        <p>The same diaries, counted three ways.</p>
        <TenPeopleFigure />
      </Part>

      <Part
        id="data"
        aside={
          <div className="about-data card">
            {meta.data ? (
              <dl>
                <Fact name="BLS multi-year release">{meta.data.data.release}</Fact>
                <Fact name="Years">
                  {years[0]}–{years[years.length - 1]}
                </Fact>
                <Fact name="Diaries">{meta.data.data.respondents.toLocaleString('en-US')}</Fact>
                <Fact name="Analytics version">{meta.data.analytics_version}</Fact>
                <Fact name="API">{meta.data.api_version}</Fact>
              </dl>
            ) : (
              <p>Version information appears here when the analysis service is reachable.</p>
            )}
            <ul>
              <li>
                <a href="https://www.bls.gov/tus/atususersguide.pdf" rel="noreferrer">
                  ATUS User's Guide
                </a>
                <span>The survey’s own account of its method.</span>
              </li>
              <li>
                <a href="https://github.com/Nathan98000/ATUS" rel="noreferrer">
                  Project repository
                </a>
                <span>This site’s code, and notes on its choices.</span>
              </li>
            </ul>
          </div>
        }
      >
        <p>The same question always gets the same numbers from the same release and version.</p>
      </Part>
    </div>
  )
}
