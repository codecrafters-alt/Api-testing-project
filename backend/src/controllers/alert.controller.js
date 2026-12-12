import { alertService } from "../services/alert.service.js";
import { monitorService } from "../services/monitor.service.js";

export function createAlertController({
  service = alertService,
  monitors = monitorService,
  env = process.env,
} = {}) {
  return {
    async dashboard(req, res) {
      return res.json({
        message: "Alert dashboard retrieved",
        dashboard: await service.dashboard(req.user._id),
      });
    },

    async statistics(req, res) {
      return res.json({
        message: "Alert statistics retrieved",
        statistics: await service.getStatistics(req.user._id),
      });
    },

    async listRules(req, res) {
      return res.json({
        message: "Alert rules retrieved",
        ...(await service.listRules(req.user._id, req.query)),
      });
    },

    async createRule(req, res) {
      const rule = await service.createRule(req.user._id, req.body);
      return res.status(201).json({ message: "Alert rule created", rule });
    },

    async updateRule(req, res) {
      const rule = await service.updateRule(
        req.user._id,
        req.params.ruleId,
        req.body,
      );
      return res.json({ message: "Alert rule updated", rule });
    },

    async deleteRule(req, res) {
      const result = await service.deleteRule(req.user._id, req.params.ruleId);
      return res.json({ message: "Alert rule deleted", ...result });
    },

    async setRuleEnabled(req, res) {
      const rule = await service.setRuleEnabled(
        req.user._id,
        req.params.ruleId,
        req.body?.enabled,
      );
      return res.json({ message: "Alert rule status updated", rule });
    },

    async active(req, res) {
      return res.json({
        message: "Active alerts retrieved",
        ...(await service.listActive(req.user._id, req.query)),
      });
    },

    async history(req, res) {
      return res.json({
        message: "Alert history retrieved",
        ...(await service.listHistory(req.user._id, req.query)),
      });
    },

    async notifications(req, res) {
      return res.json({
        message: "Notification history retrieved",
        ...(await service.listNotifications(req.user._id, req.query)),
      });
    },

    async resolve(req, res) {
      const alert = await service.resolveAlert(req.user._id, req.params.alertId);
      return res.json({ message: "Alert resolved", alert });
    },

    async simulate(req, res) {
      if (env.NODE_ENV === "production") {
        return res.status(404).json({ message: "Not found" });
      }
      const result = await monitors.simulateCheck(
        req.user._id,
        req.body?.monitorId,
        req.body?.scenario,
      );
      return res.status(201).json({
        message: "Development monitoring event recorded",
        result,
      });
    },
  };
}
