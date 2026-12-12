import { useCallback, useEffect, useMemo, useState } from "react";
import { SettingsContext } from "./settingsContext";
import { defaultSettings } from "../mock/settings";
import {
  getApiErrorMessage,
  getProfile,
  updateProfile,
} from "../services/authApi";
import {
  getUserSettings,
  updateUserSettings,
} from "../services/settingsApi";
import useAuth from "../hooks/useAuth";

function validateProfile(profile) {
  const errors = {};
  if (!profile.fullName?.trim()) {
    errors.fullName = "Full name is required.";
  }
  if (!profile.jobTitle?.trim()) {
    errors.jobTitle = "Job title is required.";
  }
  if (!profile.organization?.trim()) {
    errors.organization = "Organization is required.";
  }
  if (!profile.timezone?.trim()) {
    errors.timezone = "Time zone is required.";
  }
  return errors;
}

export function SettingsProvider({ children }) {
  const {
    status: authStatus,
    user,
    updateAuthenticatedUser,
  } = useAuth();
  const [profileRecord, setProfileRecord] = useState(null);
  const [profileErrors, setProfileErrors] = useState({});
  const [profileLoadErrorState, setProfileLoadErrorState] = useState(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [settingsRecord, setSettingsRecord] = useState(null);
  const [settingsDraftRecord, setSettingsDraftRecord] = useState(null);
  const [settingsLoadErrorState, setSettingsLoadErrorState] = useState(null);
  const [settingsSaveErrorState, setSettingsSaveErrorState] = useState(null);
  const [settingsRetryRecord, setSettingsRetryRecord] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [capabilities, setCapabilities] = useState({ emailDeliveryAvailable: false });
  const userId = user?.id;

  useEffect(() => {
    if (authStatus !== "authenticated" || !userId) return undefined;
    let active = true;

    Promise.allSettled([getProfile(), getUserSettings()])
      .then(([profileResult, settingsResult]) => {
        if (!active) return;
        if (profileResult.status === "fulfilled") {
          setProfileRecord({
            userId,
            profile: profileResult.value,
            draft: profileResult.value,
          });
          setProfileErrors({});
          setProfileLoadErrorState(null);
        } else {
          setProfileLoadErrorState({
            userId,
            message: getApiErrorMessage(
              profileResult.reason,
              "Unable to load your profile.",
            ),
          });
        }
        if (settingsResult.status === "fulfilled") {
          setSettingsRecord({
            userId,
            settings: settingsResult.value.settings,
          });
          setSettingsDraftRecord({
            userId,
            settings: settingsResult.value.settings,
          });
          setCapabilities(settingsResult.value.capabilities);
          setSettingsLoadErrorState(null);
        } else {
          setSettingsLoadErrorState({
            userId,
            message: getApiErrorMessage(settingsResult.reason, "Unable to load settings."),
          });
        }
      })
      .catch((error) => {
        if (!active) return;
        setSettingsLoadErrorState({
          userId,
          message: getApiErrorMessage(error, "Unable to load settings."),
        });
      });

    return () => {
      active = false;
    };
  }, [authStatus, userId]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme =
      userId && settingsDraftRecord?.userId === userId
        ? settingsDraftRecord.settings.appearance.theme === "High Contrast"
          ? "high-contrast"
          : "dark-observability"
        : "dark-observability";
    root.dataset.density =
      userId &&
      settingsDraftRecord?.userId === userId &&
      settingsDraftRecord.settings.appearance.density === "Compact"
        ? "compact"
        : "comfortable";
    return () => {
      delete root.dataset.theme;
      delete root.dataset.density;
    };
  }, [settingsDraftRecord, userId]);

  const settings = userId && settingsDraftRecord?.userId === userId
    ? settingsDraftRecord.settings
    : defaultSettings;
  const settingsDirty =
    Boolean(userId) &&
    settingsRecord?.userId === userId &&
    settingsDraftRecord?.userId === userId &&
    JSON.stringify(settingsRecord.settings) !== JSON.stringify(settingsDraftRecord.settings);
  const settingsLoadError =
    userId && settingsLoadErrorState?.userId === userId
      ? settingsLoadErrorState.message
      : "";
  const settingsSaveError =
    userId && settingsSaveErrorState?.userId === userId
      ? settingsSaveErrorState.message
      : "";
  const settingsLoading =
    authStatus === "checking" ||
    (authStatus === "authenticated" &&
      Boolean(userId) &&
      settingsRecord?.userId !== userId &&
      !settingsLoadError);

  const reloadSettings = useCallback(async () => {
    if (!userId) return null;
    setSettingsLoadErrorState(null);
    try {
      const result = await getUserSettings();
      setSettingsRecord({ userId, settings: result.settings });
      setSettingsDraftRecord({ userId, settings: result.settings });
      setCapabilities(result.capabilities);
      return result.settings;
    } catch (error) {
      setSettingsLoadErrorState({
        userId,
        message: getApiErrorMessage(error, "Unable to load settings."),
      });
      return null;
    }
  }, [userId]);

  const saveSettings = useCallback(async (patch) => {
    if (!userId || settingsDraftRecord?.userId !== userId) {
      return { ok: false, error: "Settings are not available yet." };
    }
    setSettingsSaving(true);
    setSettingsSaveErrorState(null);
    const submittedPatch =
      patch ??
      (settingsRetryRecord?.userId === userId ? settingsRetryRecord.patch : null) ??
      settingsDraftRecord.settings;
    try {
      const result = await updateUserSettings(submittedPatch);
      setSettingsRecord({ userId, settings: result.settings });
      setSettingsDraftRecord({ userId, settings: result.settings });
      setCapabilities(result.capabilities);
      setSettingsRetryRecord(null);
      return { ok: true };
    } catch (error) {
      const message = getApiErrorMessage(error, "Unable to save settings.");
      setSettingsRetryRecord({ userId, patch: submittedPatch });
      setSettingsSaveErrorState({ userId, message });
      return { ok: false, error: message };
    } finally {
      setSettingsSaving(false);
    }
  }, [settingsDraftRecord, settingsRetryRecord, userId]);

  const ownsProfile = Boolean(userId && profileRecord?.userId === userId);
  const profileDirty =
    ownsProfile &&
    JSON.stringify(profileRecord.profile) !== JSON.stringify(profileRecord.draft);
  const profile = ownsProfile ? profileRecord.profile : null;
  const profileDraft = ownsProfile ? profileRecord.draft : null;
  const profileLoadError =
    userId && profileLoadErrorState?.userId === userId
      ? profileLoadErrorState.message
      : "";
  const profileLoading =
    authStatus === "checking" ||
    (authStatus === "authenticated" &&
      Boolean(userId) &&
      !ownsProfile &&
      !profileLoadError);

  const reloadProfile = useCallback(async () => {
    if (!userId) return;
    setProfileLoadErrorState(null);
    try {
      const currentProfile = await getProfile();
      setProfileRecord({
        userId,
        profile: currentProfile,
        draft: currentProfile,
      });
      setProfileErrors({});
      return currentProfile;
    } catch (error) {
      setProfileLoadErrorState({
        userId,
        message: getApiErrorMessage(error, "Unable to load your profile."),
      });
      return null;
    }
  }, [userId]);

  const updateProfileField = useCallback((field, value) => {
    setProfileRecord((current) => {
      if (!current || current.userId !== userId) return current;
      return { ...current, draft: { ...current.draft, [field]: value } };
    });
    setProfileErrors((current) => ({ ...current, [field]: "" }));
  }, [userId]);

  const saveProfile = useCallback(async () => {
    if (!profileDraft) {
      return { ok: false, error: "Profile is not available yet." };
    }
    const errors = validateProfile(profileDraft);
    setProfileErrors(errors);
    if (Object.keys(errors).length) {
      return { ok: false, errors };
    }

    setProfileSaving(true);
    try {
      const savedProfile = await updateProfile({
        fullName: profileDraft.fullName,
        jobTitle: profileDraft.jobTitle,
        organization: profileDraft.organization,
        timezone: profileDraft.timezone,
      });
      setProfileRecord({ userId, profile: savedProfile, draft: savedProfile });
      updateAuthenticatedUser({ name: savedProfile.fullName });
      setProfileErrors({});
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: getApiErrorMessage(error, "Unable to save profile changes."),
      };
    } finally {
      setProfileSaving(false);
    }
  }, [profileDraft, userId, updateAuthenticatedUser]);

  const resetProfile = useCallback(() => {
    if (ownsProfile) {
      setProfileRecord((current) => ({ ...current, draft: { ...current.profile } }));
    }
    setProfileErrors({});
  }, [ownsProfile]);
  const resetSettingsDraft = useCallback(() => {
    if (userId && settingsRecord?.userId === userId) {
      setSettingsDraftRecord({
        userId,
        settings: settingsRecord.settings,
      });
    }
  }, [settingsRecord, userId]);

  const setMasterNotificationToggle = useCallback(
    (masterToggle) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, notifications: { ...current.settings.notifications, masterToggle } } }
        : current,
    ),
    [userId],
  );
  const updateNotificationChannel = useCallback(
    (channel, enabled) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, notifications: { ...current.settings.notifications, channels: { ...current.settings.notifications.channels, [channel]: enabled } } } }
        : current,
    ),
    [userId],
  );
  const updateNotificationEvent = useCallback(
    (event, enabled) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, notifications: { ...current.settings.notifications, events: { ...current.settings.notifications.events, [event]: enabled } } } }
        : current,
    ),
    [userId],
  );
  const updateSeverityPreference = useCallback(
    (severity, enabled) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, notifications: { ...current.settings.notifications, severities: { ...current.settings.notifications.severities, [severity]: enabled } } } }
        : current,
    ),
    [userId],
  );
  const resetNotifications = useCallback(
    () => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, notifications: defaultSettings.notifications } }
        : current,
    ),
    [userId],
  );
  const updateMonitoringSetting = useCallback(
    (field, value) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, monitoring: { ...current.settings.monitoring, [field]: value } } }
        : current,
    ),
    [userId],
  );
  const updateAppearanceSetting = useCallback(
    (field, value) => setSettingsDraftRecord((current) =>
      userId && current?.userId === userId
        ? { ...current, settings: { ...current.settings, appearance: { ...current.settings.appearance, [field]: value } } }
        : current,
    ),
    [userId],
  );

  const value = useMemo(
    () => ({
      settings,
      settingsDirty,
      profileDirty,
      settingsLoading,
      settingsLoadError,
      settingsSaveError,
      settingsSaving,
      capabilities,
      reloadSettings,
      updateNotificationChannel,
      updateNotificationEvent,
      updateSeverityPreference,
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
      resetSettingsDraft,
      setMasterNotificationToggle,
      resetNotifications,
      updateMonitoringSetting,
      updateAppearanceSetting,
      saveSettings,
    }),
    [
      settings,
      settingsDirty,
      profileDirty,
      settingsLoading,
      settingsLoadError,
      settingsSaveError,
      settingsSaving,
      capabilities,
      reloadSettings,
      updateNotificationChannel,
      updateNotificationEvent,
      updateSeverityPreference,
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
      resetSettingsDraft,
      setMasterNotificationToggle,
      resetNotifications,
      updateMonitoringSetting,
      updateAppearanceSetting,
      saveSettings,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}
