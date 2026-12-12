import { settingsService } from "../services/settings.service.js";

export function createSettingsController(service = settingsService) {
  return {
    async get(req, res) {
      const result = await service.get(req.user._id);
      return res.json({ message: "Settings retrieved", ...result });
    },

    async update(req, res) {
      const result = await service.update(req.user._id, req.body);
      return res.json({ message: "Settings updated", ...result });
    },
  };
}
