import PDFDocument from "pdfkit";

const REPORT_NAMES = {
  api_performance_summary: "API Performance Summary",
  incident_post_mortem: "Incident Post-Mortem",
  slo_compliance: "SLO Compliance",
};
const MIN_P95_SAMPLES = 20;
const MIN_P99_SAMPLES = 100;
const TABLE_HEADER_HEIGHT = 31;
const COLORS = {
  ink: "#172033",
  muted: "#5B6575",
  blue: "#2457A7",
  paleBlue: "#EAF1FA",
  row: "#F5F7FA",
  line: "#D8DEE8",
  white: "#FFFFFF",
};

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function safeText(value, fallback = "N/A") {
  if (typeof value !== "string") return fallback;
  const clean = value.trim();
  return clean || fallback;
}

function textList(value) {
  return Array.isArray(value) ? value.map((item) => safeText(item)) : [];
}

function displayNumber(value, maximumFractionDigits = 2) {
  return isFiniteNumber(value)
    ? value.toLocaleString("en-US", { maximumFractionDigits })
    : "N/A";
}

function displayCount(value) {
  return Number.isInteger(value) && value >= 0
    ? value.toLocaleString("en-US")
    : "N/A";
}

function displayPercent(value, sampleCount) {
  if (!Number.isInteger(sampleCount) || sampleCount < 0) {
    return "N/A - monitoring check count unavailable";
  }
  if (sampleCount === 0) return "N/A - no monitoring checks";
  return isFiniteNumber(value) ? `${displayNumber(value)}%` : "N/A";
}

function displayLatency(value) {
  return isFiniteNumber(value) ? `${displayNumber(value)} ms` : "N/A";
}

function displayAvailabilityTarget(value) {
  return isFiniteNumber(value) ? `${displayNumber(value)}%` : "Unavailable";
}

function displayDate(value) {
  if (value === null || value === undefined || value === "") return "Unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  const formatted = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${formatted} UTC`;
}

function displayDuration(value) {
  if (!isFiniteNumber(value) || value < 0) return "N/A";
  let seconds = Math.floor(value / 1000);
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  if (minutes || hours || days) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(" ");
}

function displayPercentile(value, count, percentile) {
  const minimum = percentile === 95 ? MIN_P95_SAMPLES : MIN_P99_SAMPLES;
  if (!Number.isInteger(count) || count < 0) {
    return "N/A - monitoring check count unavailable";
  }
  if (count < minimum) {
    return `Insufficient data (${displayCount(count)} checks; needs ${minimum})`;
  }
  return displayLatency(value);
}

function incidentCount(metrics) {
  const value = metrics?.incidents?.total;
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function reportIdentity(report, exporter, exportedAt, format) {
  return [
    ["Report", safeText(report.name)],
    ["Report Type", REPORT_NAMES[report.type] ?? "Unavailable"],
    ["Report Period Start", displayDate(report.from)],
    ["Report Period End", displayDate(report.to)],
    ["Report ID", safeText(String(report._id ?? report.id ?? ""))],
    ["Prepared By (Investigator)", safeText(report.creator?.name, "Unavailable")],
    ["Created At", displayDate(report.createdAt)],
    ["Generated At", displayDate(report.generatedAt)],
    ["Exported By", safeText(exporter?.name, "Unavailable")],
    ["Exported At", displayDate(exportedAt)],
    ["Export Format", safeText(format).toUpperCase()],
  ];
}

function executiveSummary(report, metrics, totalChecks, totalIncidents) {
  if (report.type === "incident_post_mortem") {
    const incident = report.snapshot?.incident ?? {};
    const state = safeText(incident.status, "Unavailable").replace(/_/g, " ");
    const evidenceCount = report.snapshot?.evidence?.totalChecks;
    return `This post-mortem documents "${safeText(incident.title)}" (${safeText(incident.severity)}, ${state}) for ${safeText(incident.monitorName)}. It includes ${displayCount(evidenceCount)} monitoring checks in the selected period. No conclusions beyond the recorded incident timeline and investigation are asserted.`;
  }

  if (report.type === "slo_compliance") {
    const slo = report.snapshot?.slo ?? {};
    if (totalChecks === null) {
      return `The configured target was ${displayAvailabilityTarget(slo.targetAvailability)}. The monitoring check count is unavailable, so SLO compliance cannot be verified.`;
    }
    if (totalChecks === 0 || slo.status === "no_data") {
      return `The configured target was ${displayAvailabilityTarget(slo.targetAvailability)}. No monitoring checks were available for this period, so measured availability and SLO compliance cannot be determined.`;
    }
    return `${displayCount(totalChecks)} monitoring checks were recorded. Measured availability was ${displayPercent(slo.measuredAvailability, totalChecks)} against the explicitly configured target of ${displayAvailabilityTarget(slo.targetAvailability)}; recorded compliance status: ${safeText(slo.status).replace(/_/g, " ")}.`;
  }

  if (totalChecks === null) {
    return "The monitoring check count is unavailable for this snapshot. Availability and latency metrics cannot be verified.";
  }
  if (totalChecks === 0) {
    return "No monitoring checks were recorded during this reporting period. Availability and latency metrics are unavailable; no synthetic values have been substituted.";
  }

  const incidentText =
    totalIncidents === null ? "Incident count unavailable" : `${displayCount(totalIncidents)} incidents`;
  return `${displayCount(totalChecks)} monitoring checks were recorded across ${displayCount(metrics?.totalMonitors)} monitors. ${displayCount(metrics?.successfulChecks)} checks succeeded and ${displayCount(metrics?.failedChecks)} failed; measured availability was ${displayPercent(metrics?.uptimePercentage, totalChecks)}. The period contains ${incidentText}.`;
}

function performanceRows(metrics, totalChecks) {
  const downtime =
    totalChecks === null
      ? "N/A - monitoring check count unavailable"
      : totalChecks === 0
        ? "N/A - no monitoring checks"
        : isFiniteNumber(metrics?.confirmedDowntimeMs)
          ? displayDuration(metrics.confirmedDowntimeMs)
          : "N/A";
  const totalIncidents = incidentCount(metrics);
  return [
    ["Total monitoring checks", displayCount(totalChecks)],
    ["Successful checks", displayCount(metrics?.successfulChecks)],
    ["Failed checks", displayCount(metrics?.failedChecks)],
    ["Availability", displayPercent(metrics?.uptimePercentage, totalChecks)],
    ["Error rate", displayPercent(metrics?.errorRatePercentage, totalChecks)],
    ["Average response time", displayLatency(metrics?.averageResponseTime)],
    ["Minimum response time", displayLatency(metrics?.minimumResponseTime)],
    ["Maximum response time", displayLatency(metrics?.maximumResponseTime)],
    ["P95 latency", displayPercentile(metrics?.p95Latency, totalChecks, 95)],
    ["P99 latency", displayPercentile(metrics?.p99Latency, totalChecks, 99)],
    ["Total monitors", displayCount(metrics?.totalMonitors)],
    ["Active monitors", displayCount(metrics?.activeMonitors)],
    ["Incidents in period", displayCount(totalIncidents)],
    ["Confirmed downtime", downtime],
  ];
}

function monitorRows(snapshot) {
  return (Array.isArray(snapshot?.performanceRows) ? snapshot.performanceRows : [])
    .map((monitor) => [
      safeText(monitor.name),
      monitor.active === true ? "Active" : monitor.active === false ? "Inactive" : "Unavailable",
      displayCount(monitor.totalChecks),
      displayCount(monitor.successfulChecks),
      displayCount(monitor.failedChecks),
      displayPercent(monitor.availabilityPercentage, monitor.totalChecks),
      displayLatency(monitor.averageResponseTime),
      displayPercentile(monitor.p95Latency, monitor.totalChecks, 95),
      displayPercentile(monitor.p99Latency, monitor.totalChecks, 99),
    ]);
}

function trendRows(snapshot) {
  const trend = Array.isArray(snapshot?.trend) ? snapshot.trend : [];
  const known = trend.filter(
    (bucket) => Number.isInteger(bucket.totalChecks) && bucket.totalChecks >= 0,
  );
  const populated = known.filter((bucket) => bucket.totalChecks > 0);
  return {
    totalBuckets: trend.length,
    emptyBuckets: known.length - populated.length,
    unknownBuckets: trend.length - known.length,
    rows: populated.map((bucket) => [
      displayDate(bucket.at),
      displayCount(bucket.totalChecks),
      displayCount(bucket.successfulChecks),
      displayCount(bucket.failedChecks),
      displayPercent(bucket.uptimePercentage, bucket.totalChecks),
      displayLatency(bucket.averageResponseTime),
    ]),
  };
}

function buildSections(report, exporter, exportedAt, format) {
  const snapshot = report.snapshot ?? {};
  const metrics = snapshot.metrics ?? {};
  const totalChecks = Number.isInteger(metrics.totalChecks) && metrics.totalChecks >= 0
    ? metrics.totalChecks
    : null;
  const totalIncidents = incidentCount(metrics);
  const sections = [
    {
      title: "Executive Summary",
      paragraphs: [executiveSummary(report, metrics, totalChecks, totalIncidents)],
    },
    {
      title: "Data Coverage",
      paragraphs: [
        totalChecks === null
          ? "The monitoring check count is unavailable in this snapshot. Availability and response-time metrics are not inferred."
          : totalChecks === 0
            ? "No monitoring data was available in the selected period. A zero check count is not interpreted as zero or full availability. Availability, error rate, response-time statistics, and latency percentiles are shown as unavailable."
          : `${displayCount(totalChecks)} checks were included. Trend rows show only time buckets containing checks; empty intervals are omitted and are not treated as healthy.`,
      ],
    },
    {
      title: "Performance Overview",
      columns: ["Metric", "Value"],
      rows: performanceRows(metrics, totalChecks),
    },
  ];

  const monitors = monitorRows(snapshot);
  if (monitors.length) {
    sections.push({
      title: "Monitor-wise Performance",
      columns: [
        "Monitor",
        "Status",
        "Total Checks",
        "Successful",
        "Failed",
        "Availability",
        "Error Rate",
        "Average Latency",
        "P95 Latency",
        "P99 Latency",
      ],
      rows: monitors,
      note: `P95 requires at least ${MIN_P95_SAMPLES} samples per monitor; P99 requires at least ${MIN_P99_SAMPLES}. Insufficient samples are labeled explicitly.`,
    });
  }

  const trend = trendRows(snapshot);
  if (Array.isArray(snapshot.trend)) {
    sections.push({
      title: "Latency and Historical Trends",
      paragraphs: [
        trend.rows.length
          ? `Showing ${displayCount(trend.rows.length)} populated time buckets out of ${displayCount(trend.totalBuckets)}. ${displayCount(trend.emptyBuckets)} empty intervals were omitted.`
          : `No populated trend buckets were available. ${displayCount(trend.emptyBuckets)} empty intervals were omitted.`,
      ],
      columns: [
        "Bucket Start (UTC)",
        "Checks",
        "Successful",
        "Failed",
        "Availability",
        "Average Latency",
      ],
      rows: trend.rows,
      note: trend.unknownBuckets
        ? `${displayCount(trend.unknownBuckets)} buckets had no valid check-count value and were omitted.`
        : undefined,
    });
  }

  if (snapshot.incident) {
    const incident = snapshot.incident;
    const isResolved = incident.status === "resolved";
    sections.push({
      title: "Incident Summary",
      columns: ["Incident Detail", "Recorded Value"],
      rows: [
        ["Title", safeText(incident.title)],
        ["Severity", safeText(incident.severity)],
        ["Current status", safeText(incident.status, "Unavailable").replace(/_/g, " ")],
        ["Affected monitor", safeText(incident.monitorName)],
        ["Started at", displayDate(incident.startedAt)],
        ["Detected at", displayDate(incident.detectedAt)],
        ["Recovered at", displayDate(incident.recoveredAt)],
        ["Resolved at", isResolved ? displayDate(incident.resolvedAt) : "Not resolved"],
        ["Duration", displayDuration(incident.durationMs)],
        ["Failure count", displayCount(incident.failureCount)],
      ],
    });

    const events = Array.isArray(incident.timeline) ? incident.timeline : [];
    sections.push({
      title: "Incident Timeline",
      paragraphs: events.length ? [] : ["No timeline events were recorded."],
      columns: ["Time (UTC)", "Event", "Recorded Details"],
      rows: events.map((event) => [
        displayDate(event.at),
        safeText(event.type, "Event").replace(/_/g, " "),
        safeText(event.message),
      ]),
      note: incident.timelineTruncated
        ? "The stored timeline was truncated to the most recent events."
        : undefined,
    });

    const investigation = incident.investigation;
    sections.push({
      title: "Investigation Findings",
      paragraphs: investigation
        ? [
            safeText(investigation.summary),
            "No confirmed root cause is recorded. Any possible causes below are unconfirmed hypotheses.",
          ]
        : ["No investigation findings were recorded for this incident."],
      lists: investigation
        ? [
            {
              title: "Possible causes (unconfirmed hypotheses)",
              items: textList(investigation.possibleCauses),
            },
            {
              title: "Recommended immediate actions (recorded investigation)",
              items: textList(investigation.immediateActions),
            },
            {
              title: "Evidence observations",
              items: textList(investigation.evidence),
            },
          ]
        : [],
      extraRows: investigation
        ? [
            ["Confidence", safeText(investigation.confidence?.level)],
            ["Confidence explanation", safeText(investigation.confidence?.explanation)],
            ["Investigation generated at", displayDate(investigation.generatedAt)],
          ]
        : [],
    });

    const evidence = snapshot.evidence ?? {};
    const checks = Array.isArray(evidence.checks) ? evidence.checks : [];
    sections.push({
      title: "Monitoring Evidence",
      paragraphs:
        Number(evidence.totalChecks) === 0
          ? ["No monitoring evidence was recorded in the reporting period."]
          : [
              `Showing ${displayCount(checks.length)} of ${displayCount(evidence.totalChecks)} checks.`,
            ],
      columns: [
        "Checked At (UTC)",
        "HTTP Status",
        "Outcome",
        "Response Time",
        "Recorded Error",
      ],
      rows: checks.map((check) => [
        displayDate(check.checkedAt),
        displayCount(check.statusCode),
        check.success === true
          ? "Successful"
          : check.success === false
            ? "Failed"
            : "Unavailable",
        displayLatency(check.responseTime),
        safeText(check.errorMessage, "None recorded"),
      ]),
      note: evidence.truncated
        ? "Additional checks exist but were omitted from this bounded snapshot."
        : undefined,
    });
  }

  if (snapshot.slo) {
    const slo = snapshot.slo;
    const countUnavailable = totalChecks === null;
    const noData =
      totalChecks === 0 ||
      countUnavailable ||
      slo.status === "no_data" ||
      slo.measuredAvailability === null;
    sections.push({
      title: "SLO Compliance",
      columns: ["SLO Measure", "Recorded Value"],
      rows: [
        ["Configured availability target", displayAvailabilityTarget(slo.targetAvailability)],
        [
          "Measured availability",
          noData
            ? countUnavailable
              ? "N/A - monitoring check count unavailable"
              : "N/A - no monitoring data"
            : displayPercent(slo.measuredAvailability, totalChecks),
        ],
        [
          "Compliance status",
          noData
            ? countUnavailable
              ? "Cannot verify - monitoring check count unavailable"
              : "No data - cannot determine compliance"
            : safeText(slo.status),
        ],
        ["Measurement period", `${displayDate(report.from)} to ${displayDate(report.to)}`],
        ["Allowed downtime budget", displayDuration(slo.allowedDowntimeMs)],
        [
          "Confirmed downtime",
          noData ? "N/A - monitoring data unavailable" : displayDuration(slo.confirmedDowntimeMs),
        ],
        [
          "Remaining downtime budget",
          noData ? "N/A - monitoring data unavailable" : displayDuration(slo.remainingBudgetMs),
        ],
      ],
      paragraphs: [
        noData
          ? "The configured target is retained, but missing monitoring data is not treated as successful compliance."
          : "Compliance is determined only from measured monitoring data and the explicitly configured target.",
      ],
    });
  }

  return {
    title: safeText(report.name),
    reportType: REPORT_NAMES[report.type] ?? "Report",
    metadata: reportIdentity(report, exporter, exportedAt, format),
    summary: executiveSummary(report, metrics, totalChecks, totalIncidents),
    sections,
  };
}

function csvCell(value) {
  const text = String(value ?? "N/A");
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function makeCsv(report, exportDetails) {
  const model = buildSections(
    report,
    exportDetails?.exporter,
    exportDetails?.exportedAt,
    "csv",
  );
  const rows = [
    ["RELIABILITY SENTINEL - TECHNICAL REPORT"],
    ...model.metadata,
    [],
    ["EXECUTIVE SUMMARY"],
    [model.summary],
  ];
  for (const section of model.sections.slice(1)) {
    rows.push([], [section.title.toUpperCase()]);
    for (const paragraph of section.paragraphs ?? []) rows.push([paragraph]);
    if (section.columns && section.rows?.length) rows.push(section.columns);
    if (section.rows) rows.push(...section.rows);
    if (section.extraRows?.length) {
      rows.push(["Additional Investigation Details", "Recorded Value"]);
      rows.push(...section.extraRows);
    }
    for (const list of section.lists ?? []) {
      rows.push([], [list.title]);
      if (list.items.length) {
        rows.push(...list.items.map((item, index) => [`${index + 1}. ${item}`]));
      } else {
        rows.push(["None recorded"]);
      }
    }
    if (section.note) rows.push([section.note]);
  }
  return Buffer.from(
    `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`,
    "utf8",
  );
}

function pageBottom(document) {
  return document.page.height - document.page.margins.bottom - 10;
}

function drawRunningHeader(document, reportTitle) {
  const left = document.page.margins.left;
  const right = document.page.width - document.page.margins.right;
  document.save();
  document.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.blue);
  document.text("RELIABILITY SENTINEL", left, 20, { lineBreak: false });
  document.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
  document.text(reportTitle, left, 33, {
    width: right - left,
    align: "right",
    lineBreak: false,
  });
  document.moveTo(left, 48).lineTo(right, 48).lineWidth(0.7).strokeColor(COLORS.line).stroke();
  document.restore();
  document.y = 59;
}

function addContentPage(document, reportTitle) {
  document.addPage();
  drawRunningHeader(document, reportTitle);
}

function ensureSpace(document, reportTitle, requiredHeight) {
  if (document.y + requiredHeight > pageBottom(document)) {
    addContentPage(document, reportTitle);
  }
}

function drawSectionTitle(document, title) {
  document.font("Helvetica-Bold").fontSize(12).fillColor(COLORS.ink);
  document.text(title, document.page.margins.left, document.y, {
    width: document.page.width -
      document.page.margins.left -
      document.page.margins.right,
  });
  document.moveDown(0.25);
  const y = document.y;
  document
    .moveTo(document.page.margins.left, y)
    .lineTo(document.page.width - document.page.margins.right, y)
    .lineWidth(0.7)
    .strokeColor(COLORS.line)
    .stroke();
  document.y = y + 7;
}

function drawParagraph(document, reportTitle, paragraph, options = {}) {
  const width =
    document.page.width -
    document.page.margins.left -
    document.page.margins.right -
    8;
  const text = safeText(paragraph);
  document.font(options.bold ? "Helvetica-Bold" : "Helvetica").fontSize(options.fontSize ?? 9);
  const height = document.heightOfString(text, {
    width,
    lineGap: 2,
  }) + 8;
  ensureSpace(document, reportTitle, Math.min(height, pageBottom(document) - document.y));
  if (options.label) {
    document.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.ink);
    document.text(options.label, document.page.margins.left, document.y, {
      width,
      continued: true,
    });
    document.font("Helvetica").fontSize(9).fillColor(COLORS.ink);
    document.text(` ${text}`, { width, lineGap: 2 });
  } else {
    document.font(options.bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(options.fontSize ?? 9)
      .fillColor(COLORS.ink);
    document.text(text, document.page.margins.left, document.y, {
      width,
      lineGap: 2,
    });
  }
  document.moveDown(0.45);
}

function tableRowHeight(document, columns, row, fontSize) {
  document.font("Helvetica").fontSize(fontSize);
  return Math.max(
    21,
    ...row.map((value, index) =>
      document.heightOfString(String(value ?? "N/A"), {
        width: columns[index].width - 10,
        lineGap: 1,
      }) + 8,
    ),
  );
}

function drawTableHeader(document, columns, fontSize) {
  const x = document.page.margins.left;
  const y = document.y;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  document.save();
  document.rect(x, y, totalWidth, TABLE_HEADER_HEIGHT).fill(COLORS.paleBlue);
  document.font("Helvetica-Bold").fontSize(fontSize).fillColor(COLORS.ink);
  let columnX = x;
  for (const column of columns) {
    document.text(column.label, columnX + 4, y + 5, {
      width: column.width - 8,
      height: TABLE_HEADER_HEIGHT - 8,
      lineGap: 1,
    });
    columnX += column.width;
  }
  document.restore();
  document.y = y + TABLE_HEADER_HEIGHT;
}

function drawTableRow(document, columns, row, index, fontSize, height) {
  const x = document.page.margins.left;
  const y = document.y;
  const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
  if (index % 2 === 1) document.rect(x, y, totalWidth, height).fill(COLORS.row);
  document.font("Helvetica").fontSize(fontSize).fillColor(COLORS.ink);
  let columnX = x;
  for (let columnIndex = 0; columnIndex < columns.length; columnIndex += 1) {
    const column = columns[columnIndex];
    document.text(String(row[columnIndex] ?? "N/A"), columnX + 4, y + 4, {
      width: column.width - 8,
      height: height - 6,
      lineGap: 1,
    });
    columnX += column.width;
  }
  document.moveTo(x, y + height).lineTo(x + totalWidth, y + height)
    .lineWidth(0.35).strokeColor(COLORS.line).stroke();
  document.y = y + height;
}

function drawTableSection(document, reportTitle, section) {
  const availableWidth =
    document.page.width -
    document.page.margins.left -
    document.page.margins.right;
  const labelWidths = section.columnWidths ?? section.columns.map((label) => {
    if (label === "Monitor") return 145;
    if (label === "Recorded Details" || label === "Recorded Error") return 250;
    if (label.includes("Latency")) return 88;
    if (label.includes("Availability") || label.includes("Error Rate")) return 68;
    if (label.includes("Successful")) return 64;
    if (label.includes("HTTP")) return 58;
    if (label.includes("Status")) return 64;
    if (label.includes("Time") || label.includes("Start")) return 112;
    if (label.includes("Response")) return 76;
    return 56;
  });
  const totalWidth = labelWidths.reduce((sum, width) => sum + width, 0);
  const scale = Math.min(1, availableWidth / totalWidth);
  const columns = section.columns.map((label, index) => ({
    label,
    width: labelWidths[index] * scale,
  }));
  const widthAfterScaling = columns.reduce((sum, column) => sum + column.width, 0);
  if (widthAfterScaling < availableWidth) {
    const remainingWidth = availableWidth - widthAfterScaling;
    for (const column of columns) {
      column.width += remainingWidth * (column.width / widthAfterScaling);
    }
  }
  const tableFontSize = columns.length >= 9 ? 6.7 : columns.length >= 5 ? 7.2 : 8.5;
  const firstRowHeight = section.rows?.length
    ? tableRowHeight(document, columns, section.rows[0], tableFontSize)
    : 0;
  document.font("Helvetica").fontSize(8.5);
  const paragraphHeight = (section.paragraphs ?? []).reduce(
    (total, paragraph) =>
      total +
      document.heightOfString(paragraph, {
        width: availableWidth - 8,
        lineGap: 2,
      }) +
      8,
    0,
  );
  ensureSpace(
    document,
    reportTitle,
    34 + paragraphHeight + TABLE_HEADER_HEIGHT + firstRowHeight,
  );
  drawSectionTitle(document, section.title);
  for (const paragraph of section.paragraphs ?? []) {
    drawParagraph(document, reportTitle, paragraph, { fontSize: 8.5 });
  }
  if (section.columns.length) drawTableHeader(document, columns, tableFontSize);
  for (let index = 0; index < (section.rows ?? []).length; index += 1) {
    const row = section.rows[index];
    const height = tableRowHeight(document, columns, row, tableFontSize);
    if (document.y + height > pageBottom(document)) {
      addContentPage(document, reportTitle);
      drawTableHeader(document, columns, tableFontSize);
    }
    drawTableRow(document, columns, row, index, tableFontSize, height);
  }
  if (section.note) {
    document.moveDown(0.3);
    drawParagraph(document, reportTitle, section.note, { fontSize: 8 });
  }
  document.moveDown(0.8);
}

function drawKeyValueSection(document, reportTitle, section) {
  const availableWidth =
    document.page.width -
    document.page.margins.left -
    document.page.margins.right;
  drawTableSection(document, reportTitle, {
    title: section.title,
    columns: ["Report Detail", "Recorded Value"],
    columnWidths: [184, availableWidth - 184],
    rows: section.rows,
    note: section.note,
  });
}

function drawSection(document, reportTitle, section) {
  if (section.columns) {
    if (!section.rows?.length) {
      ensureSpace(document, reportTitle, 55);
      drawSectionTitle(document, section.title);
      for (const paragraph of section.paragraphs ?? []) {
        drawParagraph(document, reportTitle, paragraph);
      }
      if (section.note) drawParagraph(document, reportTitle, section.note);
      document.moveDown(0.6);
      return;
    }
    const valueColumns = section.title === "Performance Overview" ||
      section.title === "Incident Summary" ||
      section.title === "SLO Compliance";
    if (valueColumns) return drawKeyValueSection(document, reportTitle, section);
    return drawTableSection(document, reportTitle, section);
  }
  ensureSpace(document, reportTitle, 55);
  drawSectionTitle(document, section.title);
  for (const paragraph of section.paragraphs ?? []) {
    drawParagraph(document, reportTitle, paragraph);
  }
  for (const list of section.lists ?? []) {
    drawParagraph(document, reportTitle, list.title, { bold: true });
    if (!list.items.length) {
      drawParagraph(document, reportTitle, "None recorded.");
    } else {
      for (const item of list.items) {
        drawParagraph(document, reportTitle, `- ${item}`);
      }
    }
  }
  if (section.extraRows?.length) {
    drawKeyValueSection(document, reportTitle, {
      title: "Additional Investigation Details",
      rows: section.extraRows,
    });
  }
  document.moveDown(0.6);
}

function drawTitlePage(document, model) {
  const left = document.page.margins.left;
  const width =
    document.page.width - document.page.margins.left - document.page.margins.right;
  document.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.blue)
    .text("RELIABILITY SENTINEL", left, document.y, { lineBreak: false });
  document.moveDown(1.0);
  document.font("Helvetica-Bold").fontSize(23).fillColor(COLORS.ink)
    .text(model.title, left, document.y, { width });
  document.moveDown(0.25);
  document.font("Helvetica").fontSize(10).fillColor(COLORS.muted)
    .text(model.reportType, left, document.y, { width });
  document.moveDown(0.8);
  drawKeyValueSection(document, model.title, {
    title: "Report Identity and Audit",
    rows: model.metadata,
  });
  drawSection(document, model.title, model.sections[0]);
  for (const section of model.sections.slice(1)) {
    drawSection(document, model.title, section);
  }
}

function addPageFooters(document) {
  const range = document.bufferedPageRange();
  for (let pageIndex = range.start; pageIndex < range.start + range.count; pageIndex += 1) {
    document.switchToPage(pageIndex);
    const left = document.page.margins.left;
    const right = document.page.width - document.page.margins.right;
    const y = document.page.height - 30;
    const bottomMargin = document.page.margins.bottom;
    document.page.margins.bottom = 12;
    document.save();
    document.moveTo(left, y - 6).lineTo(right, y - 6)
      .lineWidth(0.5).strokeColor(COLORS.line).stroke();
    document.font("Helvetica").fontSize(7).fillColor(COLORS.muted);
    document.y = y;
    document.text("Reliability Sentinel | Generated report", left, y, {
      lineBreak: false,
    });
    document.y = y;
    document.text(`Page ${pageIndex - range.start + 1} of ${range.count}`, left, y, {
      width: right - left,
      align: "right",
      lineBreak: false,
    });
    document.restore();
    document.page.margins.bottom = bottomMargin;
  }
}

export function makePdf(report, exportDetails) {
  return new Promise((resolve, reject) => {
    const model = buildSections(
      report,
      exportDetails?.exporter,
      exportDetails?.exportedAt,
      "pdf",
    );
    const document = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margins: { top: 58, right: 42, bottom: 58, left: 42 },
      bufferPages: true,
    });
    const chunks = [];
    document.info.Title = model.title;
    document.info.Author = safeText(report.creator?.name, "Unavailable");
    document.info.Subject = model.reportType;
    document.info.Creator = "Reliability Sentinel";
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));
    drawTitlePage(document, model);
    addPageFooters(document);
    document.end();
  });
}
