const PROFILE_FIELDS = new Set([
  "fullName",
  "jobTitle",
  "organization",
  "timezone",
]);

const TIMEZONE_VALUES = new Map([
  ["UTC-05:00 (America/New_York)", "UTC-05:00 (America/New_York)"],
  ["America/New_York", "UTC-05:00 (America/New_York)"],
  ["UTC-08:00 (America/Los_Angeles)", "UTC-08:00 (America/Los_Angeles)"],
  ["America/Los_Angeles", "UTC-08:00 (America/Los_Angeles)"],
  ["UTC+00:00 (UTC)", "UTC+00:00 (UTC)"],
  ["UTC", "UTC+00:00 (UTC)"],
  ["UTC+01:00 (Europe/Berlin)", "UTC+01:00 (Europe/Berlin)"],
  ["Europe/Berlin", "UTC+01:00 (Europe/Berlin)"],
  ["UTC+05:30 (Asia/Kolkata)", "UTC+05:30 (Asia/Kolkata)"],
  ["Asia/Kolkata", "UTC+05:30 (Asia/Kolkata)"],
]);

const PROFILE_FIELD_LIMITS = {
  fullName: 80,
  jobTitle: 100,
  organization: 120,
};

export class ProfileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getAvatarInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toLocaleUpperCase())
    .join("");
}

function normalizeText(value, field) {
  if (typeof value !== "string") {
    throw new ProfileError(400, `${field} must be a string`);
  }

  const normalized = value.normalize("NFKC").trim();
  if (!normalized || normalized.length > PROFILE_FIELD_LIMITS[field]) {
    throw new ProfileError(
      400,
      `${field} must be between 1 and ${PROFILE_FIELD_LIMITS[field]} characters`,
    );
  }
  if (/[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new ProfileError(400, `${field} contains unsupported characters`);
  }
  return normalized;
}

function validateProfileChanges(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ProfileError(400, "Profile updates must be a JSON object");
  }

  const keys = Object.keys(input);
  if (keys.length === 0) {
    throw new ProfileError(400, "At least one profile field is required");
  }

  const changes = {};
  for (const key of keys) {
    if (!PROFILE_FIELDS.has(key)) {
      if (key === "email") {
        throw new ProfileError(
          400,
          "Email cannot be changed through profile updates",
        );
      }
      throw new ProfileError(400, `Profile field is not editable: ${key}`);
    }

    if (key === "timezone") {
      const timezone =
        typeof input[key] === "string"
          ? TIMEZONE_VALUES.get(input[key].trim())
          : undefined;
      if (!timezone) {
        throw new ProfileError(400, "Timezone is not supported");
      }
      changes.timezone = timezone;
    } else {
      const modelField = key === "fullName" ? "name" : key;
      changes[modelField] = normalizeText(input[key], key);
    }
  }

  return changes;
}

export function toProfile(user) {
  return {
    id: user._id.toString(),
    fullName: user.name,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    jobTitle: user.jobTitle || "",
    organization: user.organization || "",
    timezone: user.timezone || "UTC+00:00 (UTC)",
    avatarInitials: getAvatarInitials(user.name),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function createProfileService() {
  return {
    getProfile(user) {
      return toProfile(user);
    },

    async updateProfile(user, input) {
      const changes = validateProfileChanges(input);
      Object.assign(user, changes);
      await user.save();
      return toProfile(user);
    },
  };
}

export const profileService = createProfileService();
