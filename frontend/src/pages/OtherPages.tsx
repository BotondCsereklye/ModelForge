import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { useAuth } from '../app/auth'
import { useToast } from '../app/toast'
import { api } from '../lib/api'
import type { ModelEndpoint, UserSettings } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  InlineField,
  LoadingState,
  PageHeader,
  StatusBadge,
} from '../components/ui'

const settingsSchema = z.object({
  theme: z.enum(['dark', 'light']),
  preferredRankingProfile: z.string().min(2),
  enableLocalProviders: z.boolean(),
  defaultTemperature: z.number().min(0).max(2),
  defaultMaxTokens: z.number().min(16).max(8192),
})

const playgroundSchema = z.object({
  modelIds: z.array(z.string()).min(1),
  systemPrompt: z.string().max(12_000),
  prompt: z.string().min(2).max(20_000),
  temperature: z.number().min(0).max(2),
  maxTokens: z.number().min(16).max(4096),
})

const REPORT_RESPONSE_BATCH = 12

export function ReportPage() {
  const { id = '' } = useParams()
  const [responseWindow, setResponseWindow] = useState<{ id: string; limit: number } | null>(null)
  const responseLimit = responseWindow?.id === id ? responseWindow.limit : REPORT_RESPONSE_BATCH
  const reportQuery = useQuery({
    queryKey: ['report', id],
    queryFn: () => api.getReport(id),
  })

  if (reportQuery.isLoading) {
    return <LoadingState label="Loading report…" />
  }

  if (reportQuery.isError || !reportQuery.data) {
    return (
      <ErrorState
        message={reportQuery.error?.message ?? 'Report not found.'}
        onRetry={() => void reportQuery.refetch()}
      />
    )
  }

  const report = reportQuery.data

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Report"
        title={report.run.name}
        description={`Run completed with ${report.run.models.length} models and ${report.run.results.length} stored responses.`}
        actions={
          <>
            <a className="button button-ghost" href={api.getReportJsonUrl(id)} target="_blank" rel="noreferrer" aria-label="Export JSON (opens in a new tab)">JSON</a>
            <a className="button button-ghost" href={api.getReportCsvUrl(id)} target="_blank" rel="noreferrer" aria-label="Export CSV (opens in a new tab)">CSV</a>
            <a className="button button-ghost" href={api.getReportMarkdownUrl(id)} target="_blank" rel="noreferrer" aria-label="Export Markdown (opens in a new tab)">Markdown</a>
            <a className="button button-primary" href={api.getReportPrintUrl(id)} target="_blank" rel="noreferrer" aria-label="Open printable report in a new tab">Print</a>
          </>
        }
      />

      <div className="split-columns">
        <Card title="Ranking" subtitle="Final weighted leaderboard for this run.">
          {report.comparison.rankings.length === 0 ? (
            <EmptyState title="No ranked models" description="The report contains no scores for ranking models." />
          ) : <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Model</th>
                  <th>Overall</th>
                  <th>Quality</th>
                  <th>Speed</th>
                  <th>Stability</th>
                </tr>
              </thead>
              <tbody>
                {report.comparison.rankings.map((entry) => (
                  <tr key={entry.modelId}>
                    <td>{entry.rank}</td>
                    <td>{entry.displayName}</td>
                    <td>{entry.overallScore.toFixed(1)}</td>
                    <td>{entry.qualityScore.toFixed(1)}</td>
                    <td>{entry.speedScore.toFixed(1)}</td>
                    <td>{entry.stabilityScore.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </Card>

        <Card title="Category performance" subtitle="Average score per benchmark category in the exported report.">
          {report.categoryScores.length === 0 ? (
            <EmptyState title="No category scores" description="Category averages are available after benchmark evaluation." />
          ) : <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.categoryScores}>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
                <XAxis dataKey="label" stroke="#89a0c0" />
                <YAxis stroke="#89a0c0" />
                <Tooltip />
                <Bar dataKey="value" fill="#79f2c0" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </Card>
      </div>

      <Card title="Responses and evaluation details" subtitle="Use the dedicated report export links for the full dataset.">
        {report.run.results.length === 0 ? (
          <EmptyState title="No stored responses" description="This run has no response data available to review." />
        ) : null}
        <div className="stack">
          {report.run.results.slice(0, responseLimit).map((result) => (
            <Card
              key={result.resultId}
              title={`${result.caseName} · ${result.modelDisplayName}`}
              subtitle={`${result.overallScore.toFixed(1)} overall · ${result.durationMs} ms`}
            >
              <div className="details-panel detail-grid">
                <div className="response-block">{result.responseText || result.errorMessage}</div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Rule</th>
                        <th>Outcome</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.evaluationDetails.map((detail) => (
                        <tr key={`${result.resultId}-${detail.ruleName}`}>
                          <td>{detail.ruleName}</td>
                          <td>{detail.passed ? 'Pass' : 'Fail'}</td>
                          <td>{detail.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>
          ))}
        </div>
        {report.run.results.length > responseLimit ? (
          <Button tone="ghost" onClick={() => setResponseWindow({ id, limit: responseLimit + REPORT_RESPONSE_BATCH })}>
            Show more responses ({report.run.results.length - responseLimit} remaining)
          </Button>
        ) : null}
      </Card>
    </div>
  )
}

export function PlaygroundPage() {
  const modelsQuery = useQuery({
    queryKey: ['models', 'playground'],
    queryFn: () => api.listModels(''),
  })
  const { pushToast } = useToast()
  const form = useForm<z.infer<typeof playgroundSchema>>({
    resolver: zodResolver(playgroundSchema),
    defaultValues: {
      modelIds: [],
      systemPrompt: 'Answer clearly and concisely for a benchmark sandbox.',
      prompt: 'Summarise why deterministic demo data matters in a developer portfolio tool.',
      temperature: 0.4,
      maxTokens: 512,
    },
  })

  const mutation = useMutation({
    mutationFn: async (values: z.infer<typeof playgroundSchema>) => {
      if (values.modelIds.length === 1) {
        const [modelId] = values.modelIds
        return [
          await api.playgroundCompletion({
            modelId,
            systemPrompt: values.systemPrompt,
            prompt: values.prompt,
            temperature: values.temperature,
            maxTokens: values.maxTokens,
            stream: false,
          }),
        ]
      }

      return api.playgroundCompare({
        modelIds: values.modelIds,
        systemPrompt: values.systemPrompt,
        prompt: values.prompt,
        temperature: values.temperature,
        maxTokens: values.maxTokens,
        stream: false,
      })
    },
    onSuccess: () => pushToast('Playground response ready.', 'success'),
  })

  const models = modelsQuery.data?.items ?? []

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Playground"
        title="Live model playground"
        description="Send the same prompt to one or several registered endpoints and compare responses side by side."
      />

      <div className="split-columns">
        <Card title="Prompt composer" subtitle="Select one or more models and dispatch a single request payload.">
          <form className="form-panel form-grid" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
            <div className="checklist">
              {models.map((model: ModelEndpoint) => (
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
                    <strong>{model.displayName}</strong> · {model.provider}
                  </span>
                </label>
              ))}
            </div>
            <InlineField label="System prompt">
              <textarea {...form.register('systemPrompt')} />
            </InlineField>
            <InlineField label="User prompt">
              <textarea {...form.register('prompt')} />
            </InlineField>
            <div className="form-grid two">
              <InlineField label="Temperature">
                <input type="number" step="0.1" {...form.register('temperature', { valueAsNumber: true })} />
              </InlineField>
              <InlineField label="Max tokens">
                <input type="number" {...form.register('maxTokens', { valueAsNumber: true })} />
              </InlineField>
            </div>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Sending prompt…' : 'Send prompt'}
            </Button>
          </form>
        </Card>

        <Card title="Responses" subtitle="Responses stream back into the UI as soon as the request finishes.">
          {!mutation.data?.length ? (
            <EmptyState
              title="No response yet"
              description="Send a prompt to compare answers, latency and token output."
            />
          ) : (
            <div className="stack">
              {mutation.data.map((response) => (
                <Card
                  key={response.modelId}
                  title={response.modelDisplayName}
                  subtitle={`${response.durationMs} ms · ${response.outputTokens} output tokens`}
                >
                  <div className="details-panel detail-grid">
                    <StatusBadge tone={response.success ? 'success' : 'danger'}>
                      {response.success ? 'Success' : 'Error'}
                    </StatusBadge>
                    <div className="response-block">
                      {response.responseText || response.errorMessage || 'No content returned.'}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}

export function SettingsPage() {
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  })
  const statusQuery = useQuery({
    queryKey: ['system-status'],
    queryFn: api.getSystemStatus,
  })
  const { pushToast } = useToast()

  const form = useForm<UserSettings>({
    resolver: zodResolver(settingsSchema),
    values:
      settingsQuery.data ?? {
        theme: 'dark',
        preferredRankingProfile: 'Balanced',
        enableLocalProviders: true,
        defaultTemperature: 0.4,
        defaultMaxTokens: 768,
      },
  })

  const mutation = useMutation({
    mutationFn: api.updateSettings,
    onSuccess: () => pushToast('Settings updated.', 'success'),
  })

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Settings"
        title="Workspace settings"
        description="Persist theme, default run parameters and the local-provider safety switch."
      />

      <div className="split-columns">
        <Card title="User settings" subtitle="These defaults pre-fill new runs and inform SSRF restrictions.">
          <form className="form-panel form-grid" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
            <div className="form-grid two">
              <InlineField label="Theme">
                <select {...form.register('theme')}>
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
              </InlineField>
              <InlineField label="Preferred ranking profile">
                <input {...form.register('preferredRankingProfile')} />
              </InlineField>
            </div>
            <div className="form-grid two">
              <InlineField label="Default temperature">
                <input type="number" step="0.1" {...form.register('defaultTemperature', { valueAsNumber: true })} />
              </InlineField>
              <InlineField label="Default max tokens">
                <input type="number" {...form.register('defaultMaxTokens', { valueAsNumber: true })} />
              </InlineField>
            </div>
            <label className="checkbox-row">
              <input type="checkbox" {...form.register('enableLocalProviders')} />
              <span>Allow local and private-network providers for this user</span>
            </label>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving settings…' : 'Save settings'}
            </Button>
          </form>
        </Card>

        <Card title="System status" subtitle="Health summary for the API, PostgreSQL and the Python benchmark worker.">
          {statusQuery.isLoading ? <LoadingState label="Checking system status…" /> : null}
          {statusQuery.isError ? (
            <ErrorState message={statusQuery.error.message} onRetry={() => void statusQuery.refetch()} />
          ) : null}
          {statusQuery.data ? (
            <div className="details-panel detail-grid">
              <div>
                <p className="metric-label">API</p>
                <StatusBadge tone="success">{statusQuery.data.apiStatus}</StatusBadge>
              </div>
              <div>
                <p className="metric-label">Database</p>
                <StatusBadge tone={statusQuery.data.databaseStatus === 'healthy' ? 'success' : 'danger'}>
                  {statusQuery.data.databaseStatus}
                </StatusBadge>
              </div>
              <div>
                <p className="metric-label">Worker</p>
                <StatusBadge tone={statusQuery.data.workerStatus === 'healthy' ? 'success' : 'warning'}>
                  {statusQuery.data.workerStatus}
                </StatusBadge>
              </div>
              <div>
                <p className="metric-label">Queued jobs</p>
                <strong>{statusQuery.data.queuedJobs}</strong>
              </div>
              <div>
                <p className="metric-label">Running jobs</p>
                <strong>{statusQuery.data.runningJobs}</strong>
              </div>
              <div>
                <p className="metric-label">Version</p>
                <strong>{statusQuery.data.version}</strong>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  )
}

export function ProfilePage() {
  const { user } = useAuth()

  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="Profile"
        title={user?.displayName ?? 'Current user'}
        description="Identity, role and demo-user status for the active session."
      />
      <Card title="Account details" subtitle="This page reflects the current authenticated session only.">
        <div className="details-panel detail-grid">
          <div>
            <p className="metric-label">Email</p>
            <strong>{user?.email}</strong>
          </div>
          <div>
            <p className="metric-label">Role</p>
            <strong>{user?.role}</strong>
          </div>
          <div>
            <p className="metric-label">Demo user</p>
            <StatusBadge tone={user?.isDemo ? 'warning' : 'neutral'}>
              {user?.isDemo ? 'Yes' : 'No'}
            </StatusBadge>
          </div>
          {user?.isDemo ? (
            <div>
              <p className="metric-label">Demo credentials</p>
              <strong className="mono">demo@modelforge.local / ModelForge123!</strong>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  )
}

export function AboutPage() {
  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="About"
        title="ModelForge architecture"
        description="A portfolio-grade benchmark platform built around React, ASP.NET Core, Python workers and PostgreSQL."
      />

      <div className="split-columns">
        <Card title="Core services" subtitle="Each service is independently deployable and containerised.">
          <div className="details-panel detail-grid">
            <div>
              <p className="metric-label">Frontend</p>
              <strong>React + Vite + TanStack Query</strong>
            </div>
            <div>
              <p className="metric-label">API</p>
              <strong>ASP.NET Core, EF Core, SignalR, Serilog</strong>
            </div>
            <div>
              <p className="metric-label">Worker</p>
              <strong>FastAPI, psycopg, deterministic mock provider</strong>
            </div>
            <div>
              <p className="metric-label">Database</p>
              <strong>PostgreSQL with queue-backed jobs</strong>
            </div>
          </div>
        </Card>

        <Card title="Design goals" subtitle="The UI aims to feel like a serious internal engineering tool, not a scaffolded CRUD demo.">
          <div className="details-panel detail-grid">
            <p>Deterministic mock providers make the entire stack demoable without external services.</p>
            <p>SignalR keeps running benchmarks live without polling-only fallbacks.</p>
            <p>Reports, comparisons and system status all read from the same persisted domain model.</p>
          </div>
        </Card>
      </div>
    </div>
  )
}

export function NotFoundPage() {
  return (
    <div className="panel-grid">
      <PageHeader
        eyebrow="404"
        title="Route not found"
        description="The requested view does not exist in this workspace."
      />
      <EmptyState
        title="Return to a known area"
        description="Use the sidebar or jump back to the operational dashboard."
        action={
          <Link to="/dashboard">
            <Button>Open dashboard</Button>
          </Link>
        }
      />
    </div>
  )
}
