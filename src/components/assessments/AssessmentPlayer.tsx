'use client'

import { useState, useEffect, useRef } from 'react'
import { filledOptions } from '@/modules/assessment/schema'

interface Question {
  id:           string
  questionText: string
  optionA:      string
  optionB:      string
  optionC:      string | null
  optionD:      string | null
}

interface Props {
  assignmentId: string
  bankId:       string
  topicName:    string
  onDone:       () => void
}

interface Result {
  score:        number
  outcome:      string
  attemptNo:    number
  maxAttempts:  number
  correctCount: number
  totalCount:   number
}

export function AssessmentPlayer({ assignmentId, bankId, topicName, onDone }: Props) {
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState<string | null>(null)
  const [questions,  setQuestions]  = useState<Question[]>([])
  const [answers,    setAnswers]    = useState<Record<string, string>>({})
  const [current,    setCurrent]    = useState(0)
  const [startedAt,  setStartedAt]  = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [result,     setResult]     = useState<Result | null>(null)
  const [passMark,   setPassMark]   = useState(100)
  const [expiresAt,  setExpiresAt]  = useState<number | null>(null)
  const [now,        setNow]        = useState(() => Date.now())

  // True while a started test has not been submitted. Leaving the page then —
  // closing the tab, reloading, or navigating elsewhere in the app — records
  // the attempt as failed on the server (and unlocks the material).
  const activeRef        = useRef(false)
  const answersRef       = useRef<Record<string, string>>({})
  const pendingAbandon   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoSubmitted    = useRef(false)
  answersRef.current = answers

  function sendAbandon() {
    if (!activeRef.current) return
    activeRef.current = false
    const body = JSON.stringify({ assignmentId })
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/assessments/attempt/abandon', body)
    } else {
      fetch('/api/assessments/attempt/abandon', { method: 'POST', body, keepalive: true }).catch(() => {})
    }
  }

  useEffect(() => {
    // A real unmount (leaving the page inside the app) abandons the test. The
    // short delay lets React's development double-mount cancel it.
    if (pendingAbandon.current) clearTimeout(pendingAbandon.current)
    const onPageHide = () => sendAbandon()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      pendingAbandon.current = setTimeout(sendAbandon, 300)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId])

  useEffect(() => {
    async function start() {
      setLoading(true)
      setError(null)
      const res  = await fetch('/api/assessments/attempt/start', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ bankId, assignmentId }),
      })
      const data = await res.json()

      if (!res.ok) {
        setError(data.message ?? 'Could not start assessment. Please try again.')
        setLoading(false)
        return
      }

      setQuestions(data.questions)
      setPassMark(data.bank.passingPercentage)
      setStartedAt(new Date().toISOString())
      setExpiresAt(data.expiresAt ? new Date(data.expiresAt).getTime() : null)
      activeRef.current = true
      setLoading(false)
    }
    start()
  }, [bankId, assignmentId])

  // Countdown to the server-side time limit
  useEffect(() => {
    if (!expiresAt || result) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [expiresAt, result])
  const secondsLeft = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : null

  // Submit whatever has been answered just before time runs out
  useEffect(() => {
    if (secondsLeft === null || secondsLeft > 5 || autoSubmitted.current || result || submitting) return
    if (!activeRef.current) return
    autoSubmitted.current = true
    handleSubmit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft])

  // Warn before a refresh, tab close or navigation away — leaving now counts
  // as a failed attempt.
  const hasUnsavedAnswers = questions.length > 0 && !result && !error
  useEffect(() => {
    if (!hasUnsavedAnswers) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = '' // required by Chrome/Edge to show the prompt
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedAnswers])

  function selectAnswer(questionId: string, option: string) {
    setAnswers((prev) => ({ ...prev, [questionId]: option }))
  }

  async function handleSubmit() {
    setSubmitting(true)
    const res  = await fetch('/api/assessments/attempt/submit', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ assignmentId, bankId, answers: answersRef.current, startedAt }),
    })
    const data = await res.json()
    setSubmitting(false)
    // Submitted (or the server has already closed it) — nothing to abandon
    activeRef.current = false

    if (!res.ok) {
      setError(data.message ?? 'Submission failed')
      return
    }

    setResult(data)
  }

  const allAnswered = questions.length > 0 &&
    questions.every((q) => answers[q.id] !== undefined)

  // ── Result screen ──────────────────────────────────────────────
  if (result) {
    const passed = result.outcome === 'PASS'
    return (
      <div
        className="bg-white rounded-2xl border p-8 text-center max-w-lg mx-auto"
        style={{ borderColor: '#e5e7eb' }}
      >
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4"
          style={{ background: passed ? '#f0fdf4' : '#fef2f2' }}
        >
          {passed ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="2.5">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          )}
        </div>

        <h2 className="text-xl font-bold text-gray-900 mb-1">
          {passed ? 'Assessment passed' : result.outcome === 'NEEDS_RETRAINING' ? 'Retraining required' : 'Assessment not passed'}
        </h2>
        <p className="text-sm text-gray-500 mb-6">
          {topicName} &nbsp;·&nbsp; Attempt {result.attemptNo} of {result.maxAttempts}
        </p>

        <div className="grid grid-cols-3 gap-4 mb-6">
          <div>
            <div className="text-2xl font-bold text-gray-900">{result.score}%</div>
            <div className="text-xs text-gray-400">Your score</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900">{passMark}%</div>
            <div className="text-xs text-gray-400">Pass mark</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-gray-900">
              {result.correctCount}/{result.totalCount}
            </div>
            <div className="text-xs text-gray-400">Correct</div>
          </div>
        </div>

        {result.outcome === 'NEEDS_RETRAINING' && (
          <div
            className="text-sm px-4 py-3 rounded-lg mb-6 text-left"
            style={{ background: '#fef2f2', color: '#991b1b' }}
          >
            Maximum attempts exceeded — you have used all {result.maxAttempts} attempts. Your Trainer has been notified and will review whether retraining is assigned. Please contact your Trainer.
          </div>
        )}

        {result.outcome === 'FAIL' && (
          <div
            className="text-sm px-4 py-3 rounded-lg mb-6 text-left"
            style={{ background: '#fefce8', color: '#854d0e' }}
          >
            You can try again — {result.maxAttempts - result.attemptNo} attempt(s) remaining.
          </div>
        )}

        <button
          onClick={onDone}
          className="px-6 py-2.5 rounded-lg text-sm font-medium text-white"
          style={{ background: '#2d6a4f' }}
        >
          Back to assessments
        </button>
      </div>
    )
  }

  // ── Loading / error states ───────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-gray-400">
        Preparing your assessment...
      </div>
    )
  }

  if (error) {
    return (
      <div
        className="bg-white rounded-2xl border p-8 text-center max-w-lg mx-auto"
        style={{ borderColor: '#e5e7eb' }}
      >
        <p className="text-sm" style={{ color: '#dc2626' }}>{error}</p>
        <button
          onClick={onDone}
          className="mt-4 px-4 py-2 rounded-lg text-sm border font-medium"
          style={{ borderColor: '#e5e7eb', color: '#374151' }}
        >
          Go back
        </button>
      </div>
    )
  }

  // ── Question player ────────────────────────────────────────────
  const q = questions[current]

  const mm = secondsLeft !== null ? Math.floor(secondsLeft / 60) : 0
  const ss = secondsLeft !== null ? secondsLeft % 60 : 0

  return (
    <div className="max-w-2xl mx-auto">
      <div
        className="flex items-start gap-3 text-xs px-4 py-3 rounded-lg mb-4"
        style={{ background: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }}
      >
        <span className="flex-1">
          Stay on this page until you submit. Leaving or closing it counts as a failed attempt.
          The training material for this topic is locked until the test is submitted.
        </span>
        {secondsLeft !== null && (
          <span className="font-semibold whitespace-nowrap" style={{ color: secondsLeft < 120 ? '#dc2626' : '#92400e' }}>
            Time left {mm}:{String(ss).padStart(2, '0')}
          </span>
        )}
      </div>

      {/* Progress */}
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm font-medium text-gray-700">{topicName}</span>
        <span className="text-xs text-gray-400">
          Question {current + 1} of {questions.length}
        </span>
      </div>
      <div className="w-full rounded-full h-1.5 mb-6" style={{ background: '#e5e7eb' }}>
        <div
          className="h-1.5 rounded-full transition-all"
          style={{
            width: `${((current + 1) / questions.length) * 100}%`,
            background: '#2d6a4f',
          }}
        />
      </div>

      {/* Question card */}
      <div
        className="bg-white rounded-2xl border p-6 mb-4"
        style={{ borderColor: '#e5e7eb' }}
      >
        <h3 className="text-base font-medium text-gray-900 mb-5">
          {q.questionText}
        </h3>

        <div className="flex flex-col gap-2.5">
          {filledOptions(q).map(({ letter, text }) => {
            const selected = answers[q.id] === letter
            return (
              <button
                key={letter}
                onClick={() => selectAnswer(q.id, letter)}
                className="flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition-all"
                style={{
                  borderColor: selected ? '#2d6a4f' : '#e5e7eb',
                  background:  selected ? '#f0fdf4' : '#fff',
                }}
              >
                <div
                  className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0"
                  style={{
                    background: selected ? '#2d6a4f' : '#f3f4f6',
                    color:      selected ? '#fff'    : '#6b7280',
                  }}
                >
                  {letter}
                </div>
                <span className="text-sm text-gray-800">{text}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Navigation — forward only, no going back to change a previous answer */}
      <div className="flex items-center justify-end">
        {current < questions.length - 1 ? (
          <button
            onClick={() => setCurrent((c) => c + 1)}
            disabled={!answers[q.id]}
            className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40"
            style={{ background: '#2d6a4f' }}
          >
            Next
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={!allAnswered || submitting}
            className="px-5 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-40"
            style={{ background: '#2d6a4f' }}
          >
            {submitting ? 'Submitting...' : 'Submit assessment'}
          </button>
        )}
      </div>
    </div>
  )
}