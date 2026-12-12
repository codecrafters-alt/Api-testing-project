import { useEffect, useMemo, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Button from "./Button";
import FormField from "./FormField";
import useMonitorData from "../hooks/useMonitorData";
import {
  createMonitor,
  getApiErrorMessage,
  updateMonitor,
} from "../services/monitorApi";
import useToast from "../hooks/useToast";
import useSettings from "../hooks/useSettings";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const defaultValues = {
  name: "",
  url: "",
  method: "GET",
  environment: "Production",
  headers: "",
  requestBody: "",
  expectedStatusCodes: "200",
  timeoutMs: "5000",
  intervalSeconds: "60",
  active: true,
  clearHeaders: false,
  clearRequestBody: false,
  hasHeaders: false,
  requestBodyConfigured: false,
};

function toFormValues(api) {
  return {
    ...defaultValues,
    ...api,
    environment: api?.environment ?? defaultValues.environment,
    headers: "",
    requestBody: "",
    clearHeaders: false,
    clearRequestBody: false,
    hasHeaders: Boolean(api?.hasHeaders),
    requestBodyConfigured: Boolean(api?.requestBodyConfigured),
    expectedStatusCodes: Array.isArray(api?.expectedStatusCodes)
      ? api.expectedStatusCodes.join(", ")
      : api?.expectedStatusCodes || defaultValues.expectedStatusCodes,
  };
}

function validateValues(values) {
  const errors = {};
  const name = values.name.trim();
  if (!name) errors.name = "API name is required.";
  try {
    const url = new URL(values.url.trim());
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname)
      errors.url = "Use a valid HTTP or HTTPS URL.";
  } catch {
    errors.url = "Enter a valid URL.";
  }
  if (!METHODS.includes(values.method))
    errors.method = "Select a supported HTTP method.";
  const statusCodes = values.expectedStatusCodes
    .split(",")
    .map((code) => code.trim())
    .filter(Boolean);
  if (
    !statusCodes.length ||
    statusCodes.some(
      (code) =>
        !/^\d{3}$/.test(code) || Number(code) < 100 || Number(code) > 599,
    )
  )
    errors.expectedStatusCodes =
      "Status codes must be 3 digits between 100 and 599, separated by commas.";
  if (
    !Number.isInteger(Number(values.timeoutMs)) ||
    Number(values.timeoutMs) < 100 ||
    Number(values.timeoutMs) > 120000
  )
    errors.timeoutMs = "Use a whole number from 100 to 120000 ms.";
  if (
    !Number.isInteger(Number(values.intervalSeconds)) ||
    Number(values.intervalSeconds) < 10 ||
    Number(values.intervalSeconds) > 86400
  )
    errors.intervalSeconds = "Use a whole number from 10 to 86400 seconds.";
  if (values.requestBody.trim()) {
    try {
      JSON.parse(values.requestBody);
    } catch {
      errors.requestBody = "Request body must be valid JSON.";
    }
  }
  if (
    (values.requestBody.trim() ||
      (values.requestBodyConfigured && !values.clearRequestBody)) &&
    ["GET", "HEAD"].includes(values.method)
  ) {
    errors.requestBody = "GET and HEAD monitors cannot have a request body.";
  }
  if (
    values.headers.trim() &&
    values.headers
      .split("\n")
      .some((line) => !line.trim() || !/^\s*[^:]+:\s*.+\s*$/.test(line))
  )
    errors.headers = "Use one Header: value pair per line.";
  return errors;
}

export default function ApiForm({
  initialValues = defaultValues,
  editing = false,
  apiId,
}) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { refresh: refreshMonitors } = useMonitorData();
  const { settings } = useSettings();
  const startingValues = useMemo(
    () => ({
      ...toFormValues(initialValues),
      ...(editing
        ? {}
        : {
            timeoutMs: String(settings.monitoring.timeout),
            intervalSeconds: String(settings.monitoring.interval),
            environment: settings.monitoring.environment,
          }),
    }),
    [
      editing,
      initialValues,
      settings.monitoring.environment,
      settings.monitoring.interval,
      settings.monitoring.timeout,
    ],
  );
  const [values, setValues] = useState(startingValues);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(startingValues);
  useEffect(() => {
    const warn = (event) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const update = (name, value) => {
    const nextValues = { ...values, [name]: value };
    const fieldError = validateValues(nextValues)[name];
    setValues(nextValues);
    setErrors((current) => ({ ...current, [name]: fieldError }));
    setFormError("");
  };
  const cancel = () => {
    if (!dirty || window.confirm("Discard your unsaved changes?"))
      navigate("/apis");
  };
  const submit = async (event) => {
    event.preventDefault();
    const nextErrors = validateValues(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    setFormError("");
    try {
      const record = {
        name: values.name.trim(),
        url: values.url.trim(),
        method: values.method,
        environment: values.environment,
        expectedStatusCodes: values.expectedStatusCodes
          .split(",")
          .map((code) => Number(code.trim())),
        timeoutMs: Number(values.timeoutMs),
        intervalSeconds: Number(values.intervalSeconds),
        active: values.active,
      };
      if (values.headers.trim()) {
        record.headers = Object.fromEntries(
          values.headers.split("\n").map((line) => {
            const separator = line.indexOf(":");
            return [
              line.slice(0, separator).trim(),
              line.slice(separator + 1).trim(),
            ];
          }),
        );
      } else if (values.clearHeaders) {
        record.headers = {};
      }
      if (values.requestBody.trim()) {
        record.requestBody = JSON.parse(values.requestBody);
      } else if (values.clearRequestBody) {
        record.requestBody = null;
      }
      const saved = editing
        ? await updateMonitor(apiId, record)
        : await createMonitor(record);
      await refreshMonitors({ silent: false });
      showToast(
        `${saved.name} ${editing ? "updated" : "created"} successfully.`,
      );
      navigate("/apis");
    } catch (error) {
      setFormError(
        getApiErrorMessage(error, "The monitor could not be saved."),
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="api-form" onSubmit={submit} noValidate>
      {formError && (
        <div className="form-error-banner" role="alert">
          {formError}
        </div>
      )}
      <div className="form-section">
        <div className="form-section-heading">
          <div>
            <h2>API identity</h2>
            <p>Identify the endpoint to monitor.</p>
          </div>
        </div>
        <div className="form-grid two-columns">
          <FormField label="API name *" name="name" error={errors.name}>
            <input
              id="name"
              value={values.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="e.g. Payment Gateway API"
              aria-invalid={Boolean(errors.name)}
            />
          </FormField>
          <FormField label="URL *" name="url" error={errors.url}>
            <input
              id="url"
              className="mono-input"
              value={values.url}
              onChange={(event) => update("url", event.target.value)}
              placeholder="https://api.example.com/health"
              aria-invalid={Boolean(errors.url)}
            />
          </FormField>
          <FormField label="HTTP method *" name="method" error={errors.method}>
            <select
              id="method"
              value={values.method}
              onChange={(event) => update("method", event.target.value)}
              aria-invalid={Boolean(errors.method)}
            >
              {METHODS.map((method) => (
                <option key={method}>{method}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Environment" name="environment">
            <select
              id="environment"
              value={values.environment}
              onChange={(event) => update("environment", event.target.value)}
            >
              {["Production", "Staging", "Development"].map((environment) => (
                <option key={environment} value={environment}>{environment}</option>
              ))}
            </select>
          </FormField>
        </div>
      </div>
      <div className="form-section">
        <div className="form-section-heading">
          <div>
            <h2>Request configuration</h2>
            <p>Define the request and the response considered healthy.</p>
          </div>
        </div>
        <div className="form-grid two-columns">
          <FormField
            label="Headers"
            name="headers"
            error={errors.headers}
            hint={
              values.hasHeaders
                ? "Stored header values are hidden and retained unless replaced or cleared."
                : "Optional. One Header: value pair per line."
            }
          >
            <textarea
              id="headers"
              className="mono-input"
              rows="4"
              value={values.headers}
              onChange={(event) => update("headers", event.target.value)}
              placeholder="Accept: application/json"
              aria-invalid={Boolean(errors.headers)}
            />
            {editing && values.hasHeaders && (
              <label className="config-clear">
                <input
                  type="checkbox"
                  checked={values.clearHeaders}
                  onChange={(event) =>
                    update("clearHeaders", event.target.checked)
                  }
                />
                Remove stored headers
              </label>
            )}
          </FormField>
          <FormField
            label="Request body"
            name="requestBody"
            error={errors.requestBody}
            hint={
              values.requestBodyConfigured
                ? "Stored request body is hidden and retained unless replaced or cleared."
                : "Optional JSON payload."
            }
          >
            <textarea
              id="requestBody"
              className="mono-input"
              rows="4"
              value={values.requestBody}
              onChange={(event) => update("requestBody", event.target.value)}
              placeholder='{"check": true}'
              aria-invalid={Boolean(errors.requestBody)}
            />
            {editing && values.requestBodyConfigured && (
              <label className="config-clear">
                <input
                  type="checkbox"
                  checked={values.clearRequestBody}
                  onChange={(event) =>
                    update("clearRequestBody", event.target.checked)
                  }
                />
                Remove stored request body
              </label>
            )}
          </FormField>
          <FormField
            label="Expected status codes *"
            name="expectedStatusCodes"
            error={errors.expectedStatusCodes}
            hint="Comma-separated values, for example 200, 201."
          >
            <input
              id="expectedStatusCodes"
              className="mono-input"
              value={values.expectedStatusCodes}
              onChange={(event) =>
                update("expectedStatusCodes", event.target.value)
              }
              aria-invalid={Boolean(errors.expectedStatusCodes)}
            />
          </FormField>
        </div>
      </div>
      <div className="form-section">
        <div className="form-section-heading">
          <div>
            <h2>Monitoring settings</h2>
            <p>Set the check cadence and failure boundary.</p>
          </div>
          <label className="toggle-field">
            <input
              type="checkbox"
              checked={values.active}
              onChange={(event) => update("active", event.target.checked)}
            />
            <span className="toggle-track" />
            {values.active ? "Monitoring enabled" : "Monitoring paused"}
          </label>
        </div>
        <div className="form-grid three-columns">
          <FormField
            label="Timeout (ms) *"
            name="timeoutMs"
            error={errors.timeoutMs}
          >
            <input
              id="timeoutMs"
              type="number"
              min="100"
              max="120000"
              value={values.timeoutMs}
              onChange={(event) => update("timeoutMs", event.target.value)}
              aria-invalid={Boolean(errors.timeoutMs)}
            />
          </FormField>
          <FormField
            label="Monitoring interval (sec) *"
            name="intervalSeconds"
            error={errors.intervalSeconds}
          >
            <input
              id="intervalSeconds"
              type="number"
              min="10"
              max="86400"
              value={values.intervalSeconds}
              onChange={(event) =>
                update("intervalSeconds", event.target.value)
              }
              aria-invalid={Boolean(errors.intervalSeconds)}
            />
          </FormField>
        </div>
      </div>
      <div className="form-actions">
        <Button onClick={cancel} disabled={saving}>
          <Trash2 size={15} />
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={saving}>
          {saving ? (
            "Saving..."
          ) : editing ? (
            <>
              <Save size={15} />
              Save changes
            </>
          ) : (
            <>
              <Plus size={15} />
              Create API
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
