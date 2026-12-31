import { useEffect, useState } from "react";
import {
  Check,
  Cpu,
  Gauge,
  KeyRound,
  Laptop,
  Lock,
  Server,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { DEFAULT_LOCAL_API_URL, getHealth, updateSettings } from "../api/client";
import type {
  AnalysisProfile,
  ConnectionConfig,
  DeviceMode,
  HealthResponse,
  LLMProvider,
  ProcessingMode,
  PublicSettings,
} from "../api/types";
import { useI18n } from "../i18n/I18nContext";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthResponse | null;
  healthError: boolean;
  settings: PublicSettings | null;
  connection: ConnectionConfig;
  autoFollow: boolean;
  selectedSongId: string | null;
  onToggleAutoFollow: (next: boolean) => void;
  onConnectionChange: (next: ConnectionConfig) => void;
  onSettingsUpdated: (next: PublicSettings) => void;
  onDeleteSong: (songId: string) => void;
}

export function SettingsModal({
  open,
  onClose,
  health,
  healthError,
  settings,
  connection,
  autoFollow,
  selectedSongId,
  onToggleAutoFollow,
  onConnectionChange,
  onSettingsUpdated,
  onDeleteSong,
}: SettingsModalProps) {
  const { t } = useI18n();

  // Connection draft state (local vs remote)
  const [modeDraft, setModeDraft] = useState<ProcessingMode>(connection.mode);
  const [remoteUrlDraft, setRemoteUrlDraft] = useState(connection.remoteUrl);
  const [testingConn, setTestingConn] = useState(false);
  const [connTestResult, setConnTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Backend settings draft state
  const [profileDraft, setProfileDraft] = useState<AnalysisProfile>(
    settings?.analysis_profile ?? "max",
  );
  const [deviceDraft, setDeviceDraft] = useState<DeviceMode>(settings?.device ?? "auto");
  const [providerDraft, setProviderDraft] = useState<LLMProvider>(
    settings?.llm_provider ?? "gemini",
  );
  const [modelDraft, setModelDraft] = useState<string>(settings?.llm_model ?? "gemini-3.8-flash");
  const [baseUrlDraft, setBaseUrlDraft] = useState<string>(settings?.llm_base_url ?? "");
  const [apiKeyDraft, setApiKeyDraft] = useState("");

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Sync drafts whenever modal opens or settings/connection update
  useEffect(() => {
    if (!open) {
      setConfirmingDelete(false);
      setApiKeyDraft("");
      setFeedback(null);
      setConnTestResult(null);
      return;
    }
    setModeDraft(connection.mode);
    setRemoteUrlDraft(connection.remoteUrl);
  }, [open, connection]);

  useEffect(() => {
    if (!settings) return;
    setProfileDraft(settings.analysis_profile);
    setDeviceDraft(settings.device);
    setProviderDraft(settings.llm_provider);
    setModelDraft(settings.llm_model);
    setBaseUrlDraft(settings.llm_base_url ?? "");
  }, [settings]);

  useEffect(() => {
    if (!open) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, onClose]);

  if (!open) return null;

  const activeProviderInfo =
    settings?.providers.find((p) => p.id === providerDraft) ?? settings?.providers[0] ?? null;

  function handleSelectProvider(nextProvider: LLMProvider) {
    setProviderDraft(nextProvider);
    setApiKeyDraft("");
    const info = settings?.providers.find((p) => p.id === nextProvider);
    if (info) {
      setModelDraft(info.default_model);
      setBaseUrlDraft(info.requires_base_url ? info.default_base_url ?? "" : "");
    }
  }

  async function handleTestConnection() {
    const targetUrl =
      modeDraft === "remote" ? remoteUrlDraft.trim() : DEFAULT_LOCAL_API_URL;
    if (modeDraft === "remote" && !targetUrl) {
      setConnTestResult({ ok: false, message: t.connectionFailed });
      return;
    }
    setTestingConn(true);
    setConnTestResult(null);
    try {
      const res = await getHealth(targetUrl);
      const hw = res.gpu_name
        ? `CUDA · ${res.gpu_name}`
        : res.detected_device === "cuda"
          ? "CUDA GPU"
          : "CPU";
      setConnTestResult({
        ok: true,
        message: `${t.connectionOk} (${hw})`,
      });
    } catch {
      setConnTestResult({ ok: false, message: t.connectionFailed });
    } finally {
      setTestingConn(false);
    }
  }

  function handleApplyConnection() {
    setConnTestResult(null);
    onConnectionChange({
      mode: modeDraft,
      remoteUrl: remoteUrlDraft.trim(),
    });
  }

  async function handleSaveBackendSettings(extra?: { clearApiKey?: boolean }) {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateSettings({
        analysis_profile: profileDraft,
        device: deviceDraft,
        llm_provider: providerDraft,
        llm_model: modelDraft.trim() || undefined,
        llm_base_url: providerDraft === "openai_compatible" ? baseUrlDraft.trim() || null : null,
        api_key: !extra?.clearApiKey && apiKeyDraft.trim() ? apiKeyDraft.trim() : undefined,
        api_key_provider: providerDraft,
        clear_api_key: Boolean(extra?.clearApiKey),
      });
      setApiKeyDraft("");
      onSettingsUpdated(updated);
      setFeedback({ ok: true, text: t.settingsSaved });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : t.settingsSaveError,
      });
    } finally {
      setSaving(false);
    }
  }

  const connectionDirty =
    modeDraft !== connection.mode ||
    (modeDraft === "remote" && remoteUrlDraft.trim() !== connection.remoteUrl.trim());

  const llmReady = Boolean(health?.llm_configured ?? health?.gemini_configured);
  let statusClass = "status-dot";
  let statusText: string = t.backendChecking;
  if (healthError) {
    statusClass = "status-dot error";
    statusText = t.backendDisconnected;
  } else if (health) {
    statusClass = llmReady ? "status-dot ok" : "status-dot warn";
    statusText = llmReady ? t.geminiReady : t.geminiMissingKey;
  }

  const hwLabel =
    settings?.gpu_name ??
    health?.gpu_name ??
    (settings?.detected_device === "cuda" || health?.detected_device === "cuda"
      ? "CUDA GPU"
      : "CPU");

  return (
    <div
      className="settings-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t.settingsTitle}
      >
        <div className="settings-modal-header">
          <div className="settings-modal-title-group">
            <h2 className="settings-modal-title">{t.settingsTitle}</h2>
            <span className="settings-status-pill">
              <span className={statusClass} aria-hidden="true" />
              <span>{statusText}</span>
            </span>
          </div>
          <button
            type="button"
            className="transport-icon-btn"
            aria-label={t.closeDetail}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="settings-modal-body">
          {/* 1. Local vs Remote Processing */}
          <section className="settings-card">
            <div className="settings-card-heading">
              <Server size={15} aria-hidden="true" />
              <h3>{t.processingSection}</h3>
            </div>

            <div className="settings-choice-grid">
              <button
                type="button"
                className={`settings-choice-card${modeDraft === "local" ? " active" : ""}`}
                onClick={() => setModeDraft("local")}
              >
                <span className="settings-choice-head">
                  <Laptop size={15} aria-hidden="true" />
                  <strong>{t.modeLocal}</strong>
                </span>
                <span className="settings-choice-desc">{t.modeLocalDesc}</span>
                <span className="settings-choice-meta tabular">{DEFAULT_LOCAL_API_URL}</span>
              </button>

              <button
                type="button"
                className={`settings-choice-card${modeDraft === "remote" ? " active" : ""}`}
                onClick={() => setModeDraft("remote")}
              >
                <span className="settings-choice-head">
                  <Server size={15} aria-hidden="true" />
                  <strong>{t.modeRemote}</strong>
                </span>
                <span className="settings-choice-desc">{t.modeRemoteDesc}</span>
              </button>
            </div>

            {modeDraft === "remote" && (
              <div className="settings-field">
                <label className="settings-label" htmlFor="remote-url-input">
                  {t.remoteUrlLabel}
                </label>
                <div className="settings-inline-row">
                  <input
                    id="remote-url-input"
                    type="url"
                    className="settings-input"
                    placeholder={t.remoteUrlPlaceholder}
                    value={remoteUrlDraft}
                    onChange={(e) => setRemoteUrlDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    disabled={testingConn || !remoteUrlDraft.trim()}
                    onClick={handleTestConnection}
                  >
                    {testingConn ? t.connectionTesting : t.testConnection}
                  </button>
                </div>
              </div>
            )}

            <div className="settings-conn-footer">
              <span className="settings-hw-badge">
                <Cpu size={13} aria-hidden="true" />
                <span>
                  {t.hardwareDetected}: <strong>{hwLabel}</strong>
                </span>
              </span>

              <div className="settings-inline-actions">
                {connTestResult && (
                  <span
                    className={`settings-inline-msg${connTestResult.ok ? " ok" : " error"}`}
                  >
                    {connTestResult.message}
                  </span>
                )}
                {connectionDirty && (
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={modeDraft === "remote" && !remoteUrlDraft.trim()}
                    onClick={handleApplyConnection}
                  >
                    {t.applyConnection}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 2. Analysis Quality & Speed */}
          <section className="settings-card">
            <div className="settings-card-heading">
              <Gauge size={15} aria-hidden="true" />
              <h3>{t.qualitySection}</h3>
            </div>

            <div className="settings-choice-grid">
              <button
                type="button"
                className={`settings-choice-card${profileDraft === "fast" ? " active" : ""}`}
                onClick={() => setProfileDraft("fast")}
              >
                <span className="settings-choice-head">
                  <Zap size={15} aria-hidden="true" />
                  <strong>{t.profileFastTitle}</strong>
                </span>
                <span className="settings-choice-desc">{t.profileFastDesc}</span>
              </button>

              <button
                type="button"
                className={`settings-choice-card${profileDraft === "max" ? " active" : ""}`}
                onClick={() => setProfileDraft("max")}
              >
                <span className="settings-choice-head">
                  <Sparkles size={15} aria-hidden="true" />
                  <strong>{t.profileMaxTitle}</strong>
                </span>
                <span className="settings-choice-desc">{t.profileMaxDesc}</span>
              </button>
            </div>

            <div className="settings-field">
              <label className="settings-label" htmlFor="device-mode-select">
                {t.deviceModeLabel}
              </label>
              <select
                id="device-mode-select"
                className="settings-select"
                value={deviceDraft}
                onChange={(e) => setDeviceDraft(e.target.value as DeviceMode)}
              >
                <option value="auto">{t.deviceAuto}</option>
                <option value="cuda">{t.deviceCuda}</option>
                <option value="cpu">{t.deviceCpu}</option>
              </select>
            </div>
          </section>

          {/* 3. Multi-Provider LLM & Encrypted API Key */}
          <section className="settings-card">
            <div className="settings-card-heading">
              <KeyRound size={15} aria-hidden="true" />
              <h3>{t.llmSection}</h3>
            </div>

            <div className="settings-two-col">
              <div className="settings-field">
                <label className="settings-label" htmlFor="llm-provider-select">
                  {t.llmProviderLabel}
                </label>
                <select
                  id="llm-provider-select"
                  className="settings-select"
                  value={providerDraft}
                  onChange={(e) => handleSelectProvider(e.target.value as LLMProvider)}
                >
                  {(settings?.providers ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                      {p.has_api_key ? " ✓" : ""}
                    </option>
                  ))}
                  {!settings && <option value="gemini">Google Gemini</option>}
                </select>
              </div>

              <div className="settings-field">
                <label className="settings-label" htmlFor="llm-model-input">
                  {t.llmModelLabel}
                </label>
                <input
                  id="llm-model-input"
                  type="text"
                  list="llm-model-suggestions"
                  className="settings-input"
                  placeholder={t.llmCustomModelPlaceholder}
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                />
                <datalist id="llm-model-suggestions">
                  {(activeProviderInfo?.suggested_models ?? []).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
            </div>

            {providerDraft === "openai_compatible" && (
              <div className="settings-field">
                <label className="settings-label" htmlFor="llm-baseurl-input">
                  {t.llmBaseUrlLabel}
                </label>
                <input
                  id="llm-baseurl-input"
                  type="url"
                  className="settings-input"
                  placeholder={t.llmBaseUrlPlaceholder}
                  value={baseUrlDraft}
                  onChange={(e) => setBaseUrlDraft(e.target.value)}
                />
              </div>
            )}

            <div className="settings-field">
              <div className="settings-label-row">
                <label className="settings-label" htmlFor="llm-apikey-input">
                  <Lock size={12} aria-hidden="true" style={{ verticalAlign: "-1px", marginRight: 4 }} />
                  {t.apiKeyLabel}
                </label>
                {activeProviderInfo && (
                  <span
                    className={`settings-key-badge ${
                      activeProviderInfo.has_api_key ? "configured" : "missing"
                    }`}
                  >
                    {activeProviderInfo.key_source === "stored"
                      ? t.apiKeyStoredBadge(activeProviderInfo.key_hint ?? "••••")
                      : activeProviderInfo.key_source === "env"
                        ? t.apiKeyEnvBadge(
                            activeProviderInfo.env_var,
                            activeProviderInfo.key_hint ?? "••••",
                          )
                        : t.apiKeyMissingBadge}
                  </span>
                )}
              </div>

              <div className="settings-inline-row">
                <input
                  id="llm-apikey-input"
                  type="password"
                  autoComplete="off"
                  className="settings-input"
                  placeholder={t.apiKeyPlaceholder}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                />
                {activeProviderInfo?.key_source === "stored" && (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    disabled={saving}
                    onClick={() => handleSaveBackendSettings({ clearApiKey: true })}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    <span>{t.clearApiKey}</span>
                  </button>
                )}
              </div>
              {providerDraft === "openai_compatible" && (
                <span className="settings-toggle-desc">{t.apiKeyOptionalHint}</span>
              )}
            </div>
          </section>

          {/* 4. Playback & Danger Zone */}
          <section className="settings-card">
            <div className="settings-toggle-row">
              <div>
                <span className="settings-toggle-text">{t.autoFollowLabel}</span>
                <span className="settings-toggle-desc">{t.autoFollowDesc}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoFollow}
                aria-label={t.autoFollowLabel}
                className="switch-btn"
                onClick={() => onToggleAutoFollow(!autoFollow)}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            {selectedSongId && (
              <div className="settings-danger-block">
                <span className="settings-label">{t.dangerZone}</span>
                <div className="settings-delete-row">
                  {!confirmingDelete ? (
                    <button
                      type="button"
                      className="btn-danger-outline"
                      onClick={() => setConfirmingDelete(true)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>{t.deleteSong}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn-danger-outline"
                        onClick={() => {
                          onDeleteSong(selectedSongId);
                          onClose();
                        }}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>{t.confirmDelete}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => setConfirmingDelete(false)}
                      >
                        {t.cancel}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="settings-modal-footer">
          <div className="settings-feedback-slot">
            {feedback && (
              <span className={`settings-inline-msg${feedback.ok ? " ok" : " error"}`}>
                {feedback.ok && <Check size={14} aria-hidden="true" />}
                <span>{feedback.text}</span>
              </span>
            )}
          </div>
          <div className="settings-inline-actions">
            <button type="button" className="btn-ghost-sm" onClick={onClose}>
              {t.cancel}
            </button>
            <button
              type="button"
              className="btn-primary-sm"
              disabled={saving || healthError}
              onClick={() => handleSaveBackendSettings()}
            >
              {saving ? t.saving : t.saveSettings}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
