import { useEffect, useMemo, useState } from 'react'
import {
  getGithubLoginUrl,
  handleGithubCallback,
  getGithubAppInstallUrl,
  handleGithubAppCallback,
} from './api/auth'
import { API_BASE } from './api/http'
import { getMe } from './api/user'
import {
  listGithubRepositories,
  createProject,
  connectProjectRepository,
  getProjects,
  getProject,
  updateProject,
  deleteProject,
  getProjectOverview,
  getProjectActivityLogs,
  getProjectCommits,
  getRepositoryHealth,
  getRepositorySettings,
  disconnectProjectRepository,
  getInfrastructureConfiguration,
  updateInfrastructureConfiguration,
  getInfrastructureConfigurationHistory,
  getChatSettings,
  updateChatSettings,
  getCostBudget,
  updateCostBudget,
  deleteCostBudget,
} from './api/project'
import { listProjectChanges, getChange, getChangeDiff } from './api/change'
import {
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  listTrashConversations,
  restoreConversation,
  listMessages,
  sendMessage,
} from './api/chat'
import {
  deploy,
  getVersions,
  getDeploymentCandidates,
  getVersionDetail,
  getDeploymentHistories,
  getDeploymentStatus,
  getDeploymentLogs,
  retryDeployment,
  analyzeDeploymentFailure,
  getDeploymentFailureAnalysis,
} from './api/deployment'
import {
  searchDomains,
  listProjectDomains,
  bindDomain,
  getDomain,
  getVerificationGuide,
  checkVerification,
  deleteDomain,
} from './api/domainbinding'
import {
  listCloudConnections,
  createCloudConnection,
  getCloudConnection,
  checkCloudConnectionHealth,
  deleteCloudConnection,
} from './api/cloudconnection'
import {
  getEnvironmentVariables,
  createEnvironmentVariable,
  updateEnvironmentVariable,
  deleteEnvironmentVariable,
  getEnvironmentVariableHistory,
} from './api/environment'
import { getPreviewSessionStatus, getPreviewSessionLogs } from './api/preview'
import {
  submitDecision,
  getTaskStatus,
  submitTaskInput,
  closeAgentSession,
} from './api/agent'
import { tokenStorage } from './lib/token'
import type { AuthStep } from './types/auth'
import type {
  ComputeTier,
  DeploymentArchitecture,
  GithubRepositoryResponse,
  NetworkAccess,
  ProjectChatSettingsResponse,
  ProjectCostBudgetResponse,
  ProjectCreateResponse,
  ProjectInfrastructureConfigurationResponse,
  ProjectRepositoryResponse,
  ProjectRepositorySettingsResponse,
  ProjectSummaryResponse,
  StorageType,
} from './types/project'
import type { ChangeResponse } from './types/change'
import type { ConversationResponse } from './types/chat'
import type { DeployTargetType, VersionResponse } from './types/deployment'
import type {
  DomainResponse,
  DomainType,
  VerificationMethod,
} from './types/domainbinding'
import type {
  AwsCredentialType,
  CloudConnectionResponse,
  CloudProvider,
  GcpCredentialType,
} from './types/cloudconnection'
import type {
  EnvironmentScope,
  EnvironmentVariableResponse,
} from './types/environment'
import type { PreviewContainerStatusResponse } from './types/preview'
import type { AiProvider, TaskStatusResponse } from './types/agent'
import './App.css'

const AUTH_STEP_MESSAGES: Partial<Record<AuthStep, string>> = {
  loading: 'GitHub 로그인으로 이동합니다.',
  callback: 'GitHub 콜백을 처리하고 있습니다.',
  install: 'GitHub App 설치로 이동합니다.',
  done: '로그인이 완료되었습니다.',
}

function formatResponse(data: unknown): string {
  if (data === null || data === undefined || data === '') {
    return 'No content'
  }
  if (typeof data === 'string') {
    return data
  }
  return JSON.stringify(data, null, 2)
}

function formatDate(value: string | null): string {
  if (!value) return '-'
  return new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value))
}

function ResponseView({
  label,
  value,
}: {
  label: string
  value?: string
}) {
  if (!value) return null
  return (
    <div className="response-block">
      <div className="response-label">{label}</div>
      <pre className="response">{value}</pre>
    </div>
  )
}

export default function App() {
  const [authStep, setAuthStep] = useState<AuthStep>('idle')
  const [authError, setAuthError] = useState('')
  const [token, setToken] = useState(tokenStorage.get() ?? '')
  const [responses, setResponses] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState<Record<string, boolean>>({})

  const [githubRepositories, setGithubRepositories] = useState<
    GithubRepositoryResponse[]
  >([])
  const [projects, setProjects] = useState<ProjectSummaryResponse[]>([])

  const [projectId, setProjectId] = useState('')
  const [projectName, setProjectName] = useState('')
  const [repositoryMode, setRepositoryMode] = useState<'create' | 'existing'>(
    'create',
  )
  const [projectRepositoryName, setProjectRepositoryName] = useState('')
  const [importRepositoryFullName, setImportRepositoryFullName] = useState('')
  const [startMode, setStartMode] = useState('blank')
  const [templateType, setTemplateType] = useState('')
  const [draftMode, setDraftMode] = useState('draft')
  const [repositoryVisibility, setRepositoryVisibility] = useState('PRIVATE')
  const [updateProjectName, setUpdateProjectName] = useState('')
  const [deleteMode, setDeleteMode] = useState('PROJECT_ONLY')

  const [conversationId, setConversationId] = useState('')
  const [messageContent, setMessageContent] = useState('')

  // Chat 승인 정책 폼 — GET 응답과는 의도적으로 분리된 입력값입니다(13번 인프라 설정의
  // `infra*` 필드들과 같은 패턴). 4개는 항상 boolean으로 전송하고, PATCH의 유일한
  // nullable 필드인 resultApprovalRequired만 3-state(유지/true/false)로 다뤄
  // "현재 값 유지"를 명시적으로 테스트할 수 있게 합니다.
  const [chatChangeApprovalRequired, setChatChangeApprovalRequired] = useState(true)
  const [chatDeploymentApprovalRequired, setChatDeploymentApprovalRequired] =
    useState(true)
  const [chatDomainApprovalRequired, setChatDomainApprovalRequired] = useState(true)
  const [chatInfraApprovalRequired, setChatInfraApprovalRequired] = useState(true)
  const [chatResultApprovalRequired, setChatResultApprovalRequired] = useState<
    'keep' | 'true' | 'false'
  >('keep')
  const [chatSettings, setChatSettings] = useState<ProjectChatSettingsResponse | null>(
    null,
  )

  const [deployTargetType, setDeployTargetType] = useState<DeployTargetType>('LATEST')
  const [deployVersionName, setDeployVersionName] = useState('')
  const [versionId, setVersionId] = useState('')
  const [deploymentId, setDeploymentId] = useState('')
  const [versions, setVersions] = useState<VersionResponse[]>([])

  const [cloudConnectionId, setCloudConnectionId] = useState('')
  const [cloudProvider, setCloudProvider] = useState<CloudProvider>('AWS')
  const [awsCredentialType, setAwsCredentialType] =
    useState<AwsCredentialType>('ACCESS_KEY')
  const [gcpCredentialType, setGcpCredentialType] =
    useState<GcpCredentialType>('SERVICE_ACCOUNT_KEY')
  const [cloudDisplayName, setCloudDisplayName] = useState('AWS Seoul Account')
  const [cloudAccountId, setCloudAccountId] = useState('')
  const [cloudRegion, setCloudRegion] = useState('ap-northeast-2')
  const [cloudRoleArn, setCloudRoleArn] = useState('')
  const [awsAccessKeyId, setAwsAccessKeyId] = useState('')
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState('')
  const [awsSessionToken, setAwsSessionToken] = useState('')
  const [gcpProjectId, setGcpProjectId] = useState('')
  const [serviceAccountEmail, setServiceAccountEmail] = useState('')
  const [serviceAccountKeyJson, setServiceAccountKeyJson] = useState('')
  const [cloudConnections, setCloudConnections] = useState<
    CloudConnectionResponse[]
  >([])

  const [domainSearchKeyword, setDomainSearchKeyword] = useState('')
  const [domainId, setDomainId] = useState('')
  const [domainType, setDomainType] = useState<DomainType>('managed_subdomain')
  const [domainLabel, setDomainLabel] = useState('')
  const [customHostname, setCustomHostname] = useState('')
  const [verificationMethod, setVerificationMethod] =
    useState<VerificationMethod>('CNAME')
  const [domains, setDomains] = useState<DomainResponse[]>([])

  // `environmentScope` is shared by both the list filter (empty = all scopes) and the
  // create form (required there) — same reuse-one-field pattern as `domainType` above,
  // kept minimal rather than duplicating a near-identical select per action.
  const [environmentScope, setEnvironmentScope] = useState<EnvironmentScope | ''>('')
  const [environmentVariableId, setEnvironmentVariableId] = useState('')
  const [environmentKey, setEnvironmentKey] = useState('')
  const [environmentValue, setEnvironmentValue] = useState('')
  const [environmentSecret, setEnvironmentSecret] = useState(false)
  // Update-only fields: left blank/unchecked means "don't touch" for value (we omit
  // the field from the PATCH body), matching the backend's optional-field semantics.
  // `secret` has no such distinction here since it's one-way anyway (see hint text).
  const [environmentUpdateValue, setEnvironmentUpdateValue] = useState('')
  const [environmentUpdateSecret, setEnvironmentUpdateSecret] = useState(false)
  const [environmentHistoryLimit, setEnvironmentHistoryLimit] = useState('')
  const [environmentVariables, setEnvironmentVariables] = useState<
    EnvironmentVariableResponse[]
  >([])

  const [agentContent, setAgentContent] = useState('')
  const [agentProvider, setAgentProvider] = useState<AiProvider>('ANTHROPIC')
  const [agentTaskId, setAgentTaskId] = useState('')
  const [agentInputValue, setAgentInputValue] = useState('')
  // Drives the WAITING_RESULT_APPROVAL / pendingApprovalId hint below the Agent
  // buttons — kept separately from the raw `responses['agent.status']` JSON for the
  // same reason as `infraConfiguration`/`previewStatus` above.
  const [agentTaskStatus, setAgentTaskStatus] = useState<TaskStatusResponse | null>(
    null,
  )

  const [changeId, setChangeId] = useState('')
  // Drives the "GET Project Changes" -> pick one -> Change ID autofill flow, same
  // pattern as `projects`/`domains` above.
  const [changes, setChanges] = useState<ChangeResponse[]>([])

  const [repositorySettings, setRepositorySettings] =
    useState<ProjectRepositorySettingsResponse | null>(null)

  // No public "create session" endpoint exists — sessionId is obtained out-of-band
  // (e.g. from an Agent task's `previewUrl`/DB) and pasted in manually.
  const [previewSessionId, setPreviewSessionId] = useState('')
  const [previewTail, setPreviewTail] = useState('')
  const [previewSinceSeconds, setPreviewSinceSeconds] = useState('')
  // Kept separately from the raw `responses['preview.status']` JSON so we can render
  // a friendly "수집 실패" fallback for `resources: null` per the backend's documented
  // (expected, not an error) 3-second stats-collection timeout.
  const [previewStatus, setPreviewStatus] =
    useState<PreviewContainerStatusResponse | null>(null)

  // Infra configuration form fields default to the cheapest/simplest option of each
  // enum — these are just starting values for a manual test console, not a
  // recommendation.
  const [infraArchitecture, setInfraArchitecture] =
    useState<DeploymentArchitecture>('SERVER')
  const [infraComputeTier, setInfraComputeTier] = useState<ComputeTier>('MICRO')
  const [infraStorageType, setInfraStorageType] = useState<StorageType>('NONE')
  const [infraNetworkAccess, setInfraNetworkAccess] = useState<NetworkAccess>('PUBLIC')
  const [infraHistoryLimit, setInfraHistoryLimit] = useState('')
  // Drives the "configurable: false" / "승인 대기" hints below the form.
  const [infraConfiguration, setInfraConfiguration] =
    useState<ProjectInfrastructureConfigurationResponse | null>(null)

  const [costBudgetAmount, setCostBudgetAmount] = useState('')
  // Drives the "인프라 설정 필요" hint and the budgetStatus badge — kept separately
  // from the raw response JSON for the same reason as `infraConfiguration` above.
  const [costBudget, setCostBudget] = useState<ProjectCostBudgetResponse | null>(null)

  const selectedImportRepository = useMemo(
    () =>
      githubRepositories.find(
        (repository) => repository.fullName === importRepositoryFullName,
      ),
    [githubRepositories, importRepositoryFullName],
  )

  useEffect(() => {
    const normalizedToken = token.trim()
    if (normalizedToken) {
      tokenStorage.set(normalizedToken)
    } else {
      tokenStorage.remove()
    }
  }, [token])

  useEffect(() => {
    if (window.location.pathname !== '/app/callback') return

    const params = new URLSearchParams(window.location.search)
    const installation_id = params.get('installation_id') ?? ''
    const setup_action = params.get('setup_action') ?? 'install'
    const state = params.get('state') ?? ''

    setAuthStep('callback')
    setAuthError('')

    handleGithubAppCallback({ installation_id, setup_action, state })
      .then(() => setAuthStep('done'))
      .catch((err: unknown) => {
        setAuthStep('error')
        setAuthError(
          err instanceof Error ? err.message : 'GitHub App callback failed.',
        )
      })
  }, [])

  useEffect(() => {
    if (window.location.pathname === '/app/callback') return

    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const state = params.get('state') ?? ''
    if (!code) return

    window.history.replaceState({}, '', window.location.pathname)

    setAuthStep('callback')
    setAuthError('')

    handleGithubCallback({ code, state })
      .then(async ({ accessToken, githubAppInstalled }) => {
        setToken(accessToken)

        if (!githubAppInstalled) {
          setAuthStep('install')
          const { url } = await getGithubAppInstallUrl(accessToken)
          window.location.href = url
          return
        }

        setAuthStep('done')
      })
      .catch((err: unknown) => {
        setAuthStep('error')
        setAuthError(err instanceof Error ? err.message : 'Login failed.')
      })
  }, [])

  const authMessage = AUTH_STEP_MESSAGES[authStep]

  const setResponse = (key: string, value: string) => {
    setResponses((prev) => ({ ...prev, [key]: value }))
  }

  const setLoadingState = (key: string, value: boolean) => {
    setLoading((prev) => ({ ...prev, [key]: value }))
  }

  const run = async <T,>(
    key: string,
    action: () => Promise<T>,
  ): Promise<T | undefined> => {
    setLoadingState(key, true)
    try {
      const result = await action()
      setResponse(key, formatResponse(result))
      return result
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Request failed.'
      setResponse(key, `ERROR: ${message}`)
      return undefined
    } finally {
      setLoadingState(key, false)
    }
  }

  const runAuthed = async <T,>(
    key: string,
    action: (token: string) => Promise<T>,
  ): Promise<T | undefined> => {
    const accessToken = token.trim()
    if (!accessToken) {
      setResponse(key, 'ERROR: access token is required.')
      return undefined
    }
    return run(key, () => action(accessToken))
  }

  const requireFields = (key: string, fields: Array<[string, string]>) => {
    const missing = fields.find(([, value]) => !value.trim())
    if (!missing) return true

    setResponse(key, `ERROR: ${missing[0]} is required.`)
    return false
  }

  const handleLogin = async () => {
    setAuthStep('loading')
    setAuthError('')
    try {
      const { url } = await getGithubLoginUrl()
      window.location.href = url
    } catch (err) {
      setAuthStep('error')
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Failed to get GitHub login URL.',
      )
    }
  }

  const handleRefreshGithubApp = async () => {
    const accessToken = token.trim()
    if (!accessToken) {
      setAuthStep('error')
      setAuthError('Access Token이 필요합니다.')
      return
    }

    setAuthStep('install')
    setAuthError('')
    try {
      const { url } = await getGithubAppInstallUrl(accessToken)
      window.location.href = url
    } catch (err) {
      setAuthStep('error')
      setAuthError(
        err instanceof Error
          ? err.message
          : 'GitHub App 권한 갱신 URL을 가져오지 못했습니다.',
      )
    }
  }

  const handleLoadGithubRepositories = async () => {
    const result = await runAuthed('github.repositories', (t) =>
      listGithubRepositories(t),
    )
    if (!result) return

    setGithubRepositories(result)
    if (!importRepositoryFullName && result[0]) {
      setImportRepositoryFullName(result[0].fullName)
      setRepositoryVisibility(result[0].visibility)
    }
  }

  const handleListProjects = async () => {
    const result = await runAuthed('project.list', (t) => getProjects(t))
    if (!result) return

    setProjects(result)
    if (!projectId && result[0]) {
      setProjectId(String(result[0].projectId))
    }
  }

  const handleApplyImportRepository = () => {
    if (!selectedImportRepository) {
      setResponse('github.repositories', 'ERROR: 가져올 저장소를 선택하세요.')
      return
    }
    setRepositoryMode('existing')
    setRepositoryVisibility(selectedImportRepository.visibility)
    setProjectName((current) => current || selectedImportRepository.name)
  }

  const handleCreateProject = async () => {
    const key = 'project.create'
    const requiredFields: Array<[string, string]> = [
      ['Project Name', projectName],
      ['Start Mode', startMode],
      ['Draft Mode', draftMode],
    ]

    if (!requireFields(key, requiredFields)) return

    const created = await runAuthed<ProjectCreateResponse>(key, (t) =>
      createProject(t, {
        name: projectName.trim(),
        startMode,
        templateType: templateType.trim() || undefined,
        draftMode: draftMode.trim(),
      }),
    )

    if (created?.projectId) {
      setProjectId(String(created.projectId))
    }
  }

  const handleConnectProjectRepository = async () => {
    const key = 'project.repository.connect'
    const requiredFields: Array<[string, string]> = [
      ['Project ID', projectId],
      ['Repository Visibility', repositoryVisibility],
    ]

    if (repositoryMode === 'create') {
      requiredFields.push(['Repository Name', projectRepositoryName])
    } else {
      requiredFields.push(['Repository Full Name', importRepositoryFullName])
    }

    if (!requireFields(key, requiredFields)) return

    await runAuthed<ProjectRepositoryResponse>(key, (t) =>
      connectProjectRepository(t, projectId, {
        repositoryMode,
        repositoryName:
          repositoryMode === 'create'
            ? projectRepositoryName.trim()
            : undefined,
        repositoryFullName:
          repositoryMode === 'existing'
            ? importRepositoryFullName.trim()
            : undefined,
        repositoryVisibility,
      }),
    )
  }

  const handleCreateConversation = async () => {
    const key = 'chat.conversations.create'
    if (!requireFields(key, [['Project ID', projectId]])) return

    const created = await runAuthed<ConversationResponse>(key, (t) =>
      createConversation(t, projectId),
    )
    if (created?.conversationId) {
      setConversationId(String(created.conversationId))
    }
  }

  const handleCreateCloudConnection = async () => {
    const key = 'cloud.create'
    const requiredFields: Array<[string, string]> = [
      ['Display Name', cloudDisplayName],
      ['Region', cloudRegion],
    ]

    if (cloudProvider === 'AWS') {
      if (awsCredentialType === 'ACCESS_KEY') {
        requiredFields.push(['AWS Access Key ID', awsAccessKeyId])
        requiredFields.push(['AWS Secret Access Key', awsSecretAccessKey])
      } else {
        requiredFields.push(['AWS Account ID', cloudAccountId])
        requiredFields.push(['AWS Role ARN', cloudRoleArn])
      }
    } else {
      if (gcpCredentialType === 'SERVICE_ACCOUNT_KEY') {
        requiredFields.push(['Service Account Key JSON', serviceAccountKeyJson])
      } else {
        requiredFields.push(['GCP Project ID', gcpProjectId])
        requiredFields.push(['Service Account Email', serviceAccountEmail])
      }
    }

    if (!requireFields(key, requiredFields)) return

    const result = await runAuthed(key, (t) =>
      createCloudConnection(t, {
        provider: cloudProvider,
        displayName: cloudDisplayName.trim(),
        accountId:
          cloudProvider === 'AWS' && cloudAccountId.trim()
            ? cloudAccountId.trim()
            : undefined,
        region: cloudRegion.trim(),
        roleArn:
          cloudProvider === 'AWS' && awsCredentialType === 'ROLE_ARN'
            ? cloudRoleArn.trim()
            : undefined,
        awsCredentialType:
          cloudProvider === 'AWS' ? awsCredentialType : undefined,
        accessKeyId:
          cloudProvider === 'AWS' && awsCredentialType === 'ACCESS_KEY'
            ? awsAccessKeyId.trim()
            : undefined,
        secretAccessKey:
          cloudProvider === 'AWS' && awsCredentialType === 'ACCESS_KEY'
            ? awsSecretAccessKey.trim()
            : undefined,
        sessionToken:
          cloudProvider === 'AWS' &&
          awsCredentialType === 'ACCESS_KEY' &&
          awsSessionToken.trim()
            ? awsSessionToken.trim()
            : undefined,
        gcpCredentialType:
          cloudProvider === 'GCP' ? gcpCredentialType : undefined,
        serviceAccountKeyJson:
          cloudProvider === 'GCP' &&
          gcpCredentialType === 'SERVICE_ACCOUNT_KEY'
            ? serviceAccountKeyJson.trim()
            : undefined,
        projectId:
          cloudProvider === 'GCP' && gcpProjectId.trim()
            ? gcpProjectId.trim()
            : undefined,
        serviceAccountEmail:
          cloudProvider === 'GCP' && serviceAccountEmail.trim()
            ? serviceAccountEmail.trim()
            : undefined,
      }),
    )

    if (result?.cloudConnectionId) {
      setCloudConnectionId(String(result.cloudConnectionId))
      setAwsSecretAccessKey('')
      setAwsSessionToken('')
      setServiceAccountKeyJson('')
    }
  }

  const loadingText = (key: string, text: string) =>
    loading[key] ? '요청 중...' : text

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <p className="eyebrow">Manual API Console</p>
          <h1>Dvely API 테스트</h1>
        </div>
        <div className="api-base">
          <span>API Base</span>
          <code>{API_BASE}</code>
        </div>
      </header>

      <section className="panel context-panel">
        <div className="panel-heading">
          <div>
            <h2>공통 컨텍스트</h2>
            <p className="hint">아래 값은 프로젝트와 채팅 요청에서 같이 사용됩니다.</p>
          </div>
          <div className="row">
            <button
              type="button"
              onClick={handleLogin}
              disabled={authStep === 'loading'}
            >
              GitHub 로그인
            </button>
            <button
              type="button"
              className="secondary"
              onClick={handleRefreshGithubApp}
              disabled={authStep === 'install'}
            >
              GitHub App 권한 갱신
            </button>
            <button type="button" className="secondary" onClick={() => setToken('')}>
              토큰 지우기
            </button>
          </div>
        </div>

        <div className="fields-grid context-grid">
          <label className="field span-2">
            <span>Access Token</span>
            <input
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="로그인 후 자동 입력되거나 직접 붙여넣기"
            />
          </label>
          <label className="field">
            <span>Project ID</span>
            <input
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              placeholder="프로젝트 생성 후 자동 입력"
            />
          </label>
          <label className="field">
            <span>Conversation ID</span>
            <input
              value={conversationId}
              onChange={(event) => setConversationId(event.target.value)}
              placeholder="대화 생성 후 자동 입력"
            />
          </label>
        </div>

        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={() => runAuthed('user.me', (t) => getMe(t))}
            disabled={loading['user.me']}
          >
            {loadingText('user.me', 'GET /users/me')}
          </button>
          {authMessage && <p className="status">{authMessage}</p>}
          {authStep === 'error' && authError && (
            <p className="status error">{authError}</p>
          )}
        </div>
        <ResponseView label="User Response" value={responses['user.me']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>1. GitHub 레포 선택</h2>
            <p className="hint">내 계정에서 접근 가능한 레포를 가져와 선택합니다.</p>
          </div>
          <button
            type="button"
            onClick={handleLoadGithubRepositories}
            disabled={loading['github.repositories']}
          >
            {loadingText('github.repositories', '레포 목록 불러오기')}
          </button>
        </div>

        <div className="fields-grid">
          <label className="field span-2">
            <span>선택한 GitHub 레포</span>
            <select
              value={importRepositoryFullName}
              onChange={(event) => {
                const value = event.target.value
                const repository = githubRepositories.find(
                  (item) => item.fullName === value,
                )
                setImportRepositoryFullName(value)
                if (repository) {
                  setRepositoryVisibility(repository.visibility)
                }
              }}
            >
              <option value="">레포를 선택하세요</option>
              {githubRepositories.map((repository) => (
                <option key={repository.fullName} value={repository.fullName}>
                  {repository.fullName}
                </option>
              ))}
            </select>
          </label>
          <div className="repo-summary">
            <strong>{selectedImportRepository?.fullName ?? '선택된 레포 없음'}</strong>
            <span>
              {selectedImportRepository
                ? `${selectedImportRepository.visibility} · ${selectedImportRepository.defaultBranch ?? 'no branch'} · ${formatDate(selectedImportRepository.updatedAt)}`
                : '목록을 불러온 뒤 선택하세요.'}
            </span>
          </div>
        </div>

        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={handleApplyImportRepository}
          >
            저장소 연결에 사용
          </button>
        </div>
        <ResponseView
          label="GitHub Repositories Response"
          value={responses['github.repositories']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>2. 빈 프로젝트 생성</h2>
            <p className="hint">GitHub 저장소 없이 프로젝트 정보만 먼저 생성합니다.</p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Project Name</span>
            <input
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder="나의 프로젝트"
            />
          </label>

          <label className="field">
            <span>Start Mode</span>
            <select
              value={startMode}
              onChange={(event) => setStartMode(event.target.value)}
            >
              <option value="blank">blank</option>
              <option value="template">template</option>
            </select>
          </label>
          <label className="field">
            <span>Template Type</span>
            <input
              value={templateType}
              onChange={(event) => setTemplateType(event.target.value)}
              placeholder="선택 사항"
            />
          </label>
          <label className="field">
            <span>Draft Mode</span>
            <input
              value={draftMode}
              onChange={(event) => setDraftMode(event.target.value)}
              placeholder="draft"
            />
          </label>
        </div>

        <div className="row">
          <button
            type="button"
            onClick={handleCreateProject}
            disabled={loading['project.create']}
          >
            {loadingText('project.create', '프로젝트 생성')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={handleListProjects}
            disabled={loading['project.list']}
          >
            {loadingText('project.list', '프로젝트 목록')}
          </button>
        </div>

        {projects.length > 0 && (
          <div className="project-list">
            {projects.map((project) => (
              <button
                type="button"
                className={
                  String(project.projectId) === projectId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={project.projectId}
                onClick={() => setProjectId(String(project.projectId))}
              >
                <strong>{project.name}</strong>
                <span>
                  #{project.projectId} · {project.deployStatus} ·{' '}
                  {project.updatedAtRelativeText}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView
          label="Create Project Response"
          value={responses['project.create']}
        />
        <ResponseView
          label="Project List Response"
          value={responses['project.list']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>3. GitHub 저장소 연결</h2>
            <p className="hint">생성된 Project ID에 새 저장소를 만들거나 기존 저장소를 연결합니다.</p>
          </div>
          <div className="segmented" role="group" aria-label="Repository mode">
            <button
              type="button"
              className={repositoryMode === 'create' ? 'active' : ''}
              onClick={() => setRepositoryMode('create')}
            >
              새 레포 생성
            </button>
            <button
              type="button"
              className={repositoryMode === 'existing' ? 'active' : ''}
              onClick={() => setRepositoryMode('existing')}
            >
              기존 레포 연결
            </button>
          </div>
        </div>

        <div className="fields-grid">
          {repositoryMode === 'create' ? (
            <label className="field">
              <span>Repository Name</span>
              <input
                value={projectRepositoryName}
                onChange={(event) => setProjectRepositoryName(event.target.value)}
                placeholder="my-project-repo"
              />
            </label>
          ) : (
            <label className="field">
              <span>Repository Full Name</span>
              <input
                value={importRepositoryFullName}
                onChange={(event) => setImportRepositoryFullName(event.target.value)}
                placeholder="owner/repo"
              />
            </label>
          )}

          <label className="field">
            <span>Repository Visibility</span>
            <select
              value={repositoryVisibility}
              onChange={(event) => setRepositoryVisibility(event.target.value)}
            >
              <option value="PRIVATE">PRIVATE</option>
              <option value="PUBLIC">PUBLIC</option>
            </select>
          </label>
        </div>

        <div className="row">
          <button
            type="button"
            onClick={handleConnectProjectRepository}
            disabled={loading['project.repository.connect']}
          >
            {loadingText('project.repository.connect', '저장소 연결')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.repository.health', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.repository.health', (t) =>
                getRepositoryHealth(t, projectId),
              )
            }}
            disabled={loading['project.repository.health']}
          >
            {loadingText('project.repository.health', '저장소 상태 확인')}
          </button>
        </div>

        <ResponseView
          label="Connect Repository Response"
          value={responses['project.repository.connect']}
        />
        <ResponseView
          label="Repository Health Response"
          value={responses['project.repository.health']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>4. 프로젝트 확인과 변경</h2>
            <p className="hint">공통 Project ID로 조회, 수정, 삭제, 개요 API를 호출합니다.</p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Update Name</span>
            <input
              value={updateProjectName}
              onChange={(event) => setUpdateProjectName(event.target.value)}
              placeholder="새 프로젝트 이름"
            />
          </label>
          <label className="field">
            <span>Delete Mode</span>
            <select
              value={deleteMode}
              onChange={(event) => setDeleteMode(event.target.value)}
            >
              <option value="PROJECT_ONLY">PROJECT_ONLY</option>
              <option value="PROJECT_AND_REPOSITORY">
                PROJECT_AND_REPOSITORY
              </option>
            </select>
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.detail', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.detail', (t) => getProject(t, projectId))
            }}
            disabled={loading['project.detail']}
          >
            {loadingText('project.detail', 'GET Project')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('project.update', [
                  ['Project ID', projectId],
                  ['Update Name', updateProjectName],
                ])
              ) {
                return
              }
              void runAuthed('project.update', (t) =>
                updateProject(t, projectId, { name: updateProjectName }),
              )
            }}
            disabled={loading['project.update']}
          >
            {loadingText('project.update', 'PATCH Name')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (!requireFields('project.delete', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.delete', (t) =>
                deleteProject(t, projectId, deleteMode),
              )
            }}
            disabled={loading['project.delete']}
          >
            {loadingText('project.delete', 'DELETE Project')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.overview', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.overview', (t) =>
                getProjectOverview(t, projectId),
              )
            }}
            disabled={loading['project.overview']}
          >
            {loadingText('project.overview', 'GET Overview')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.activity', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.activity', (t) =>
                getProjectActivityLogs(t, projectId),
              )
            }}
            disabled={loading['project.activity']}
          >
            {loadingText('project.activity', 'GET Activity')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.commits', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.commits', (t) =>
                getProjectCommits(t, projectId),
              )
            }}
            disabled={loading['project.commits']}
          >
            {loadingText('project.commits', 'GET Commits')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('project.health', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('project.health', (t) =>
                getRepositoryHealth(t, projectId),
              )
            }}
            disabled={loading['project.health']}
          >
            {loadingText('project.health', 'GET Health')}
          </button>
        </div>

        <ResponseView label="Project Detail Response" value={responses['project.detail']} />
        <ResponseView label="Project Update Response" value={responses['project.update']} />
        <ResponseView label="Project Delete Response" value={responses['project.delete']} />
        <ResponseView label="Overview Response" value={responses['project.overview']} />
        <ResponseView label="Activity Response" value={responses['project.activity']} />
        <ResponseView label="Commits Response" value={responses['project.commits']} />
        <ResponseView label="Health Response" value={responses['project.health']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>5. 채팅</h2>
            <p className="hint">
              공통 Project ID와 Conversation ID를 이어서 사용합니다. 메시지 전송이 Agent
              작업을 큐잉하면 응답의 taskId가 10번 Agent Task ID에 자동 반영됩니다.
              "서버 상태 보여줘"/"로그 보여줘"/"재시작해줘"처럼 인프라를 묻거나
              조작하는 자연어 메시지는 별도 API 없이 이 채팅이 Agent의
              INFRA_OPERATE 스텝(CloudOps)으로 라우팅해 처리합니다. 이 프로젝트의
              승인 정책(어떤 작업에 승인이 필요한지)은 이 패널 하단 "Chat 설정"에서
              확인·수정합니다.
            </p>
          </div>
        </div>

        <label className="field">
          <span>Message Content</span>
          <textarea
            rows={3}
            value={messageContent}
            onChange={(event) => setMessageContent(event.target.value)}
            placeholder="보낼 메시지"
          />
        </label>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('chat.conversations.list', [['Project ID', projectId]])) {
                return
              }
              void runAuthed('chat.conversations.list', (t) =>
                listConversations(t, projectId),
              )
            }}
            disabled={loading['chat.conversations.list']}
          >
            {loadingText('chat.conversations.list', 'List Conversations')}
          </button>
          <button
            type="button"
            onClick={handleCreateConversation}
            disabled={loading['chat.conversations.create']}
          >
            {loadingText('chat.conversations.create', 'Create Conversation')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('chat.conversation.get', [
                  ['Conversation ID', conversationId],
                ])
              ) {
                return
              }
              void runAuthed('chat.conversation.get', (t) =>
                getConversation(t, conversationId),
              )
            }}
            disabled={loading['chat.conversation.get']}
          >
            {loadingText('chat.conversation.get', 'GET Conversation')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (
                !requireFields('chat.conversation.delete', [
                  ['Conversation ID', conversationId],
                ])
              ) {
                return
              }
              void runAuthed('chat.conversation.delete', (t) =>
                deleteConversation(t, conversationId),
              )
            }}
            disabled={loading['chat.conversation.delete']}
          >
            {loadingText('chat.conversation.delete', 'DELETE Conversation')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => runAuthed('chat.trash.list', (t) => listTrashConversations(t))}
            disabled={loading['chat.trash.list']}
          >
            {loadingText('chat.trash.list', 'List Trash')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('chat.trash.restore', [
                  ['Conversation ID', conversationId],
                ])
              ) {
                return
              }
              void runAuthed('chat.trash.restore', (t) =>
                restoreConversation(t, conversationId),
              )
            }}
            disabled={loading['chat.trash.restore']}
          >
            {loadingText('chat.trash.restore', 'Restore Conversation')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('chat.messages.list', [
                  ['Conversation ID', conversationId],
                ])
              ) {
                return
              }
              void runAuthed('chat.messages.list', (t) =>
                listMessages(t, conversationId),
              )
            }}
            disabled={loading['chat.messages.list']}
          >
            {loadingText('chat.messages.list', 'List Messages')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (
                !requireFields('chat.messages.send', [
                  ['Conversation ID', conversationId],
                  ['Message Content', messageContent],
                ])
              ) {
                return
              }
              void (async () => {
                const result = await runAuthed('chat.messages.send', (t) =>
                  sendMessage(t, conversationId, {
                    content: messageContent,
                  }),
                )
                // If the message queued an Agent task, hand its taskId to the shared
                // Agent Task ID field (section 10) so it can be polled immediately
                // without copy-pasting from the raw response JSON.
                if (result?.taskId) {
                  setAgentTaskId(result.taskId)
                }
              })()
            }}
            disabled={loading['chat.messages.send']}
          >
            {loadingText('chat.messages.send', 'Send Message')}
          </button>
        </div>

        <ResponseView
          label="Conversation List Response"
          value={responses['chat.conversations.list']}
        />
        <ResponseView
          label="Conversation Create Response"
          value={responses['chat.conversations.create']}
        />
        <ResponseView
          label="Conversation Get Response"
          value={responses['chat.conversation.get']}
        />
        <ResponseView
          label="Conversation Delete Response"
          value={responses['chat.conversation.delete']}
        />
        <ResponseView label="Trash List Response" value={responses['chat.trash.list']} />
        <ResponseView
          label="Trash Restore Response"
          value={responses['chat.trash.restore']}
        />
        <ResponseView
          label="Message List Response"
          value={responses['chat.messages.list']}
        />
        <ResponseView label="Send Message Response" value={responses['chat.messages.send']} />

        <div className="panel-heading">
          <div>
            <h3>Chat 설정 (승인 정책)</h3>
            <p className="hint">
              공통 Project ID로 이 프로젝트의 Agent 승인 정책 5개를 조회·수정합니다.
              true인 항목은 Agent가 해당 작업을 실행(또는 실행 결과를 main에 반영)하기
              전에 사람의 승인을 요구합니다. PATCH는 앞 4개 필드는 항상 전체 값을
              보내야 하는 전체 문서 치환이고(부분 수정 불가), resultApprovalRequired만
              예외로 "유지"를 선택하면 body에 <code>null</code>을 보내 현재 값을
              그대로 둡니다. resultApprovalRequired가 true(기본값)이면 CODE 작업 완료
              직후 태스크가 <code>WAITING_RESULT_APPROVAL</code>로 멈춰 RESULT 승인을
              기다립니다 — 10번 Agent 섹션 참고.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Change Approval Required (CODE)</span>
            <input
              type="checkbox"
              checked={chatChangeApprovalRequired}
              onChange={(event) =>
                setChatChangeApprovalRequired(event.target.checked)
              }
            />
          </label>
          <label className="field">
            <span>Deployment Approval Required (DEPLOY)</span>
            <input
              type="checkbox"
              checked={chatDeploymentApprovalRequired}
              onChange={(event) =>
                setChatDeploymentApprovalRequired(event.target.checked)
              }
            />
          </label>
          <label className="field">
            <span>Domain Approval Required (DOMAIN_BIND)</span>
            <input
              type="checkbox"
              checked={chatDomainApprovalRequired}
              onChange={(event) =>
                setChatDomainApprovalRequired(event.target.checked)
              }
            />
          </label>
          <label className="field">
            <span>Infra Approval Required (INFRA_OPERATE)</span>
            <input
              type="checkbox"
              checked={chatInfraApprovalRequired}
              onChange={(event) =>
                setChatInfraApprovalRequired(event.target.checked)
              }
            />
          </label>
          <label className="field">
            <span>Result Approval Required (RESULT, #56)</span>
            <select
              value={chatResultApprovalRequired}
              onChange={(event) =>
                setChatResultApprovalRequired(
                  event.target.value as 'keep' | 'true' | 'false',
                )
              }
            >
              <option value="keep">유지 (PATCH body에 null 전송)</option>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'chat.settings.get'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) => getChatSettings(t, projectId))
              setChatSettings(result ?? null)
              // Sync the form to the fetched values so a follow-up PATCH round-trips
              // the untouched fields back unchanged instead of overwriting them with
              // stale defaults (같은 "값 없이 저장" 실수를 방지).
              if (result) {
                setChatChangeApprovalRequired(result.changeApprovalRequired)
                setChatDeploymentApprovalRequired(result.deploymentApprovalRequired)
                setChatDomainApprovalRequired(result.domainApprovalRequired)
                setChatInfraApprovalRequired(result.infraApprovalRequired)
                setChatResultApprovalRequired(
                  result.resultApprovalRequired ? 'true' : 'false',
                )
              }
            }}
            disabled={loading['chat.settings.get']}
          >
            {loadingText('chat.settings.get', 'GET Chat Settings')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const key = 'chat.settings.update'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                updateChatSettings(t, projectId, {
                  changeApprovalRequired: chatChangeApprovalRequired,
                  deploymentApprovalRequired: chatDeploymentApprovalRequired,
                  domainApprovalRequired: chatDomainApprovalRequired,
                  infraApprovalRequired: chatInfraApprovalRequired,
                  resultApprovalRequired:
                    chatResultApprovalRequired === 'keep'
                      ? null
                      : chatResultApprovalRequired === 'true',
                }),
              )
              setChatSettings(result ?? null)
            }}
            disabled={loading['chat.settings.update']}
          >
            {loadingText('chat.settings.update', 'PATCH Chat Settings')}
          </button>
        </div>

        {chatSettings && (
          <p className="hint">
            현재 정책 — CODE: {String(chatSettings.changeApprovalRequired)} · DEPLOY:{' '}
            {String(chatSettings.deploymentApprovalRequired)} · DOMAIN_BIND:{' '}
            {String(chatSettings.domainApprovalRequired)} · INFRA_OPERATE:{' '}
            {String(chatSettings.infraApprovalRequired)} · RESULT:{' '}
            {String(chatSettings.resultApprovalRequired)}
          </p>
        )}

        <ResponseView
          label="Chat Settings Response"
          value={responses['chat.settings.get']}
        />
        <ResponseView
          label="Update Chat Settings Response"
          value={responses['chat.settings.update']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>6. 배포</h2>
            <p className="hint">공통 Project ID로 배포 요청, 버전 목록, 배포 후보, 버전 상세, 이력 및 로그를 조회합니다.</p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Deploy Target Type</span>
            <select
              value={deployTargetType}
              onChange={(event) => setDeployTargetType(event.target.value as DeployTargetType)}
            >
              <option value="LATEST">LATEST</option>
              <option value="VERSION">VERSION</option>
            </select>
          </label>
          <label className="field">
            <span>Version Name (VERSION 타입일 때 필수)</span>
            <input
              value={deployVersionName}
              onChange={(event) => setDeployVersionName(event.target.value)}
              placeholder="v1.0.0"
              disabled={deployTargetType === 'LATEST'}
            />
          </label>
          <label className="field">
            <span>Version ID</span>
            <input
              value={versionId}
              onChange={(event) => setVersionId(event.target.value)}
              placeholder="버전 목록 조회 후 선택하거나 직접 입력"
            />
          </label>
          <label className="field">
            <span>Deployment ID</span>
            <input
              value={deploymentId}
              onChange={(event) => setDeploymentId(event.target.value)}
              placeholder="배포 요청 후 자동 입력"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            onClick={async () => {
              const key = 'deployment.deploy'
              if (!requireFields(key, [['Project ID', projectId]])) return
              if (
                deployTargetType === 'VERSION' &&
                !requireFields(key, [['Version Name', deployVersionName]])
              ) {
                return
              }
              const result = await runAuthed(key, (t) =>
                deploy(t, projectId, {
                  deployTargetType,
                  versionName: deployTargetType === 'VERSION' ? deployVersionName.trim() : undefined,
                }),
              )
              if (result?.deploymentId) {
                setDeploymentId(String(result.deploymentId))
              }
            }}
            disabled={loading['deployment.deploy']}
          >
            {loadingText('deployment.deploy', 'POST Deploy')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'deployment.versions'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) => getVersions(t, projectId))
              if (!result) return
              setVersions(result)
              if (!versionId && result[0]) {
                setVersionId(String(result[0].versionId))
              }
            }}
            disabled={loading['deployment.versions']}
          >
            {loadingText('deployment.versions', 'GET Versions')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('deployment.candidates', [['Project ID', projectId]])) return
              void runAuthed('deployment.candidates', (t) =>
                getDeploymentCandidates(t, projectId),
              )
            }}
            disabled={loading['deployment.candidates']}
          >
            {loadingText('deployment.candidates', 'GET Candidates')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('deployment.version.detail', [['Version ID', versionId]])) return
              void runAuthed('deployment.version.detail', (t) =>
                getVersionDetail(t, versionId),
              )
            }}
            disabled={loading['deployment.version.detail']}
          >
            {loadingText('deployment.version.detail', 'GET Version Detail')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('deployment.histories', [['Project ID', projectId]])) return
              void runAuthed('deployment.histories', (t) =>
                getDeploymentHistories(t, projectId),
              )
            }}
            disabled={loading['deployment.histories']}
          >
            {loadingText('deployment.histories', 'GET Histories')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('deployment.status', [['Deployment ID', deploymentId]])) return
              void runAuthed('deployment.status', (t) =>
                getDeploymentStatus(t, deploymentId),
              )
            }}
            disabled={loading['deployment.status']}
          >
            {loadingText('deployment.status', 'GET Status')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('deployment.logs', [['Deployment ID', deploymentId]])) return
              void runAuthed('deployment.logs', (t) =>
                getDeploymentLogs(t, deploymentId),
              )
            }}
            disabled={loading['deployment.logs']}
          >
            {loadingText('deployment.logs', 'GET Logs')}
          </button>
        </div>

        {versions.length > 0 && (
          <div className="project-list">
            {versions.map((version) => (
              <button
                type="button"
                className={
                  String(version.versionId) === versionId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={version.versionId}
                onClick={() => setVersionId(String(version.versionId))}
              >
                <strong>{version.versionName}</strong>
                <span>
                  #{version.versionId} · {version.deployStatus} ·{' '}
                  {version.title} · {formatDate(version.mergedAt)}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView label="Deploy Response" value={responses['deployment.deploy']} />
        <ResponseView label="Histories Response" value={responses['deployment.histories']} />
        <ResponseView label="Status Response" value={responses['deployment.status']} />
        <ResponseView label="Logs Response" value={responses['deployment.logs']} />
        <ResponseView label="Versions Response" value={responses['deployment.versions']} />
        <ResponseView label="Candidates Response" value={responses['deployment.candidates']} />
        <ResponseView label="Version Detail Response" value={responses['deployment.version.detail']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>7. CloudConnection</h2>
            <p className="hint">AWS/GCP BYOC 연결을 등록하고 health 상태를 확인합니다.</p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Cloud Connection ID</span>
            <input
              value={cloudConnectionId}
              onChange={(event) => setCloudConnectionId(event.target.value)}
              placeholder="등록 후 자동 입력"
            />
          </label>
          <label className="field">
            <span>Provider</span>
            <select
              value={cloudProvider}
              onChange={(event) => {
                const provider = event.target.value as CloudProvider
                setCloudProvider(provider)
                setAwsCredentialType('ACCESS_KEY')
                setGcpCredentialType('SERVICE_ACCOUNT_KEY')
                setCloudRegion(
                  provider === 'AWS' ? 'ap-northeast-2' : 'asia-northeast3',
                )
                setCloudDisplayName(
                  provider === 'AWS'
                    ? 'AWS Seoul Account'
                    : 'GCP Seoul Project',
                )
              }}
            >
              <option value="AWS">AWS</option>
              <option value="GCP">GCP</option>
            </select>
          </label>
          <label className="field">
            <span>AWS 인증 방식</span>
            <select
              value={awsCredentialType}
              onChange={(event) =>
                setAwsCredentialType(event.target.value as AwsCredentialType)
              }
              disabled={cloudProvider !== 'AWS'}
            >
              <option value="ACCESS_KEY">Access Key</option>
              <option value="ROLE_ARN">Role ARN</option>
            </select>
          </label>
          <label className="field">
            <span>GCP 인증 방식</span>
            <select
              value={gcpCredentialType}
              onChange={(event) =>
                setGcpCredentialType(event.target.value as GcpCredentialType)
              }
              disabled={cloudProvider !== 'GCP'}
            >
              <option value="SERVICE_ACCOUNT_KEY">Service Account Key JSON</option>
              <option value="SERVICE_ACCOUNT_EMAIL">Service Account Email</option>
            </select>
          </label>
          <label className="field">
            <span>Display Name</span>
            <input
              value={cloudDisplayName}
              onChange={(event) => setCloudDisplayName(event.target.value)}
              placeholder="AWS Seoul Account"
            />
          </label>
          <label className="field">
            <span>Region</span>
            <input
              value={cloudRegion}
              onChange={(event) => setCloudRegion(event.target.value)}
              placeholder={
                cloudProvider === 'AWS' ? 'ap-northeast-2' : 'asia-northeast3'
              }
            />
          </label>
          <label className="field">
            <span>AWS Account ID</span>
            <input
              value={cloudAccountId}
              onChange={(event) => setCloudAccountId(event.target.value)}
              placeholder={
                awsCredentialType === 'ACCESS_KEY'
                  ? '선택 사항'
                  : '123456789012'
              }
              disabled={cloudProvider !== 'AWS'}
            />
          </label>
          <label className="field span-2">
            <span>AWS Role ARN</span>
            <input
              value={cloudRoleArn}
              onChange={(event) => setCloudRoleArn(event.target.value)}
              placeholder="arn:aws:iam::123456789012:role/QeployDeployRole"
              disabled={cloudProvider !== 'AWS' || awsCredentialType !== 'ROLE_ARN'}
            />
          </label>
          <label className="field">
            <span>AWS Access Key ID</span>
            <input
              value={awsAccessKeyId}
              onChange={(event) => setAwsAccessKeyId(event.target.value)}
              placeholder="AKIA..."
              disabled={cloudProvider !== 'AWS' || awsCredentialType !== 'ACCESS_KEY'}
            />
          </label>
          <label className="field">
            <span>AWS Secret Access Key</span>
            <input
              type="password"
              value={awsSecretAccessKey}
              onChange={(event) => setAwsSecretAccessKey(event.target.value)}
              placeholder="Secret access key"
              disabled={cloudProvider !== 'AWS' || awsCredentialType !== 'ACCESS_KEY'}
            />
          </label>
          <label className="field span-2">
            <span>AWS Session Token</span>
            <input
              type="password"
              value={awsSessionToken}
              onChange={(event) => setAwsSessionToken(event.target.value)}
              placeholder="임시 키(ASIA...)를 쓸 때만 입력"
              disabled={cloudProvider !== 'AWS' || awsCredentialType !== 'ACCESS_KEY'}
            />
          </label>
          <label className="field">
            <span>GCP Project ID</span>
            <input
              value={gcpProjectId}
              onChange={(event) => setGcpProjectId(event.target.value)}
              placeholder={
                gcpCredentialType === 'SERVICE_ACCOUNT_KEY'
                  ? 'JSON에서 자동 추출, 선택 사항'
                  : 'qeploy-user-project'
              }
              disabled={cloudProvider !== 'GCP'}
            />
          </label>
          <label className="field span-2">
            <span>Service Account Email</span>
            <input
              value={serviceAccountEmail}
              onChange={(event) => setServiceAccountEmail(event.target.value)}
              placeholder={
                gcpCredentialType === 'SERVICE_ACCOUNT_KEY'
                  ? 'JSON에서 자동 추출, 선택 사항'
                  : 'qeploy-deploy@qeploy-user-project.iam.gserviceaccount.com'
              }
              disabled={cloudProvider !== 'GCP'}
            />
          </label>
          <label className="field span-2">
            <span>Service Account Key JSON</span>
            <textarea
              rows={6}
              value={serviceAccountKeyJson}
              onChange={(event) => setServiceAccountKeyJson(event.target.value)}
              placeholder='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
              disabled={
                cloudProvider !== 'GCP' ||
                gcpCredentialType !== 'SERVICE_ACCOUNT_KEY'
              }
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const result = await runAuthed('cloud.list', (t) =>
                listCloudConnections(t),
              )
              if (!result) return
              setCloudConnections(result)
              if (!cloudConnectionId && result[0]) {
                setCloudConnectionId(String(result[0].cloudConnectionId))
              }
            }}
            disabled={loading['cloud.list']}
          >
            {loadingText('cloud.list', 'GET Cloud Connections')}
          </button>
          <button
            type="button"
            onClick={handleCreateCloudConnection}
            disabled={loading['cloud.create']}
          >
            {loadingText('cloud.create', 'POST Cloud Connection')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('cloud.detail', [
                  ['Cloud Connection ID', cloudConnectionId],
                ])
              ) {
                return
              }
              void runAuthed('cloud.detail', (t) =>
                getCloudConnection(t, cloudConnectionId),
              )
            }}
            disabled={loading['cloud.detail']}
          >
            {loadingText('cloud.detail', 'GET Cloud Connection')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (
                !requireFields('cloud.health', [
                  ['Cloud Connection ID', cloudConnectionId],
                ])
              ) {
                return
              }
              void runAuthed('cloud.health', (t) =>
                checkCloudConnectionHealth(t, cloudConnectionId),
              )
            }}
            disabled={loading['cloud.health']}
          >
            {loadingText('cloud.health', 'GET Cloud Health')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (
                !requireFields('cloud.delete', [
                  ['Cloud Connection ID', cloudConnectionId],
                ])
              ) {
                return
              }
              void runAuthed('cloud.delete', (t) =>
                deleteCloudConnection(t, cloudConnectionId),
              )
            }}
            disabled={loading['cloud.delete']}
          >
            {loadingText('cloud.delete', 'DELETE Cloud Connection')}
          </button>
        </div>

        {cloudConnections.length > 0 && (
          <div className="project-list">
            {cloudConnections.map((connection) => (
              <button
                type="button"
                className={
                  String(connection.cloudConnectionId) === cloudConnectionId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={connection.cloudConnectionId}
                onClick={() =>
                  setCloudConnectionId(String(connection.cloudConnectionId))
                }
              >
                <strong>{connection.displayName}</strong>
                <span>
                  #{connection.cloudConnectionId} · {connection.provider} ·{' '}
                  {connection.region} · {connection.status}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView label="Cloud Connections Response" value={responses['cloud.list']} />
        <ResponseView label="Create Cloud Connection Response" value={responses['cloud.create']} />
        <ResponseView label="Cloud Connection Detail Response" value={responses['cloud.detail']} />
        <ResponseView label="Cloud Health Response" value={responses['cloud.health']} />
        <ResponseView label="Delete Cloud Connection Response" value={responses['cloud.delete']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>8. DomainBinding</h2>
            <p className="hint">
              공통 Project ID와 Domain ID로 도메인 검색, 연결, DNS 가이드, 검증을 테스트합니다.
              연결/해제는 Agent task로 비동기 접수(202)되므로, taskId는 자동으로 10번 Agent
              Task ID에 채워집니다 — 완료 후 "GET Project Domains"를 다시 눌러 domainId를
              확인하세요.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Search Keyword</span>
            <input
              value={domainSearchKeyword}
              onChange={(event) => setDomainSearchKeyword(event.target.value)}
              placeholder="myproject"
            />
          </label>
          <label className="field">
            <span>Domain ID</span>
            <input
              value={domainId}
              onChange={(event) => setDomainId(event.target.value)}
              placeholder="taskId 완료 후 GET Project Domains로 확인"
            />
          </label>
          <label className="field">
            <span>Domain Type</span>
            <select
              value={domainType}
              onChange={(event) => setDomainType(event.target.value as DomainType)}
            >
              <option value="managed_subdomain">managed_subdomain</option>
              <option value="custom_domain">custom_domain</option>
            </select>
          </label>
          <label className="field">
            <span>Verification Method</span>
            <select
              value={verificationMethod}
              onChange={(event) =>
                setVerificationMethod(event.target.value as VerificationMethod)
              }
              disabled={domainType === 'managed_subdomain'}
            >
              <option value="CNAME">CNAME</option>
              <option value="A">A</option>
            </select>
          </label>
          <label className="field">
            <span>Managed Label</span>
            <input
              value={domainLabel}
              onChange={(event) => setDomainLabel(event.target.value)}
              placeholder="myproject"
              disabled={domainType !== 'managed_subdomain'}
            />
          </label>
          <label className="field">
            <span>Custom Hostname</span>
            <input
              value={customHostname}
              onChange={(event) => setCustomHostname(event.target.value)}
              placeholder="www.example.com"
              disabled={domainType !== 'custom_domain'}
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'domain.search'
              if (!requireFields(key, [['Search Keyword', domainSearchKeyword]])) {
                return
              }
              const result = await runAuthed(key, (t) =>
                searchDomains(t, domainSearchKeyword),
              )
              if (!result) return
              setDomainLabel((current) => current || result.keyword)
            }}
            disabled={loading['domain.search']}
          >
            {loadingText('domain.search', 'GET Domain Search')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'domain.list'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                listProjectDomains(t, projectId),
              )
              if (!result) return
              setDomains(result)
              if (!domainId && result[0]) {
                setDomainId(String(result[0].domainId))
              }
            }}
            disabled={loading['domain.list']}
          >
            {loadingText('domain.list', 'GET Project Domains')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const key = 'domain.bind'
              if (!requireFields(key, [['Project ID', projectId]])) return
              if (
                domainType === 'managed_subdomain' &&
                !requireFields(key, [['Managed Label', domainLabel]])
              ) {
                return
              }
              if (
                domainType === 'custom_domain' &&
                !requireFields(key, [['Custom Hostname', customHostname]])
              ) {
                return
              }
              const result = await runAuthed(key, (t) =>
                bindDomain(t, projectId, {
                  type: domainType,
                  label:
                    domainType === 'managed_subdomain'
                      ? domainLabel.trim()
                      : undefined,
                  hostname:
                    domainType === 'custom_domain'
                      ? customHostname.trim()
                      : undefined,
                  verificationMethod:
                    domainType === 'custom_domain'
                      ? verificationMethod
                      : undefined,
                }),
              )
              // NOTE: this is an async submission (HTTP 202) — the response carries a
              // `taskId`, not a `domainId`. The domain record only exists once the
              // Agent task finishes, so we hand the taskId to the shared Agent Task ID
              // field (section 9) for polling, then the operator re-runs
              // "GET Project Domains" below to pick up the resulting domainId.
              if (result?.taskId) {
                setAgentTaskId(result.taskId)
              }
            }}
            disabled={loading['domain.bind']}
          >
            {loadingText('domain.bind', 'POST Bind Domain')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('domain.detail', [['Domain ID', domainId]])) return
              void runAuthed('domain.detail', (t) => getDomain(t, domainId))
            }}
            disabled={loading['domain.detail']}
          >
            {loadingText('domain.detail', 'GET Domain')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('domain.guide', [['Domain ID', domainId]])) return
              void runAuthed('domain.guide', (t) =>
                getVerificationGuide(t, domainId),
              )
            }}
            disabled={loading['domain.guide']}
          >
            {loadingText('domain.guide', 'GET Verification Guide')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (!requireFields('domain.check', [['Domain ID', domainId]])) return
              void runAuthed('domain.check', (t) =>
                checkVerification(t, domainId),
              )
            }}
            disabled={loading['domain.check']}
          >
            {loadingText('domain.check', 'POST Verification Check')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={async () => {
              if (!requireFields('domain.delete', [['Domain ID', domainId]])) return
              // Also async (HTTP 202 + taskId) — same tracking approach as bindDomain.
              const result = await runAuthed('domain.delete', (t) =>
                deleteDomain(t, domainId),
              )
              if (result?.taskId) {
                setAgentTaskId(result.taskId)
              }
            }}
            disabled={loading['domain.delete']}
          >
            {loadingText('domain.delete', 'DELETE Domain')}
          </button>
        </div>

        {domains.length > 0 && (
          <div className="project-list">
            {domains.map((domain) => (
              <button
                type="button"
                className={
                  String(domain.domainId) === domainId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={domain.domainId}
                onClick={() => setDomainId(String(domain.domainId))}
              >
                <strong>{domain.hostname}</strong>
                <span>
                  #{domain.domainId} · {domain.type} · {domain.status}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView label="Domain Search Response" value={responses['domain.search']} />
        <ResponseView label="Project Domains Response" value={responses['domain.list']} />
        <ResponseView label="Bind Domain Response" value={responses['domain.bind']} />
        <ResponseView label="Domain Detail Response" value={responses['domain.detail']} />
        <ResponseView label="Verification Guide Response" value={responses['domain.guide']} />
        <ResponseView label="Verification Check Response" value={responses['domain.check']} />
        <ResponseView label="Delete Domain Response" value={responses['domain.delete']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>9. Environment</h2>
            <p className="hint">
              공통 Project ID로 프로젝트 환경변수/Secrets를 관리합니다. secret=true로 만든
              변수는 어떤 응답에서도 평문이 노출되지 않으며(항상 value: null), 목록에서
              "설정됨(숨김)"으로 표시됩니다. secret은 false→true로만 바꿀 수 있고
              true→false로 되돌리면 400이 반환됩니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Environment Variable ID</span>
            <input
              value={environmentVariableId}
              onChange={(event) => setEnvironmentVariableId(event.target.value)}
              placeholder="생성/목록에서 자동 입력"
            />
          </label>
          <label className="field">
            <span>Scope</span>
            <select
              value={environmentScope}
              onChange={(event) =>
                setEnvironmentScope(event.target.value as EnvironmentScope | '')
              }
            >
              <option value="">(전체 — 목록 조회 전용)</option>
              <option value="PREVIEW">PREVIEW</option>
              <option value="PRODUCTION">PRODUCTION</option>
            </select>
          </label>
          <label className="field">
            <span>Key</span>
            <input
              value={environmentKey}
              onChange={(event) => setEnvironmentKey(event.target.value)}
              placeholder="API_BASE_URL"
            />
          </label>
          <label className="field">
            <span>Value</span>
            <input
              value={environmentValue}
              onChange={(event) => setEnvironmentValue(event.target.value)}
              placeholder="https://api.example.com"
            />
          </label>
          <label className="field">
            <span>Secret</span>
            <input
              type="checkbox"
              checked={environmentSecret}
              onChange={(event) => setEnvironmentSecret(event.target.checked)}
            />
          </label>
          <label className="field">
            <span>Update Value (비우면 값 유지)</span>
            <input
              value={environmentUpdateValue}
              onChange={(event) => setEnvironmentUpdateValue(event.target.value)}
              placeholder="비우면 PATCH body에서 생략"
            />
          </label>
          <label className="field">
            <span>Update Secret (체크 시 true로 전송)</span>
            <input
              type="checkbox"
              checked={environmentUpdateSecret}
              onChange={(event) => setEnvironmentUpdateSecret(event.target.checked)}
            />
          </label>
          <label className="field">
            <span>History Limit</span>
            <input
              value={environmentHistoryLimit}
              onChange={(event) => setEnvironmentHistoryLimit(event.target.value)}
              placeholder="기본 50, 최대 200"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'env.list'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                getEnvironmentVariables(t, projectId, environmentScope),
              )
              if (!result) return
              setEnvironmentVariables(result)
              if (!environmentVariableId && result[0]) {
                setEnvironmentVariableId(String(result[0].environmentVariableId))
              }
            }}
            disabled={loading['env.list']}
          >
            {loadingText('env.list', 'GET Variables')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const key = 'env.create'
              if (
                !requireFields(key, [
                  ['Project ID', projectId],
                  ['Key', environmentKey],
                  ['Scope', environmentScope],
                ])
              ) {
                return
              }
              const result = await runAuthed(key, (t) =>
                createEnvironmentVariable(t, projectId, {
                  key: environmentKey.trim(),
                  value: environmentValue,
                  // `environmentScope` is validated non-blank by requireFields above,
                  // so this cast is safe (the empty-string option is filter-only).
                  scope: environmentScope as EnvironmentScope,
                  secret: environmentSecret,
                }),
              )
              if (result?.environmentVariableId) {
                setEnvironmentVariableId(String(result.environmentVariableId))
              }
            }}
            disabled={loading['env.create']}
          >
            {loadingText('env.create', 'POST Create Variable')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'env.update'
              if (
                !requireFields(key, [
                  ['Project ID', projectId],
                  ['Environment Variable ID', environmentVariableId],
                ])
              ) {
                return
              }
              void runAuthed(key, (t) =>
                updateEnvironmentVariable(t, projectId, environmentVariableId, {
                  // Omit `value` entirely when the field is blank, so an untouched
                  // input means "keep current value" rather than "set it to ''".
                  ...(environmentUpdateValue
                    ? { value: environmentUpdateValue }
                    : {}),
                  secret: environmentUpdateSecret,
                }),
              )
            }}
            disabled={loading['env.update']}
          >
            {loadingText('env.update', 'PATCH Update Variable')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              const key = 'env.delete'
              if (
                !requireFields(key, [
                  ['Project ID', projectId],
                  ['Environment Variable ID', environmentVariableId],
                ])
              ) {
                return
              }
              void runAuthed(key, (t) =>
                deleteEnvironmentVariable(t, projectId, environmentVariableId),
              )
            }}
            disabled={loading['env.delete']}
          >
            {loadingText('env.delete', 'DELETE Variable')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'env.history'
              if (!requireFields(key, [['Project ID', projectId]])) return
              void runAuthed(key, (t) =>
                getEnvironmentVariableHistory(t, projectId, environmentHistoryLimit),
              )
            }}
            disabled={loading['env.history']}
          >
            {loadingText('env.history', 'GET Variable History')}
          </button>
        </div>

        {environmentVariables.length > 0 && (
          <div className="project-list">
            {environmentVariables.map((variable) => (
              <button
                type="button"
                className={
                  String(variable.environmentVariableId) === environmentVariableId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={variable.environmentVariableId}
                onClick={() =>
                  setEnvironmentVariableId(String(variable.environmentVariableId))
                }
              >
                <strong>
                  {variable.scope} · {variable.key}
                </strong>
                <span>
                  #{variable.environmentVariableId} ·{' '}
                  {variable.secret ? '설정됨(숨김)' : variable.value}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView label="Variables Response" value={responses['env.list']} />
        <ResponseView label="Create Variable Response" value={responses['env.create']} />
        <ResponseView label="Update Variable Response" value={responses['env.update']} />
        <ResponseView label="Delete Variable Response" value={responses['env.delete']} />
        <ResponseView label="Variable History Response" value={responses['env.history']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>10. Agent</h2>
            <p className="hint">
              자연어 요청을 제출하면 taskId를 받아 폴링으로 상태를 확인합니다.
              WAITING_INPUT이면 질문에 응답하세요. 전체 흐름은 계획 승인(WAITING_APPROVAL,
              5번 Chat 설정에 따라) → 실행(RUNNING) → 결과 승인(WAITING_RESULT_APPROVAL,
              #56 — resultApprovalRequired가 true일 때만) → git 반영(main merge) 순입니다.
              WAITING_RESULT_APPROVAL은 CODE 스텝이 끝난 뒤에만 나타나며, 승인/거부
              전까지는 폴링해도 상태가 바뀌지 않습니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field span-2">
            <span>요청 내용 (content)</span>
            <textarea
              rows={3}
              value={agentContent}
              onChange={(event) => setAgentContent(event.target.value)}
              placeholder="React로 투두 앱을 만들고 GitHub Pages에 배포해줘"
            />
          </label>
          <label className="field">
            <span>AI Provider</span>
            <select
              value={agentProvider}
              onChange={(event) => setAgentProvider(event.target.value as AiProvider)}
            >
              <option value="ANTHROPIC">ANTHROPIC (Claude)</option>
              <option value="OPENAI">OPENAI (GPT)</option>
              <option value="GLM">GLM</option>
            </select>
          </label>
          <label className="field">
            <span>Task ID</span>
            <input
              value={agentTaskId}
              onChange={(event) => setAgentTaskId(event.target.value)}
              placeholder="요청 제출 후 자동 입력"
            />
          </label>
          <label className="field span-2">
            <span>사용자 입력값 (WAITING_INPUT 상태일 때)</span>
            <input
              value={agentInputValue}
              onChange={(event) => setAgentInputValue(event.target.value)}
              placeholder="에이전트 질문에 대한 응답. 예: my-react-app"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            onClick={async () => {
              const key = 'agent.decision'
              if (!requireFields(key, [['요청 내용', agentContent]])) return
              const result = await runAuthed(key, (t) =>
                submitDecision(t, {
                  content: agentContent.trim(),
                  aiProvider: agentProvider,
                  projectId: projectId ? Number(projectId) : null,
                }),
              )
              if (result?.taskId) {
                setAgentTaskId(result.taskId)
              }
            }}
            disabled={loading['agent.decision']}
          >
            {loadingText('agent.decision', 'POST Decision')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'agent.status'
              if (!requireFields(key, [['Task ID', agentTaskId]])) return
              const result = await runAuthed(key, (t) => getTaskStatus(t, agentTaskId))
              setAgentTaskStatus(result ?? null)
            }}
            disabled={loading['agent.status']}
          >
            {loadingText('agent.status', 'GET Task Status')}
          </button>
          <button
            type="button"
            onClick={() => {
              const key = 'agent.input'
              if (
                !requireFields(key, [
                  ['Task ID', agentTaskId],
                  ['입력값', agentInputValue],
                ])
              ) {
                return
              }
              void runAuthed(key, (t) =>
                submitTaskInput(t, agentTaskId, { value: agentInputValue.trim() }),
              )
            }}
            disabled={loading['agent.input']}
          >
            {loadingText('agent.input', 'POST Task Input')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => void runAuthed('agent.session.close', (t) => closeAgentSession(t))}
            disabled={loading['agent.session.close']}
          >
            {loadingText('agent.session.close', 'DELETE Session')}
          </button>
        </div>

        {agentTaskStatus?.pendingApprovalId != null && (
          <p className="hint">
            결과 승인 필요 — pendingApprovalId #{agentTaskStatus.pendingApprovalId}
            {agentTaskStatus.status === 'WAITING_RESULT_APPROVAL'
              ? ' (RESULT 승인, CODE 스텝 완료 직후 자동 생성)'
              : ' (이 승인이 처리되기 전까지 retryable은 항상 false입니다)'}
            . 이 콘솔에는 Approval 처리 화면이 없으므로{' '}
            <code>
              POST /approvals/{agentTaskStatus.pendingApprovalId}/approve
            </code>{' '}
            (또는 <code>/reject</code>)를 Swagger 등으로 직접 호출하세요. approve하면
            RESULT 승인은 main 반영 후 태스크가 재개되고, 다른 유형은 승인 자체가
            재실행을 트리거합니다.
          </p>
        )}

        <ResponseView label="Decision Response" value={responses['agent.decision']} />
        <ResponseView label="Task Status Response" value={responses['agent.status']} />
        <ResponseView label="Task Input Response" value={responses['agent.input']} />
        <ResponseView label="Close Session Response" value={responses['agent.session.close']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>11. Repository Settings</h2>
            <p className="hint">
              공통 Project ID로 저장소 연결 설정을 조회/해제합니다. 저장소가 연결되지
              않은 프로젝트도 200으로 응답하며 connected: false로 표시됩니다. DELETE는
              연결 정보만 제거하며 GitHub 저장소·워크플로·Pages는 삭제되지 않습니다.
            </p>
          </div>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'repo.settings'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                getRepositorySettings(t, projectId),
              )
              setRepositorySettings(result ?? null)
            }}
            disabled={loading['repo.settings']}
          >
            {loadingText('repo.settings', 'GET Repository Settings')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              const key = 'repo.disconnect'
              if (!requireFields(key, [['Project ID', projectId]])) return
              void runAuthed(key, (t) =>
                disconnectProjectRepository(t, projectId),
              )
            }}
            disabled={loading['repo.disconnect']}
          >
            {loadingText('repo.disconnect', 'DELETE Repository (연결 해제)')}
          </button>
        </div>

        {repositorySettings && !repositorySettings.connected && (
          <p className="hint">
            이 프로젝트는 연결된 GitHub 저장소가 없습니다. 3번 섹션에서 저장소를
            연결해 보세요.
          </p>
        )}

        <ResponseView
          label="Repository Settings Response"
          value={responses['repo.settings']}
        />
        <ResponseView
          label="Disconnect Repository Response"
          value={responses['repo.disconnect']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>12. Preview 운영</h2>
            <p className="hint">
              Preview 세션은 별도 생성 API가 없습니다 — Agent CODE 스텝이 내부적으로
              만든 세션 ID를 taskId/DB에서 확인해 아래에 붙여넣으세요. status 조회는
              Docker stats 샘플링 때문에 p95 약 1.5초가 걸리므로 5초 이상 주기로
              폴링하는 것을 권장합니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field span-2">
            <span>Preview Session ID</span>
            <input
              value={previewSessionId}
              onChange={(event) => setPreviewSessionId(event.target.value)}
              placeholder="Agent task의 previewUrl / DB에서 확인"
            />
          </label>
          <label className="field">
            <span>Log Tail</span>
            <input
              value={previewTail}
              onChange={(event) => setPreviewTail(event.target.value)}
              placeholder="기본 200, [1, 2000]로 clamp"
            />
          </label>
          <label className="field">
            <span>Log Since Seconds</span>
            <input
              value={previewSinceSeconds}
              onChange={(event) => setPreviewSinceSeconds(event.target.value)}
              placeholder="최근 N초. 예: 300"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'preview.status'
              if (!requireFields(key, [['Preview Session ID', previewSessionId]])) {
                return
              }
              const result = await runAuthed(key, (t) =>
                getPreviewSessionStatus(t, previewSessionId),
              )
              setPreviewStatus(result ?? null)
            }}
            disabled={loading['preview.status']}
          >
            {loadingText('preview.status', 'GET Container Status')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'preview.logs'
              if (!requireFields(key, [['Preview Session ID', previewSessionId]])) {
                return
              }
              void runAuthed(key, (t) =>
                getPreviewSessionLogs(
                  t,
                  previewSessionId,
                  previewTail,
                  previewSinceSeconds,
                ),
              )
            }}
            disabled={loading['preview.logs']}
          >
            {loadingText('preview.logs', 'GET Container Logs')}
          </button>
        </div>

        {previewStatus && (
          <p className="hint">
            리소스 사용량:{' '}
            {previewStatus.resources
              ? `메모리 ${previewStatus.resources.memoryUsagePercent}% · CPU ${previewStatus.resources.cpuPercent}%`
              : '수집 실패 (컨테이너 미실행이거나 stats 조회가 3초를 초과함 — 정상적으로 발생할 수 있는 상태입니다)'}
          </p>
        )}

        <ResponseView
          label="Container Status Response"
          value={responses['preview.status']}
        />
        <ResponseView label="Container Logs Response" value={responses['preview.logs']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>13. 배포 실패 복구</h2>
            <p className="hint">
              6번 배포 섹션의 공통 Deployment ID로 실패(FAILED)한 배포를 재시도하거나
              원인을 분석합니다. 신규 분석은 GitHub Actions 로그 수집 + LLM 호출로 약
              15~30초가 걸릴 수 있습니다 — 버튼이 "요청 중..."으로 바뀐 동안 정상
              대기 중인 것이니 새로고침하지 마세요. 대상이 FAILED가 아니면 409가
              반환됩니다.
            </p>
          </div>
        </div>

        <div className="button-grid">
          <button
            type="button"
            onClick={async () => {
              const key = 'deployment.retry'
              if (!requireFields(key, [['Deployment ID', deploymentId]])) return
              const result = await runAuthed(key, (t) =>
                retryDeployment(t, deploymentId),
              )
              // Retry creates a brand new history row — hand its id to the shared
              // Deployment ID field so GET Status/Logs above immediately track it
              // instead of the old (still-FAILED) one.
              if (result?.deploymentId) {
                setDeploymentId(String(result.deploymentId))
              }
            }}
            disabled={loading['deployment.retry']}
          >
            {loadingText('deployment.retry', 'POST Retry Deployment')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'deployment.failureAnalysis.run'
              if (!requireFields(key, [['Deployment ID', deploymentId]])) return
              void runAuthed(key, (t) =>
                analyzeDeploymentFailure(t, deploymentId),
              )
            }}
            disabled={loading['deployment.failureAnalysis.run']}
          >
            {loadingText(
              'deployment.failureAnalysis.run',
              'POST Analyze Failure (15~30초)',
            )}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'deployment.failureAnalysis.get'
              if (!requireFields(key, [['Deployment ID', deploymentId]])) return
              void runAuthed(key, (t) =>
                getDeploymentFailureAnalysis(t, deploymentId),
              )
            }}
            disabled={loading['deployment.failureAnalysis.get']}
          >
            {loadingText('deployment.failureAnalysis.get', 'GET Failure Analysis')}
          </button>
        </div>

        <ResponseView label="Retry Response" value={responses['deployment.retry']} />
        <ResponseView
          label="Analyze Failure Response"
          value={responses['deployment.failureAnalysis.run']}
        />
        <ResponseView
          label="Get Failure Analysis Response"
          value={responses['deployment.failureAnalysis.get']}
        />
        {responses['deployment.failureAnalysis.get']?.startsWith('ERROR') && (
          <p className="hint">
            404라면 아직 분석을 실행한 적이 없다는 뜻입니다 — 위의 "POST Analyze
            Failure"를 먼저 호출하세요.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>14. 인프라 설정</h2>
            <p className="hint">
              공통 Project ID로 배포 아키텍처/컴퓨팅 티어/스토리지/네트워크 4개 설정을
              저장·조회합니다. CONNECTED 클라우드 연결이 선택되어 있지 않으면(7번
              CloudConnection 참고) configurable: false로 응답하며 PUT은 409가
              됩니다. Chat 설정의 infraApprovalRequired가 true(기본값)이면 PUT은
              즉시 적용되지 않고 <strong>승인 대기(pendingChange)</strong>로 반환됩니다
              — 승인/거부는 이 콘솔에 없는 Approval API(
              <code>POST /approvals/{'{approvalId}'}/approve|reject</code>, 유형
              INFRA_OPERATION)로 별도 처리해야 합니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Deployment Architecture</span>
            <select
              value={infraArchitecture}
              onChange={(event) =>
                setInfraArchitecture(event.target.value as DeploymentArchitecture)
              }
            >
              <option value="SERVER">SERVER</option>
              <option value="CONTAINER">CONTAINER</option>
              <option value="SERVERLESS">SERVERLESS</option>
            </select>
          </label>
          <label className="field">
            <span>Compute Tier</span>
            <select
              value={infraComputeTier}
              onChange={(event) =>
                setInfraComputeTier(event.target.value as ComputeTier)
              }
            >
              <option value="MICRO">MICRO</option>
              <option value="SMALL">SMALL</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LARGE">LARGE</option>
            </select>
          </label>
          <label className="field">
            <span>Storage Type</span>
            <select
              value={infraStorageType}
              onChange={(event) =>
                setInfraStorageType(event.target.value as StorageType)
              }
            >
              <option value="NONE">NONE</option>
              <option value="OBJECT_STORAGE">OBJECT_STORAGE</option>
            </select>
          </label>
          <label className="field">
            <span>Network Access</span>
            <select
              value={infraNetworkAccess}
              onChange={(event) =>
                setInfraNetworkAccess(event.target.value as NetworkAccess)
              }
            >
              <option value="PUBLIC">PUBLIC</option>
              <option value="PRIVATE">PRIVATE</option>
            </select>
          </label>
          <label className="field">
            <span>History Limit</span>
            <input
              value={infraHistoryLimit}
              onChange={(event) => setInfraHistoryLimit(event.target.value)}
              placeholder="기본 50, 최대 200"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'infra.get'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                getInfrastructureConfiguration(t, projectId),
              )
              setInfraConfiguration(result ?? null)
            }}
            disabled={loading['infra.get']}
          >
            {loadingText('infra.get', 'GET Configuration')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const key = 'infra.update'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                updateInfrastructureConfiguration(t, projectId, {
                  deploymentArchitecture: infraArchitecture,
                  computeTier: infraComputeTier,
                  storageType: infraStorageType,
                  networkAccess: infraNetworkAccess,
                }),
              )
              setInfraConfiguration(result ?? null)
            }}
            disabled={loading['infra.update']}
          >
            {loadingText('infra.update', 'PUT Save Configuration')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'infra.history'
              if (!requireFields(key, [['Project ID', projectId]])) return
              void runAuthed(key, (t) =>
                getInfrastructureConfigurationHistory(t, projectId, infraHistoryLimit),
              )
            }}
            disabled={loading['infra.history']}
          >
            {loadingText('infra.history', 'GET Configuration History')}
          </button>
        </div>

        {infraConfiguration && !infraConfiguration.configurable && (
          <p className="hint">
            configurable: false — CONNECTED 상태의 클라우드 연결이 선택되어 있지
            않습니다. 7번 CloudConnection 섹션에서 연결을 등록/검증한 뒤 기존
            "PUT /settings/infrastructure" (cloudConnectionId 선택) API로 먼저
            선택해야 이 화면의 저장이 가능합니다.
          </p>
        )}
        {infraConfiguration?.pendingChange && (
          <p className="hint">
            승인 대기 중인 변경이 있습니다 (changeId #
            {infraConfiguration.pendingChange.changeId}, approvalId #
            {infraConfiguration.pendingChange.approvalId}) — 승인/거부가 결정되기
            전까지 현재 적용된 설정(settings)은 바뀌지 않습니다.
          </p>
        )}

        <ResponseView label="Configuration Response" value={responses['infra.get']} />
        <ResponseView
          label="Update Configuration Response"
          value={responses['infra.update']}
        />
        <ResponseView
          label="Configuration History Response"
          value={responses['infra.history']}
        />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>15. Cost &amp; Budget</h2>
            <p className="hint">
              공통 Project ID로 월 예상 비용(정적 가격표 기반 추정치, 실시간 클라우드
              요금 아님)과 예산을 조회·설정·해제합니다. 비용은 매 요청마다 온더플라이로
              계산되며 저장되지 않습니다. 예산은 14번 인프라 설정과 무관하게 먼저
              설정할 수 있습니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Monthly Budget Amount (USD)</span>
            <input
              value={costBudgetAmount}
              onChange={(event) => setCostBudgetAmount(event.target.value)}
              placeholder="50.00"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'cost.get'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) => getCostBudget(t, projectId))
              setCostBudget(result ?? null)
            }}
            disabled={loading['cost.get']}
          >
            {loadingText('cost.get', 'GET Cost & Budget')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const key = 'cost.update'
              if (
                !requireFields(key, [
                  ['Project ID', projectId],
                  ['Monthly Budget Amount', costBudgetAmount],
                ])
              ) {
                return
              }
              const result = await runAuthed(key, (t) =>
                updateCostBudget(t, projectId, {
                  monthlyBudgetAmount: Number(costBudgetAmount),
                  currency: 'USD',
                }),
              )
              setCostBudget(result ?? null)
            }}
            disabled={loading['cost.update']}
          >
            {loadingText('cost.update', 'PUT Save Budget')}
          </button>
          <button
            type="button"
            className="danger"
            onClick={async () => {
              const key = 'cost.delete'
              if (!requireFields(key, [['Project ID', projectId]])) return
              await runAuthed(key, (t) => deleteCostBudget(t, projectId))
              setCostBudget(null)
            }}
            disabled={loading['cost.delete']}
          >
            {loadingText('cost.delete', 'DELETE Budget (해제)')}
          </button>
        </div>

        {costBudget && !costBudget.costAvailable && (
          <p className="hint">
            costAvailable: false — 인프라 설정이 필요합니다. 14번 인프라 설정
            섹션에서 구성을 저장하고, CONNECTED 클라우드 연결이 선택되어 있는지(7번
            CloudConnection) 확인하세요. 예산 자체는 인프라 설정 없이도 저장할 수
            있습니다.
          </p>
        )}
        {costBudget && (
          <p className={costBudget.budgetStatus === 'OVER_BUDGET' ? 'status error' : 'status'}>
            budgetStatus: {costBudget.budgetStatus}
            {costBudget.budgetUsagePercent !== null &&
              ` · 사용률 ${costBudget.budgetUsagePercent}%`}
          </p>
        )}

        <ResponseView label="Cost & Budget Response" value={responses['cost.get']} />
        <ResponseView label="Update Budget Response" value={responses['cost.update']} />
        <ResponseView label="Delete Budget Response" value={responses['cost.delete']} />
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>16. Change (결과 승인)</h2>
            <p className="hint">
              Agent CODE 작업 1건마다 생성되는 코드 변경 결과(Change)를 읽기 전용으로
              조회합니다. #56 결과 승인 2단계 흐름 전체는 계획 승인(5번 Chat 설정의
              changeApprovalRequired) → 실행(CODE 스텝, 10번 Agent) → 결과 승인(RESULT,
              resultApprovalRequired가 true일 때만 — WAITING_RESULT_APPROVAL에서 대기) →
              git 반영(main merge, 이 화면의 status가 MERGED로 바뀜) 순입니다. status는
              PREVIEW_READY(아직 main 미반영) → MERGED(반영 완료) 또는 REJECTED(반영
              거부, preview에만 잔존)로 전이하며, resultApprovalRequired가 false인
              프로젝트는 게이트 없이 곧장 MERGED/DEPLOYED로 넘어갑니다.
            </p>
          </div>
        </div>

        <div className="fields-grid">
          <label className="field">
            <span>Change ID</span>
            <input
              value={changeId}
              onChange={(event) => setChangeId(event.target.value)}
              placeholder="목록 조회 후 선택 또는 직접 입력"
            />
          </label>
        </div>

        <div className="button-grid">
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              const key = 'change.list'
              if (!requireFields(key, [['Project ID', projectId]])) return
              const result = await runAuthed(key, (t) =>
                listProjectChanges(t, projectId),
              )
              if (!result) return
              setChanges(result)
              if (!changeId && result[0]) {
                setChangeId(String(result[0].changeId))
              }
            }}
            disabled={loading['change.list']}
          >
            {loadingText('change.list', 'GET Project Changes')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'change.get'
              if (!requireFields(key, [['Change ID', changeId]])) return
              void runAuthed(key, (t) => getChange(t, changeId))
            }}
            disabled={loading['change.get']}
          >
            {loadingText('change.get', 'GET Change')}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const key = 'change.diff'
              if (!requireFields(key, [['Change ID', changeId]])) return
              void runAuthed(key, (t) => getChangeDiff(t, changeId))
            }}
            disabled={loading['change.diff']}
          >
            {loadingText('change.diff', 'GET Change Diff')}
          </button>
        </div>

        {changes.length > 0 && (
          <div className="project-list">
            {changes.map((change) => (
              <button
                type="button"
                className={
                  String(change.changeId) === changeId
                    ? 'project-item selected'
                    : 'project-item'
                }
                key={change.changeId}
                onClick={() => setChangeId(String(change.changeId))}
              >
                <strong>{change.summary}</strong>
                <span>
                  #{change.changeId} · {change.status}
                  {change.prNumber != null ? ` · PR #${change.prNumber}` : ''}
                </span>
              </button>
            ))}
          </div>
        )}

        <ResponseView label="Project Changes Response" value={responses['change.list']} />
        <ResponseView label="Change Detail Response" value={responses['change.get']} />
        <ResponseView label="Change Diff Response" value={responses['change.diff']} />
      </section>
    </div>
  )
}
