import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { ComparePage, RunDetailPage, RunWizardPage } from './RunPages'
import { api } from '../lib/api'
import { renderWithProviders } from '../test/render'

vi.mock('@microsoft/signalr', () => ({
  HubConnectionBuilder: class {
    withUrl() {
      return this
    }
    withAutomaticReconnect() {
      return this
    }
    configureLogging() {
      return this
    }
    build() {
      return {
        on: vi.fn(),
        start: vi.fn().mockResolvedValue(undefined),
        stop: vi.fn().mockResolvedValue(undefined),
        invoke: vi.fn().mockResolvedValue(undefined),
      }
    }
  },
  LogLevel: { Warning: 3 },
}))

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return {
    ...actual,
    api: {
      ...actual.api,
      listSuites: vi.fn(),
      listModels: vi.fn(),
      createRun: vi.fn(),
      getRun: vi.fn(),
      getComparison: vi.fn(),
    },
  }
})

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useParams: () => ({ id: 'run-1' }),
  }
})

describe('Run pages', () => {
  it('walks through the benchmark wizard and shows the request count', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listSuites).mockResolvedValue({
      items: [
        {
          id: 'suite-1',
          name: 'General Intelligence',
          description: 'Suite',
          category: 'General',
          tags: [],
          visibility: 'Private',
          caseCount: 10,
          creator: {
            id: 'u1',
            email: 'demo@modelforge.local',
            displayName: 'Demo',
            role: 'member',
            isDemo: true,
            settings: {
              theme: 'dark',
              preferredRankingProfile: 'Balanced',
              enableLocalProviders: true,
              defaultTemperature: 0.4,
              defaultMaxTokens: 768,
            },
          },
          createdAt: '',
          updatedAt: '',
        },
      ],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    })
    vi.mocked(api.listModels).mockResolvedValue({
      items: [
        {
          id: 'model-1',
          displayName: 'ModelForge Balanced',
          description: '',
          provider: 'Mock',
          modelName: 'ModelForge Balanced',
          baseUrl: 'mock://balanced',
          tags: [],
          contextWindow: 8192,
          supportsStreaming: true,
          supportsJsonMode: true,
          maxOutputTokens: 1024,
          requestTimeoutSeconds: 45,
          isEnabled: true,
          isFavorite: true,
          connectionStatus: 'Healthy',
          createdAt: '',
          updatedAt: '',
        },
      ],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    })
    renderWithProviders(<RunWizardPage />)

    await user.selectOptions(await screen.findByRole('combobox'), 'suite-1')
    await user.click(screen.getByRole('button', { name: /next/i }))
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: /next/i }))
    await user.click(screen.getByRole('button', { name: /next/i }))

    expect(await screen.findByText('Total requests')).toBeInTheDocument()
    expect(screen.getAllByText('10')).toHaveLength(2)
  })

  it('renders live progress for a run detail', async () => {
    vi.mocked(api.getRun).mockResolvedValue({
      id: 'run-1',
      name: 'Demo run',
      status: 'Running',
      cancellationRequested: false,
      suite: {
        id: 'suite-1',
        name: 'General Intelligence',
        description: 'Suite',
        category: 'General',
        tags: [],
        visibility: 'Private',
        caseCount: 10,
        creator: {
          id: 'u1',
          email: 'demo@modelforge.local',
          displayName: 'Demo',
          role: 'member',
          isDemo: true,
          settings: {
            theme: 'dark',
            preferredRankingProfile: 'Balanced',
            enableLocalProviders: true,
            defaultTemperature: 0.4,
            defaultMaxTokens: 768,
          },
        },
        createdAt: '',
        updatedAt: '',
        cases: [],
      },
      jobCounts: {
        total: 10,
        completed: 4,
        successful: 4,
        failed: 0,
        queued: 3,
        running: 3,
        retrying: 0,
        cancelled: 0,
      },
      temperature: 0.4,
      topP: 1,
      maxTokens: 768,
      repetitions: 1,
      requestTimeoutSeconds: 45,
      useStreaming: true,
      parallelism: 2,
      stopSequences: [],
      rankingProfile: 'Balanced',
      createdAt: '',
      lastActivityAt: '',
      estimatedCost: 0,
      estimatedDurationSeconds: 120,
      models: [],
      results: [],
    } as any)

    renderWithProviders(<RunDetailPage />)

    expect(await screen.findByText(/live progress/i)).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
  })

  it('renders the comparison ranking table', async () => {
    vi.mocked(api.getComparison).mockResolvedValue({
      runId: 'run-1',
      profile: 'Balanced',
      weights: { quality: 40, speed: 30, stability: 30 },
      rankings: [
        {
          modelId: 'model-1',
          displayName: 'ModelForge Accurate',
          provider: 'Mock',
          modelName: 'ModelForge Accurate',
          rank: 1,
          overallScore: 92,
          qualityScore: 95,
          speedScore: 71,
          stabilityScore: 93,
          averageResponseTime: 1600,
          averageTtft: 520,
          tokensPerSecond: 38,
          successRate: 100,
          errorRate: 0,
          averageCost: 0.002,
          successfulTests: 10,
          failedTests: 0,
        },
      ],
      caseComparisons: [],
    })

    renderWithProviders(<ComparePage />)

    expect(await screen.findByText(/ranking table/i)).toBeInTheDocument()
    expect(screen.getByText('ModelForge Accurate')).toBeInTheDocument()
  })
})

it('keeps the ranking profile selector visible during an error and allows recovery', async () => {
  const user = userEvent.setup()
  vi.mocked(api.getComparison).mockRejectedValueOnce(new Error('Comparison rejected'))
    .mockResolvedValueOnce({
      runId: 'run-1', profile: 'Quality', weights: { quality: 70, speed: 15, stability: 15 },
      rankings: [], caseComparisons: [],
    })

  renderWithProviders(<ComparePage />)

  expect(await screen.findByText('Comparison rejected')).toBeInTheDocument()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Profile' }), 'Quality')
  expect(await screen.findByText('No model rankings yet')).toBeInTheDocument()
})

it('does not send a comparison request for an invalid custom total', async () => {
  const user = userEvent.setup()
  const getComparison = vi.mocked(api.getComparison)
  getComparison.mockClear().mockResolvedValue({
    runId: 'run-1', profile: 'Custom', weights: { quality: 40, speed: 30, stability: 30 },
    rankings: [], caseComparisons: [],
  })
  renderWithProviders(<ComparePage />)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Profile' }), 'Custom')
  await screen.findByText('No model rankings yet')
  const before = getComparison.mock.calls.length
  await user.clear(screen.getByRole('spinbutton', { name: 'Quality %' }))
  expect(await screen.findByText(/currently 60%/)).toBeInTheDocument()
  expect(getComparison.mock.calls).toHaveLength(before)
})

it('shows a useful empty comparison state instead of chart shells', async () => {
  vi.mocked(api.getComparison).mockResolvedValue({
    runId: 'run-1', profile: 'Balanced', weights: { quality: 40, speed: 30, stability: 30 },
    rankings: [], caseComparisons: [],
  })

  renderWithProviders(<ComparePage />)
  expect(await screen.findByText('No model rankings yet')).toBeInTheDocument()
  expect(screen.queryByText('Radar chart')).not.toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Profile' })).toBeEnabled()
})
