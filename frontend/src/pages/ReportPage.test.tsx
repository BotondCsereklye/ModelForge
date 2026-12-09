import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { api } from '../lib/api'
import type { ReportExport, RunResult } from '../lib/types'
import { renderWithProviders } from '../test/render'
import { ReportPage } from './OtherPages'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return { ...actual, api: { ...actual.api, getReport: vi.fn() } }
})
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useParams: () => ({ id: 'run-1' }) }
})

function fixture(results: RunResult[] = []): ReportExport {
  return {
    run: {
      id: 'run-1',
      name: 'Fixture report',
      status: 'Completed',
      cancellationRequested: false,
      suite: {
        id: 'suite-1',
        name: 'Fixture suite',
        description: '',
        category: 'general',
        tags: [],
        visibility: 'Private',
        caseCount: results.length,
        creator: {
          id: 'user-1',
          email: 'fixture@example.test',
          displayName: 'Fixture author',
          role: 'User',
          isDemo: false,
          settings: {
            theme: 'dark', preferredRankingProfile: 'Balanced', enableLocalProviders: true,
            defaultTemperature: 0.4, defaultMaxTokens: 768,
          },
        },
        createdAt: '',
        updatedAt: '',
      },
      jobCounts: {
        total: results.length, completed: results.length, successful: results.length,
        failed: 0, queued: 0, running: 0, retrying: 0, cancelled: 0,
      },
      temperature: 0.4,
      topP: 1,
      maxTokens: 768,
      repetitions: 1,
      requestTimeoutSeconds: 45,
      useStreaming: false,
      parallelism: 1,
      stopSequences: [],
      rankingProfile: 'Balanced',
      createdAt: '',
      lastActivityAt: '',
      estimatedCost: 0,
      estimatedDurationSeconds: 0,
      models: [],
      results,
    },
    comparison: { runId: 'run-1', profile: 'Balanced', weights: { quality: 40, speed: 30, stability: 30 }, rankings: [], caseComparisons: [] },
    categoryScores: [],
  }
}

it('renders each export option as one native link without a nested button', async () => {
  vi.mocked(api.getReport).mockResolvedValue(fixture())
  renderWithProviders(<ReportPage />)

  const json = await screen.findByRole('link', { name: /export json/i })
  expect(json).toHaveAttribute('href', api.getReportJsonUrl('run-1'))
  expect(json).toHaveAttribute('target', '_blank')
  expect(json.querySelector('button')).toBeNull()
  expect(screen.getByRole('link', { name: /export csv/i })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /export markdown/i })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /printable report/i })).toBeInTheDocument()
})

it('explains an empty response section and keeps report exports available', async () => {
  vi.mocked(api.getReport).mockResolvedValue(fixture())
  renderWithProviders(<ReportPage />)

  expect(await screen.findByRole('heading', { name: 'No stored responses' })).toBeInTheDocument()
  expect(screen.getByText('This run has no response data available to review.')).toBeInTheDocument()
  const exportLink = screen.getByRole('link', { name: /export csv/i })
  expect(exportLink).toBeEnabled()
  expect(exportLink).toHaveAttribute('href', api.getReportCsvUrl('run-1'))
  expect(screen.queryByText('Outcome')).not.toBeInTheDocument()
})

it('allows reviewing responses beyond the first page', async () => {
  const results = Array.from({ length: 13 }, (_, index): RunResult => ({
    resultId: `result-${index}`,
    jobId: `job-${index}`,
    caseId: `case-${index}`,
    caseName: `Case ${index}`,
    category: 'general',
    modelId: 'model-1',
    modelDisplayName: 'Local fixture',
    responseText: `Response ${index}`,
    responseFormat: 'text',
    isSuccess: true,
    httpStatusCode: 200,
    durationMs: 140,
    timeToFirstTokenMs: 50,
    inputTokens: 10,
    outputTokens: 10,
    totalTokens: 20,
    tokensPerSecond: 71,
    tokensEstimated: false,
    qualityScore: 80,
    speedScore: 80,
    stabilityScore: 80,
    overallScore: 80,
    evaluationDetails: [],
  }))
  vi.mocked(api.getReport).mockResolvedValue(fixture(results))
  renderWithProviders(<ReportPage />)

  const more = await screen.findByRole('button', { name: /show more responses/i })
  expect(screen.queryByText('Response 12')).not.toBeInTheDocument()
  await userEvent.setup().click(more)
  expect(screen.getByText('Response 12')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /show more responses/i })).not.toBeInTheDocument()
})

it('provides separate empty states for ranking and category data', async () => {
  vi.mocked(api.getReport).mockResolvedValue(fixture())
  renderWithProviders(<ReportPage />)

  expect(await screen.findByRole('heading', { name: 'No ranked models' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'No category scores' })).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: /export json/i })).toBeInTheDocument()
})
