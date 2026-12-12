import { reportService } from "../services/report.service.js";

export function createReportController(service = reportService) {
  return {
    async create(req, res) {
      const report = await service.create(req.user, req.body);
      return res.status(201).json({
        message: "Report generated",
        report: service.get ? await service.get(req.user._id, String(report._id)) : report,
      });
    },

    async list(req, res) {
      return res.json({
        message: "Reports retrieved",
        ...(await service.list(req.user._id, req.query)),
      });
    },

    async options(req, res) {
      return res.json({
        message: "Report options retrieved",
        ...(await service.listOptions(req.user._id, req.query)),
      });
    },

    async analytics(req, res) {
      return res.json({
        message: "Analytics retrieved",
        ...(await service.analytics(req.user._id, req.body)),
      });
    },

    async get(req, res) {
      const report = await service.get(req.user._id, req.params.id);
      return res.json({ message: "Report retrieved", report });
    },

    async remove(req, res) {
      const result = await service.remove(req.user._id, req.params.id);
      return res.json({ message: "Report deleted", ...result });
    },

    async export(req, res) {
      const result = await service.exportReport(
        req.user,
        req.params.id,
        req.params.format,
      );
      res.set("Content-Type", result.contentType);
      res.set("Content-Disposition", `attachment; filename="${result.fileName}"`);
      return res.status(200).send(result.content);
    },

    async exportHistory(req, res) {
      const exports = await service.exportHistory(req.user._id, req.params.id);
      return res.json({ message: "Report export history retrieved", exports });
    },
  };
}
