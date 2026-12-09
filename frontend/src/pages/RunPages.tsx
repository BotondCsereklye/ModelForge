import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { PlayCircle, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { useToast } from '../app/toast'
import { api } from '../lib/api'
import type { RankingProfile, RunComparison } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  InlineField,
  LoadingState,
  PageHeader,
  SecondaryLink,
  StatusBadge,
} from '../components/ui'

const runSchema = z.object({
  suiteId: z.string().min(1),
  modelIds: z.array(z.string()).min(1),
  name: z.string().optional(),
  temperature: z.number().min(0).max(2),
  topP: z.number().min(0.1).max(1),
  maxTokens: z.number().min(16).max(8192),
  seed: z.number().nullable(),
  repetitions: z.number().min(1).max(5),
  requestTimeoutSeconds: z.number().min(5).max(300),
  useStreaming: z.boolean(),
  parallelism: z.number().min(1).max(8),
  overrideSystemPrompt: z.string().optional(),
  stopSequences: z.string(),
  rankingProfile: z.enum(['Balanced', 'Quality', 'Speed', 'Stability', 'Custom'] as const),
})

type RunFormValues = z.infer<typeof runSchema>

const rankingProfiles: RankingProfile[] = ['Balanced', 'Quality', 'Speed', 'Stability', 'Custom']

export function RunsPage() {
  const runsQuery = useQuery({
    queryKey: ['runs'],
    queryFn: api.listRuns,
  })
  const queryClient = useQueryClient()
  const { pushToast } = useToast()

  const retryMutation = useMutation({
    mutationFn: api.retryRun,
    onSuccess: async (run) => {
      pushToast('Run re-queued.', 'success')
      await queryClient.invalidateQueries({ queryKey: ['runs'] })
      window.location.href = `/runs/${run.id}`
    },
  })

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Execution"
        title="Benchmark runs"
        description="Inspect queued, running and completed workloads with direct access to comparison and report views."
        actions={
          <Link to="/runs/new">
            <Button>
              <PlayCircle size={16} /> New benchmark run
            </Button>
          </Link>
        }
      />

      <Card>
        <div className="table-panel">
          {runsQuery.isLoading ? <LoadingState label="Loading benchmark runs…" /> : null}
          {runsQuery.isError ? (
            <ErrorState message={runsQuery.error.message} onRetry={() => void runsQuery.refetch()} />
          ) : null}
          {!runsQuery.isLoading && !runsQuery.isError && runsQuery.data?.items.length === 0 ? (
            <EmptyState
              title="No runs yet"
              description="The seeded demo run appears automatically after the API has migrated and seeded the database."
            />
          ) : null}
          {runsQuery.data?.items.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th>ETA</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {runsQuery.data.items.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <strong>{run.name}</strong>
                        <div>{run.suiteName}</div>
                      </td>
                      <td>
                        <StatusBadge tone={runStatusTone(run.status)}>{run.status}</StatusBadge>
                      </td>
                      <td>
                        {run.completedJobs}/{run.totalJobs}
                      </td>
                      <td>{Math.round(run.estimatedDurationSeconds / 60)} min</td>
                      <td>
                        <div className="tabs">
                          <Link to={`/runs/${run.id}`}>
                            <Button tone="ghost">Open</Button>
                          </Link>
                          {run.status === 'Completed' ? (
                            <>
                              <Link to={`/compare/${run.id}`}>
                                <Button tone="ghost">Compare</Button>
                              </Link>
                              <Link to={`/reports/${run.id}`}>
                                <Button tone="ghost">Report</Button>
                              </Link>
                            </>
                          ) : null}
                          <Button
                            tone="ghost"
                            onClick={() => retryMutation.mutate(run.id)}
                            disabled={retryMutation.isPending}
                          >
                            <RotateCcw size={16} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  )
}

export function RunWizardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [step, setStep] = useState(1)
  const { pushToast } = useToast()
  const suitesQuery = useQuery({
    queryKey: ['benchmark-suites', 'wizard'],
    queryFn: () => api.listSuites(''),
  })
  const modelsQuery = useQuery({
    queryKey: ['models', 'wizard'],
    queryFn: () => api.listModels(''),
  })

  const form = useForm<RunFormValues>({
    resolver: zodResolver(runSchema),
    defaultValues: {
      suiteId: '',
      modelIds: [],
      name: '',
      temperature: 0.4,
      topP: 1,
      maxTokens: 768,
      seed: 42,
      repetitions: 1,
      requestTimeoutSeconds: 45,
      useStreaming: true,
      parallelism: 2,
      overrideSystemPrompt: '',
      stopSequences: '',
      rankingProfile: 'Balanced',
    },
  })

  const selectedSuite = suitesQuery.data?.items.find((suite) => suite.id === form.watch('suiteId'))
  const selectedModels = modelsQuery.data?.items.filter((model) => form.watch('modelIds').includes(model.id)) ?? []
  const selectedCaseCount = selectedSuite?.caseCount ?? 0
  const totalRequests = selectedCaseCount * selectedModels.length * form.watch('repetitions')

  const mutation = useMutation({
    mutationFn: (values: RunFormValues) =>
      api.createRun({
        ...values,
        stopSequences: splitCsv(values.stopSequences),
        seed: values.seed ?? undefined,
      }),
    onSuccess: async (run) => {
      pushToast('Benchmark run created.', 'success')
      await queryClient.invalidateQueries({ queryKey: ['runs'] })
      navigate(`/runs/${run.id}`)
    },
  })

  if (suitesQuery.isLoading || modelsQuery.isLoading) {
    return <LoadingState label="Preparing run wizard…" />
  }

  if (suitesQuery.isError || modelsQuery.isError) {
    return (
      <ErrorState
        message={suitesQuery.error?.message ?? modelsQuery.error?.message ?? 'Unable to load wizard data.'}
        onRetry={() => {
          void suitesQuery.refetch()
          void modelsQuery.refetch()
        }}
      />
    )
  }

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Run wizard"
        title="Create a benchmark run"
        description="Choose a suite, select one or more models and define execution behaviour before the worker claims jobs."
      />

      <div className="stepper">
        {[1, 2, 3, 4].map((stepNumber) => (
          <span key={stepNumber} className={`step ${step === stepNumber ? 'step-active' : ''}`}>
            Step {stepNumber}
          </span>
        ))}
      </div>

      <Card>
        <form className="form-panel form-grid" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
          {step === 1 ? (
            <InlineField label="Benchmark suite">
              <select {...form.register('suiteId')}>
                <option value="">Select a suite</option>
                {suitesQuery.data?.items.map((suite) => (
                  <option key={suite.id} value={suite.id}>
                    {suite.name} ({suite.caseCount} cases)
                  </option>
                ))}
              </select>
            </InlineField>
          ) : null}

          {step === 2 ? (
            <div className="checklist">
              {modelsQuery.data?.items.map((model) => (
                <label key={model.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.watch('modelIds').includes(model.id)}
                    onChange={(event) => {
                      const current = form.getValues('modelIds')
                      const next = event.target.checked
                        ? [...current, model.id]
                        : current.filter((entry) => entry !== model.id)
                      form.setValue('modelIds', next)
                    }}
                  />
                  <span>
                    <strong>{model.displayName}</strong> · {model.provider} · {model.connectionStatus}
                  </span>
                </label>
              ))}
            </div>
          ) : null}

          {step === 3 ? (
            <>
              <div className="form-grid two">
                <InlineField label="Temperature">
                  <input type="number" step="0.1" {...form.register('temperature', { valueAsNumber: true })} />
                </InlineField>
                <InlineField label="Top P">
                  <input type="number" step="0.1" {...form.register('topP', { valueAsNumber: true })} />
                </InlineField>
              </div>
              <div className="form-grid two">
                <InlineField label="Max tokens">
                  <input type="number" {...form.register('maxTokens', { valueAsNumber: true })} />
                </InlineField>
                <InlineField label="Seed">
                  <input type="number" {...form.register('seed', { valueAsNumber: true })} />
                </InlineField>
              </div>
              <div className="form-grid two">
                <InlineField label="Repetitions">
                  <input type="number" {...form.register('repetitions', { valueAsNumber: true })} />
                </InlineField>
                <InlineField label="Parallelism">
                  <input type="number" {...form.register('parallelism', { valueAsNumber: true })} />
                </InlineField>
              </div>
              <div className="form-grid two">
                <InlineField label="Request timeout (s)">
                  <input
                    type="number"
                    {...form.register('requestTimeoutSeconds', { valueAsNumber: true })}
                  />
                </InlineField>
                <InlineField label="Ranking profile">
                  <select {...form.register('rankingProfile')}>
                    {rankingProfiles.map((profile) => (
                      <option key={profile} value={profile}>
                        {profile}
                      </option>
                    ))}
                  </select>
                </InlineField>
              </div>
              <InlineField label="Override system prompt">
                <textarea {...form.register('overrideSystemPrompt')} />
              </InlineField>
              <InlineField label="Stop sequences">
                <input {...form.register('stopSequences')} placeholder="Optional, comma-separated" />
              </InlineField>
              <label className="checkbox-row">
                <input type="checkbox" {...form.register('useStreaming')} />
                <span>Use streaming where supported</span>
              </label>
            </>
          ) : null}

          {step === 4 ? (
            <div className="detail-grid">
              <div>
                <p className="metric-label">Suite</p>
                <strong>{selectedSuite?.name ?? 'Not selected'}</strong>
              </div>
              <div>
                <p className="metric-label">Models</p>
                <strong>{selectedModels.map((model) => model.displayName).join(', ') || 'None selected'}</strong>
              </div>
              <div>
                <p className="metric-label">Case count</p>
                <strong>{selectedCaseCount}</strong>
              </div>
              <div>
                <p className="metric-label">Total requests</p>
                <strong>{totalRequests}</strong>
              </div>
              <div>
                <p className="metric-label">Estimated duration</p>
                <strong>{Math.max(1, Math.ceil(totalRequests * form.watch('requestTimeoutSeconds') / Math.max(form.watch('parallelism'), 1) / 60))} min</strong>
              </div>
              <div>
                <p className="metric-label">Potential cost</p>
                <strong>
                  {selectedModels
                    .reduce(
                      (sum, model) =>
                        sum +
                        ((model.inputTokenPricePer1k ?? 0) * selectedCaseCount * form.watch('repetitions') * 0.35 +
                          (model.outputTokenPricePer1k ?? 0) * selectedCaseCount * form.watch('repetitions') * (form.watch('maxTokens') / 1000)),
                      0,
                    )
                    .toFixed(4)}{' '}
                  credits
                </strong>
              </div>
            </div>
          ) : null}

          <div className="page-actions">
            <Button tone="ghost" type="button" onClick={() => setStep((current) => Math.max(1, current - 1))} disabled={step === 1}>
              Back
            </Button>
            {step < 4 ? (
              <Button type="button" onClick={() => setStep((current) => Math.min(4, current + 1))}>
                Next
              </Button>
            ) : (
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? 'Starting benchmark…' : 'Start benchmark'}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  )
}

export function RunDetailPage() {
  const { id = '' } = useParams()
  const queryClient = useQueryClient()
  const { pushToast } = useToast()
  const runQuery = useQuery({
    queryKey: ['run', id],
    queryFn: () => api.getRun(id),
    refetchInterval: (query) =>
      query.state.data?.status === 'Running' || query.state.data?.status === 'Queued' ? 5_000 : false,
  })

  useEffect(() => {
    const connection = new HubConnectionBuilder()
      .withUrl(`${api.baseUrl}/hubs/runs`, { withCredentials: true })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()

    connection.on('run.updated', () => {
      void queryClient.invalidateQueries({ queryKey: ['run', id] })
      void queryClient.invalidateQueries({ queryKey: ['runs'] })
    })

    void connection
      .start()
      .then(() => connection.invoke('SubscribeRun', id))
      .catch(() => undefined)

    return () => {
      void connection.invoke('UnsubscribeRun', id).catch(() => undefined)
      void connection.stop()
    }
  }, [id, queryClient])

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelRun(id),
    onSuccess: async () => {
      pushToast('Cancellation requested.', 'info')
      await queryClient.invalidateQueries({ queryKey: ['run', id] })
      await queryClient.invalidateQueries({ queryKey: ['runs'] })
    },
  })

  if (runQuery.isLoading) {
    return <LoadingState label="Loading benchmark run…" />
  }

  if (runQuery.isError || !runQuery.data) {
    return (
      <ErrorState
        message={runQuery.error?.message ?? 'Run not found.'}
        onRetry={() => void runQuery.refetch()}
      />
    )
  }

  const run = runQuery.data
  const completionRatio = run.jobCounts.total === 0 ? 0 : (run.jobCounts.completed / run.jobCounts.total) * 100

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Run detail"
        title={run.name}
        description={`Suite: ${run.suite.name} · ${run.results.length} stored answers`}
        actions={
          <>
            {run.status === 'Running' || run.status === 'Queued' ? (
              <Button tone="danger" onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}>
                Cancel run
              </Button>
            ) : null}
            {run.status === 'Completed' ? (
              <>
                <Link to={`/compare/${run.id}`}>
                  <Button tone="ghost">Open comparison</Button>
                </Link>
                <Link to={`/reports/${run.id}`}>
                  <Button>Open report</Button>
                </Link>
              </>
            ) : null}
          </>
        }
      />

      <Card title="Live progress" subtitle="SignalR keeps this view updated while the worker claims, retries and completes jobs.">
        <div className="details-panel detail-grid">
          <StatusBadge tone={runStatusTone(run.status)}>{run.status}</StatusBadge>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${completionRatio}%` }} />
          </div>
          <div className="metric-grid">
            <div>
              <p className="metric-label">Completed</p>
              <strong>{run.jobCounts.completed}</strong>
            </div>
            <div>
              <p className="metric-label">Queued</p>
              <strong>{run.jobCounts.queued}</strong>
            </div>
            <div>
              <p className="metric-label">Running</p>
              <strong>{run.jobCounts.running}</strong>
            </div>
            <div>
              <p className="metric-label">Retries</p>
              <strong>{run.jobCounts.retrying}</strong>
            </div>
          </div>
        </div>
      </Card>

      <div className="split-columns">
        <Card title="Model leaderboard" subtitle="Aggregated scores, speed and stability per selected model.">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Overall</th>
                  <th>Quality</th>
                  <th>Speed</th>
                  <th>Stability</th>
                </tr>
              </thead>
              <tbody>
                {run.models.map((model) => (
                  <tr key={model.runModelId}>
                    <td>{model.displayName}</td>
                    <td>{model.averageOverallScore.toFixed(1)}</td>
                    <td>{model.averageQualityScore.toFixed(1)}</td>
                    <td>{model.averageSpeedScore.toFixed(1)}</td>
                    <td>{model.averageStabilityScore.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Execution profile" subtitle="The parameters that shape job creation and worker behaviour.">
          <div className="details-panel detail-grid">
            <div>
              <p className="metric-label">Temperature</p>
              <strong>{run.temperature}</strong>
            </div>
            <div>
              <p className="metric-label">Top P</p>
              <strong>{run.topP}</strong>
            </div>
            <div>
              <p className="metric-label">Max tokens</p>
              <strong>{run.maxTokens}</strong>
            </div>
            <div>
              <p className="metric-label">Parallelism</p>
              <strong>{run.parallelism}</strong>
            </div>
            <div>
              <p className="metric-label">Streaming</p>
              <strong>{run.useStreaming ? 'Enabled' : 'Disabled'}</strong>
            </div>
            <div>
              <p className="metric-label">Stop sequences</p>
              <strong>{run.stopSequences.join(', ') || 'None'}</strong>
            </div>
          </div>
        </Card>
      </div>

      <Card title="Stored responses" subtitle="Persisted benchmark answers and their evaluation breakdown.">
        {run.results.length === 0 ? (
          <EmptyState
            title="No results yet"
            description="The worker has not written any benchmark results for this run yet."
          />
        ) : (
          <div className="stack">
            {run.results.slice(0, 24).map((result) => (
              <Card
                key={result.resultId}
                title={`${result.caseName} · ${result.modelDisplayName}`}
                subtitle={`${result.durationMs} ms · ${result.overallScore.toFixed(1)} overall`}
              >
                <div className="details-panel detail-grid">
                  <div className="tabs">
                    <StatusBadge tone={result.isSuccess ? 'success' : 'danger'}>
                      {result.isSuccess ? 'Success' : 'Failed'}
                    </StatusBadge>
                    <StatusBadge tone="info">Quality {result.qualityScore.toFixed(1)}</StatusBadge>
                    <StatusBadge tone="warning">Speed {result.speedScore.toFixed(1)}</StatusBadge>
                    <StatusBadge tone="neutral">Stability {result.stabilityScore.toFixed(1)}</StatusBadge>
                  </div>
                  <div className="response-block">{result.responseText || result.errorMessage}</div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Rule</th>
                          <th>Passed</th>
                          <th>Awarded</th>
                          <th>Deducted</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.evaluationDetails.map((detail) => (
                          <tr key={`${result.resultId}-${detail.ruleName}`}>
                            <td>{detail.ruleName}</td>
                            <td>{detail.passed ? 'Yes' : 'No'}</td>
                            <td>{detail.pointsAwarded}</td>
                            <td>{detail.pointsDeducted}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </Card>
            ))}
            {run.results.length > 24 ? (
              <SecondaryLink to={`/reports/${run.id}`}>Open the report to inspect all stored responses</SecondaryLink>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  )
}

export function ComparePage() {
  const { id = '' } = useParams()
  const [profile, setProfile] = useState<RankingProfile>('Balanced')
  const [qualityWeight, setQualityWeight] = useState(40)
  const [speedWeight, setSpeedWeight] = useState(30)
  const [stabilityWeight, setStabilityWeight] = useState(30)

  const weights = [qualityWeight, speedWeight, stabilityWeight]
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const validWeights = profile !== 'Custom' || (
    weights.every((weight) => Number.isInteger(weight) && weight >= 0 && weight <= 100) && total === 100
  )
  const comparisonQuery = useQuery({
    enabled: validWeights,
    queryKey: ['comparison', id, profile, qualityWeight, speedWeight, stabilityWeight],
    queryFn: () => {
      const params = new URLSearchParams({ profile })
      if (profile === 'Custom') {
        params.set('qualityWeight', String(qualityWeight))
        params.set('speedWeight', String(speedWeight))
        params.set('stabilityWeight', String(stabilityWeight))
      }
      return api.getComparison(id, params)
    },
  })

  const comparison = comparisonQuery.data

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Comparison"
        title="Model comparison"
        description="Re-rank the run with balanced, quality-first, speed-first, stability-first or custom weightings."
      />

      <Card title="Ranking profile" subtitle="Adjust the weighted score without changing the raw benchmark results.">
        <div className="toolbar">
          <InlineField label="Profile">
            <select value={profile} onChange={(event) => setProfile(event.target.value as RankingProfile)}>
              {rankingProfiles.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </InlineField>
          {profile === 'Custom' ? (
            <>
              <InlineField label="Quality %">
                <input type="number" min={0} max={100} step={1} value={qualityWeight} onChange={(event) => setQualityWeight(Number(event.target.value))} />
              </InlineField>
              <InlineField label="Speed %">
                <input type="number" min={0} max={100} step={1} value={speedWeight} onChange={(event) => setSpeedWeight(Number(event.target.value))} />
              </InlineField>
              <InlineField label="Stability %">
                <input type="number" min={0} max={100} step={1} value={stabilityWeight} onChange={(event) => setStabilityWeight(Number(event.target.value))} />
              </InlineField>
            </>
          ) : null}
        </div>
      </Card>

      {!validWeights ? (
        <p role="status">Enter whole percentages from 0 to 100 with a total of 100% (currently {total}%).</p>
      ) : comparisonQuery.isLoading ? (
        <LoadingState label="Loading comparison…" />
      ) : comparisonQuery.isError || !comparison ? (
        <ErrorState
          message={comparisonQuery.error?.message ?? 'Comparison not found.'}
          onRetry={() => void comparisonQuery.refetch()}
        />
      ) : <ComparisonResults comparison={comparison} />}
    </div>
  )
}

function ComparisonResults({ comparison }: { comparison: RunComparison }) {
  if (comparison.rankings.length === 0) {
    return <EmptyState title="No model rankings yet" description="Rankings appear as benchmark results become available." />
  }
  const radarData = comparison.rankings.map((entry) => ({
    model: entry.displayName,
    quality: entry.qualityScore,
    speed: entry.speedScore,
    stability: entry.stabilityScore,
  }))

  return (
    <>
      <div className="split-columns">
        <Card title="Radar chart" subtitle="Quality, speed and stability profiles side by side.">
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData}>
                <PolarGrid />
                <PolarAngleAxis dataKey="model" />
                <Radar dataKey="quality" stroke="#79f2c0" fill="#79f2c0" fillOpacity={0.2} />
                <Radar dataKey="speed" stroke="#74b9ff" fill="#74b9ff" fillOpacity={0.16} />
                <Radar dataKey="stability" stroke="#f6c85f" fill="#f6c85f" fillOpacity={0.16} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Quality vs speed" subtitle="Visualise the latency-quality trade-off for each model.">
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                <XAxis type="number" dataKey="averageResponseTime" name="Response time" stroke="#89a0c0" />
                <YAxis type="number" dataKey="qualityScore" name="Quality" stroke="#89a0c0" />
                <Tooltip />
                <Legend />
                <Scatter name="Models" data={comparison.rankings} fill="#79f2c0" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Ranking table" subtitle={`Profile: ${comparison.profile} (${comparison.weights.quality}/${comparison.weights.speed}/${comparison.weights.stability})`}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Model</th>
                <th>Overall</th>
                <th>Quality</th>
                <th>Speed</th>
                <th>Stability</th>
                <th>Success</th>
              </tr>
            </thead>
            <tbody>
              {comparison.rankings.map((entry) => (
                <tr key={entry.modelId}>
                  <td>{entry.rank}</td>
                  <td>{entry.displayName}</td>
                  <td>{entry.overallScore.toFixed(1)}</td>
                  <td>{entry.qualityScore.toFixed(1)}</td>
                  <td>{entry.speedScore.toFixed(1)}</td>
                  <td>{entry.stabilityScore.toFixed(1)}</td>
                  <td>{entry.successRate.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

function splitCsv(value: string) {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function runStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'Completed') return 'success'
  if (status === 'Running' || status === 'Queued') return 'warning'
  if (status === 'Failed' || status === 'Cancelled') return 'danger'
  return 'neutral'
}
