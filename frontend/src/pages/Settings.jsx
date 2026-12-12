import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  MoonStar,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import Button from "../components/Button";
import useToast from "../hooks/useToast";
import { notificationEventLabels } from "../mock/settings";
import useSettings from "../hooks/useSettings";
import "./Settings.css";

const tabs = [
  { id: "general", label: "General", icon: ShieldCheck },
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "monitoring", label: "Monitoring", icon: MoonStar },
  { id: "appearance", label: "Appearance", icon: MoonStar },
];

export default function Settings() {
  const { showToast } = useToast();
  const {
    settings,
    settingsLoading,
    settingsLoadError,
    settingsSaveError,
    settingsSaving,
    settingsDirty,
    profileDirty,
    capabilities,
    reloadSettings,
    profile,
    profileDraft,
    profileErrors,
    profileLoading,
    profileLoadError,
    profileSaving,
    reloadProfile,
    updateProfileField,
    saveProfile,
    resetProfile,
    updateNotificationChannel,
    updateNotificationEvent,
    updateSeverityPreference,
    setMasterNotificationToggle,
    resetNotifications,
    updateMonitoringSetting,
    updateAppearanceSetting,
    saveSettings,
    resetSettingsDraft,
  } = useSettings();

  const [activeTab, setActiveTab] = useState("general");
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState("");
  const [browserPermission, setBrowserPermission] = useState(
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported",
  );

  const notificationDisabled = !settings.notifications.masterToggle;

  useEffect(() => {
    const warn = (event) => {
      if (settingsDirty || profileDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [settingsDirty, profileDirty]);

  useEffect(() => {
    if (!("Notification" in window)) return undefined;
    const updatePermission = () => setBrowserPermission(window.Notification.permission);
    window.addEventListener("focus", updatePermission);
    document.addEventListener("visibilitychange", updatePermission);
    return () => {
      window.removeEventListener("focus", updatePermission);
      document.removeEventListener("visibilitychange", updatePermission);
    };
  }, []);

  const profileInitials = useMemo(
    () => {
      if (profileDraft?.avatarInitials && profileDraft.fullName === profile?.fullName) {
        return profileDraft.avatarInitials;
      }
      return (profileDraft?.fullName || "")
        .split(" ")
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
    },
    [profileDraft, profile],
  );

  const saveProfileForm = async () => {
    setProfileSaveError("");
    const result = await saveProfile();
    if (!result.ok) {
      setProfileSaved(false);
      if (result.error) {
        setProfileSaveError(result.error);
      }
      return;
    }
    setProfileSaved(true);
    showToast("Profile settings saved successfully.");
  };

  const resetProfileForm = () => {
    resetProfile();
    setProfileSaved(false);
    setProfileSaveError("");
  };

  const handleProfileFieldChange = (field, value) => {
    updateProfileField(field, value);
    setProfileSaved(false);
    setProfileSaveError("");
  };

  const handleMonitoringChange = (field, value) => {
    const sanitized =
      field === "interval" || field === "timeout" ? Number(value) : value;
    if (
      field === "interval" &&
      (!Number.isFinite(sanitized) || sanitized < 15 || sanitized > 3600)
    ) {
      showToast("Monitoring interval must be between 15 and 3600 seconds.");
      return;
    }
    if (
      field === "timeout" &&
      (!Number.isFinite(sanitized) || sanitized < 1000 || sanitized > 30000)
    ) {
      showToast("Request timeout must be between 1000 and 30000 ms.");
      return;
    }
    updateMonitoringSetting(field, sanitized);
  };

  const persistSettings = async (patch) => {
    const result = await saveSettings(patch);
    if (result.ok) showToast("Settings saved successfully.");
    return result;
  };

  const handleNotificationChannelChange = async (channel, enabled) => {
    if (channel === "browser" && enabled) {
      if (!("Notification" in window)) {
        setBrowserPermission("unsupported");
        showToast("This browser does not support desktop notifications.");
        return;
      }
      const permission =
        window.Notification.permission === "default"
          ? await window.Notification.requestPermission()
          : window.Notification.permission;
      setBrowserPermission(permission);
      if (permission !== "granted") {
        showToast(`Browser notification permission is ${permission}.`);
        return;
      }
    }
    updateNotificationChannel(channel, enabled);
  };

  const selectTab = (nextTab) => {
    if (
      (settingsDirty || profileDirty) &&
      !window.confirm("Discard your unsaved settings or profile changes?")
    ) {
      return;
    }
    if (settingsDirty) resetSettingsDraft();
    if (profileDirty) resetProfile();
    setActiveTab(nextTab);
  };

  const saveCategory = (section) =>
    persistSettings({ [section]: settings[section] });

  const renderGeneral = () => (
    <div className="settings-grid">
      <div className="account-card">
        <div className="settings-panel-header">
          <div>
            <h2>Account</h2>
            <p>Signed-in account profile.</p>
          </div>
        </div>
        {profileLoading && <p role="status">Loading account profile…</p>}
        {profileLoadError && <p className="field-error" role="alert">{profileLoadError}</p>}
        {profile && (
          <div className="account-grid">
            <div>
              <span>Email address</span>
              <strong>{profile.email}</strong>
            </div>
            <div>
              <span>Organization</span>
              <strong>{profile.organization}</strong>
            </div>
            <div>
              <span>Member since</span>
              <strong>{profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : "Unavailable"}</strong>
            </div>
            <div>
              <span>Email verification</span>
              <strong>{profile.emailVerified === false ? "Unverified" : "Verified"}</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const renderProfile = () => (
    <div className="profile-card">
      {profileLoading && <p role="status">Loading profile…</p>}
      {profileLoadError && (
        <div>
          <p className="field-error" role="alert">{profileLoadError}</p>
          <Button onClick={reloadProfile}>Retry profile load</Button>
        </div>
      )}
      {!profileLoading && !profileLoadError && profileDraft && (
        <>
          <div className="profile-top">
            <div className="profile-avatar">{profileInitials}</div>
            <div className="profile-meta">
              <h3>{profileDraft.fullName}</h3>
              <p>
                {profileDraft.jobTitle} · {profileDraft.organization}
              </p>
            </div>
          </div>
          <div className="field-grid">
        <div className="settings-form-field">
          <label htmlFor="fullName">Full name</label>
          <input
            id="fullName"
            value={profileDraft.fullName}
            onChange={(event) =>
              handleProfileFieldChange("fullName", event.target.value)
            }
          />
          {profileErrors.fullName && (
            <span className="field-error">{profileErrors.fullName}</span>
          )}
        </div>
        <div className="settings-form-field">
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            type="email"
            readOnly
            value={profileDraft.email}
          />
        </div>
        <div className="settings-form-field">
          <label htmlFor="jobTitle">Job title</label>
          <input
            id="jobTitle"
            value={profileDraft.jobTitle}
            onChange={(event) =>
              handleProfileFieldChange("jobTitle", event.target.value)
            }
          />
          {profileErrors.jobTitle && (
            <span className="field-error">{profileErrors.jobTitle}</span>
          )}
        </div>
        <div className="settings-form-field">
          <label htmlFor="organization">Organization</label>
          <input
            id="organization"
            value={profileDraft.organization}
            onChange={(event) =>
              handleProfileFieldChange("organization", event.target.value)
            }
          />
          {profileErrors.organization && (
            <span className="field-error">{profileErrors.organization}</span>
          )}
        </div>
        <div className="settings-form-field" style={{ gridColumn: "1 / -1" }}>
          <label htmlFor="timezone">Time zone</label>
          <select
            id="timezone"
            value={profileDraft.timezone}
            onChange={(event) =>
              handleProfileFieldChange("timezone", event.target.value)
            }
          >
            <option>UTC-05:00 (America/New_York)</option>
            <option>UTC-08:00 (America/Los_Angeles)</option>
            <option>UTC+00:00 (UTC)</option>
            <option>UTC+01:00 (Europe/Berlin)</option>
            <option>UTC+05:30 (Asia/Kolkata)</option>
          </select>
          {profileErrors.timezone && (
            <span className="field-error">{profileErrors.timezone}</span>
          )}
        </div>
      </div>
          <div className="form-actions">
            <Button onClick={resetProfileForm} disabled={profileSaving}>Reset</Button>
            <Button variant="primary" onClick={saveProfileForm} disabled={profileSaving}>
              {profileSaving ? "Saving…" : "Save changes"}
            </Button>
          </div>
          {profileSaveError && (
            <p className="field-error" role="alert">{profileSaveError}</p>
          )}
          {profileSaved && <small>Profile changes saved.</small>}
          {profileDirty && <small role="status">Profile changes are not saved yet.</small>}
        </>
      )}
    </div>
  );

  const renderNotifications = () => (
    <div className="settings-grid">
      <div className="settings-card">
        <div className="switch-row">
          <div>
            <strong>Master notification toggle</strong>
            <p>Disable reliability notifications across every enabled channel.</p>
          </div>
          <label className="toggle-wrap">
            <input
              type="checkbox"
              checked={settings.notifications.masterToggle}
              onChange={(event) =>
                setMasterNotificationToggle(event.target.checked)
              }
            />
          </label>
        </div>
      </div>
      <div className="settings-card">
        <div className={notificationDisabled ? "toggle-disable" : ""}>
          <div className="notification-list">
            {Object.entries(settings.notifications.channels).map(
              ([channel, enabled]) => (
                <div className="notification-item" key={channel}>
                  <div>
                    <h4>
                      {channel === "inApp"
                        ? "In-app notifications"
                        : channel === "email"
                          ? "Email notifications"
                          : "Browser notifications"}
                    </h4>
                    <p>
                      {channel === "inApp"
                        ? "Live status messages in the app shell."
                        : channel === "email"
                          ? "Delivery to configured developer inboxes."
                          : "Browser permission-based push alerts."}
                    </p>
                  </div>
                  <label className="toggle-wrap">
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={notificationDisabled}
                      onChange={(event) =>
                        void handleNotificationChannelChange(channel, event.target.checked)
                      }
                    />
                  </label>
                  {channel === "email" && (
                    <small>
                      {!capabilities.emailDeliveryEnabled
                        ? "Email delivery is disabled by the server configuration."
                        : capabilities.emailDeliveryAvailable
                        ? "SMTP delivery is configured."
                        : "SMTP delivery is not configured; enabled email notifications will report delivery failures."}
                    </small>
                  )}
                  {channel === "browser" && (
                    <small aria-live="polite">
                      Browser permission: {browserPermission}. Permission is granted by the browser, not this setting.
                    </small>
                  )}
                </div>
              ),
            )}
          </div>
        </div>
      </div>
      <div className="settings-card">
        <div className={notificationDisabled ? "toggle-disable" : ""}>
          <div className="checkbox-list">
            {Object.entries(settings.notifications.events).map(
              ([eventKey, enabled]) => (
                <label className="checkbox-pair" key={eventKey}>
                  <span>{notificationEventLabels[eventKey] || eventKey}</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={notificationDisabled}
                    onChange={(event) =>
                      updateNotificationEvent(eventKey, event.target.checked)
                    }
                  />
                </label>
              ),
            )}
          </div>
        </div>
      </div>
      <div className="settings-card">
        <div className={notificationDisabled ? "toggle-disable" : ""}>
          <div className="checkbox-list">
            {Object.entries(settings.notifications.severities).map(
              ([severity, enabled]) => (
                <label className="checkbox-pair" key={severity}>
                  <span>{severity}</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={notificationDisabled}
                    onChange={(event) =>
                      updateSeverityPreference(severity, event.target.checked)
                    }
                  />
                </label>
              ),
            )}
          </div>
        </div>
        <div className="form-actions">
          <Button onClick={resetNotifications} disabled={settingsSaving}>
            Reset to defaults
          </Button>
          <Button
            variant="primary"
            onClick={() => void saveCategory("notifications")}
            disabled={settingsSaving || !settingsDirty}
          >
            {settingsSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
      {settingsDirty && <p role="status">You have unsaved settings changes.</p>}
    </div>
  );

  const renderMonitoring = () => (
    <div className="settings-grid">
      <div className="settings-card">
        <div className="field-grid">
          <div className="settings-form-field">
            <label htmlFor="interval">
              Default monitoring interval (seconds)
            </label>
            <input
              id="interval"
              type="number"
              value={settings.monitoring.interval}
              min={15}
              max={3600}
              onChange={(event) =>
                handleMonitoringChange("interval", event.target.value)
              }
            />
          </div>
          <div className="settings-form-field">
            <label htmlFor="timeout">Default request timeout (ms)</label>
            <input
              id="timeout"
              type="number"
              value={settings.monitoring.timeout}
              min={1000}
              max={30000}
              onChange={(event) =>
                handleMonitoringChange("timeout", event.target.value)
              }
            />
          </div>
          <div className="settings-form-field">
            <label htmlFor="dashboardRange">Default dashboard time range</label>
            <select
              id="dashboardRange"
              value={settings.monitoring.dashboardRange}
              onChange={(event) =>
                updateMonitoringSetting("dashboardRange", event.target.value)
              }
            >
              <option value="1h">Last hour</option>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
          </div>
          <div className="settings-form-field">
            <label htmlFor="environment">Preferred API environment</label>
            <select
              id="environment"
              value={settings.monitoring.environment}
              onChange={(event) =>
                updateMonitoringSetting("environment", event.target.value)
              }
            >
              <option value="Production">Production</option>
              <option value="Staging">Staging</option>
              <option value="Development">Development</option>
            </select>
          </div>
          <div className="settings-form-field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="severityFilter">
              Default incident severity filter
            </label>
            <select
              id="severityFilter"
              value={settings.monitoring.severityFilter}
              onChange={(event) =>
                updateMonitoringSetting("severityFilter", event.target.value)
              }
            >
              <option>SEV-1</option>
              <option>SEV-2</option>
              <option>SEV-3</option>
              <option>All</option>
            </select>
          </div>
        </div>
        <p
          style={{
            marginTop: "12px",
            color: "var(--on-surface-variant)",
            fontSize: "12px",
          }}
        >
          Changing the interval updates all of your existing monitors and their active schedules. New monitors inherit interval, timeout, and environment defaults. Existing per-monitor timeout settings remain unchanged.
        </p>
        <div className="form-actions">
          <Button
            variant="primary"
            onClick={() => void saveCategory("monitoring")}
            disabled={settingsSaving || !settingsDirty}
          >
            {settingsSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>
  );

  const renderAppearance = () => (
    <div className="settings-grid">
      <div className="settings-card">
        <div className="field-grid">
          <div className="settings-form-field">
            <label htmlFor="theme">Theme</label>
            <select
              id="theme"
              value={settings.appearance.theme}
              onChange={(event) =>
                updateAppearanceSetting("theme", event.target.value)
              }
            >
              <option>Dark Observability</option>
              <option>High Contrast</option>
            </select>
          </div>
          <div className="settings-form-field">
            <label htmlFor="density">Density</label>
            <select
              id="density"
              value={settings.appearance.density}
              onChange={(event) =>
                updateAppearanceSetting("density", event.target.value)
              }
            >
              <option>Comfortable</option>
              <option>Compact</option>
            </select>
          </div>
          <div className="settings-form-field" style={{ gridColumn: "1 / -1" }}>
            <label htmlFor="refreshDisplay">Dashboard refresh display</label>
            <select
              id="refreshDisplay"
              value={settings.appearance.refreshDisplay}
              onChange={(event) =>
                updateAppearanceSetting("refreshDisplay", event.target.value)
              }
            >
              <option>Auto (30s)</option>
              <option>Auto (60s)</option>
              <option>Manual only</option>
            </select>
          </div>
        </div>
        <div className="form-actions">
          <Button
            variant="primary"
            onClick={() => void saveCategory("appearance")}
            disabled={settingsSaving || !settingsDirty}
          >
            {settingsSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>
  );

  const renderContent = () => {
    switch (activeTab) {
      case "profile":
        return renderProfile();
      case "notifications":
        return renderNotifications();
      case "monitoring":
        return renderMonitoring();
      case "appearance":
        return renderAppearance();
      case "general":
      default:
        return renderGeneral();
    }
  };

  return (
    <div className="settings-page">
      <header className="page-header">
        <div>
          <p className="page-kicker">ACCOUNT / CONFIGURATION</p>
          <h1>Settings</h1>
          <p className="page-subtitle">
            Manage your account, notification preferences, and monitoring
            experience.
          </p>
        </div>
      </header>

      <div className="settings-shell">
        <aside className="settings-nav">
          <h3>Preferences</h3>
          <ul>
            {tabs.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button
                  type="button"
                  className={`settings-tab ${activeTab === id ? "active" : ""}`}
                  onClick={() => selectTab(id)}
                >
                  <span>{label}</span>
                  <Icon size={14} />
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="settings-panel">
          <div className="settings-panel-header">
            <div>
              <h2>{tabs.find((tab) => tab.id === activeTab)?.label}</h2>
              <p>
                {activeTab === "profile" &&
                  "Update your profile details for alerts, ownership, and accountability."}
                {activeTab === "notifications" &&
                  "Control how reliability events and incidents are surfaced to your team."}
                {activeTab === "monitoring" &&
                  "Set default monitoring behavior for your dashboard experience."}
                {activeTab === "appearance" &&
                  "Adjust the visual density for your operational dashboard."}
                {activeTab === "general" &&
                  "Review account status and session details."}
              </p>
            </div>
          </div>
          {settingsLoadError && (
            <div className="field-error" role="alert">
              {settingsLoadError}
              <Button onClick={() => void reloadSettings()}>Retry settings load</Button>
            </div>
          )}
          {settingsLoading
            ? <p role="status">Loading saved settings…</p>
            : settingsLoadError && activeTab !== "general" && activeTab !== "profile"
              ? null
              : renderContent()}
          {settingsSaveError && (
            <div className="field-error" role="alert">
              {settingsSaveError}
              <Button onClick={() => void saveSettings()}>Retry save</Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
